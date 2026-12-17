import "server-only";
import { db } from "@cap/database";
import { sendEmail } from "@cap/database/emails/config";
import {
	ScreencapAccountDeleted,
	screencapAccountDeletedSubject,
} from "@cap/database/emails/screencap-account-deleted";
import {
	accounts,
	agentApiAuthorizationCodes,
	agentApiIdempotency,
	agentApiKeys,
	agentApiOperations,
	authApiKeys,
	comments,
	folders,
	integrationInstallations,
	loopsSyncJobs,
	mcpOAuthCodes,
	mcpOAuthTokens,
	messengerConversations,
	messengerMessages,
	messengerSupportEmails,
	notifications,
	organizationInvites,
	organizationMembers,
	organizationSso,
	organizations,
	s3Buckets,
	screencapExpiryWarnings,
	screencapGuestEvents,
	screencapSubscriptions,
	screencapUserAdmin,
	screencapUserClients,
	screencapUserSources,
	sessions,
	sharedVideos,
	spaceMembers,
	spaces,
	spaceVideos,
	storageIntegrations,
	storageObjects,
	userAiSettings,
	users,
	verificationTokens,
	videos,
} from "@cap/database/schema";
import { serverEnv } from "@cap/env";
import { and, asc, eq, inArray, ne, or } from "drizzle-orm";
import {
	createElement,
	type JSXElementConstructor,
	type ReactElement,
} from "react";
import {
	type DeletionBlock,
	deletionAlertText,
	emailConfirmed,
	isRenewingSubscription,
	type SubscriptionRow,
} from "@/lib/screencap-account-deletion-rules";
import { isAdminEmail } from "@/lib/screencap-admin/access";
import { logAdminAction, telegramAlert } from "@/lib/screencap-admin/audit";
import { removeRecordingInternal } from "@/lib/screencap-admin/recordings";
import {
	cancelScreencapSubscription,
	moveArchivedToRemoved,
} from "@/lib/screencap-admin/users";
import {
	getScreencapPlan,
	PRO_SUBSCRIPTION_STATUSES,
	type ScreencapPlanInfo,
} from "@/lib/screencap-plan";
import {
	screencapStripeAvailable,
	syncScreencapSubscription,
} from "@/lib/screencap-stripe";

type UserId = typeof users.$inferSelect.id;
type OrgId = typeof organizations.$inferSelect.id;

/** Who removed the recordings, as shown in the admin panel's Removed tab and log. */
export const SELF_DELETE_ACTOR = "self-service (account deleted by owner)";

export type { DeletionBlock } from "@/lib/screencap-account-deletion-rules";

export type DeletionState = {
	block: DeletionBlock;
	email: string;
	recordings: number;
	/** Pro time already paid for that ends with the account (subscription set to cancel). */
	paidUntil: string | null;
};

async function loadSubscription(userId: string): Promise<SubscriptionRow> {
	const [row] = await db()
		.select({
			stripeSubscriptionId: screencapSubscriptions.stripeSubscriptionId,
			status: screencapSubscriptions.status,
			cancelAtPeriodEnd: screencapSubscriptions.cancelAtPeriodEnd,
			currentPeriodEnd: screencapSubscriptions.currentPeriodEnd,
		})
		.from(screencapSubscriptions)
		.where(eq(screencapSubscriptions.userId, userId as UserId))
		.limit(1);
	return row ?? null;
}

/** Reads Stripe first (a cancel in the billing portal shows at once), then the stored row. */
async function freshSubscription(userId: string): Promise<SubscriptionRow> {
	if (screencapStripeAvailable())
		await syncScreencapSubscription(userId).catch((error) =>
			console.error("[screencap-delete] Stripe sync failed", error),
		);
	return loadSubscription(userId);
}

function blockFor(email: string, sub: SubscriptionRow): DeletionBlock {
	if (isAdminEmail(email)) return "admin";
	if (isRenewingSubscription(sub)) return "paying";
	return null;
}

export async function getDeletionState(user: {
	id: string;
	email: string;
}): Promise<DeletionState> {
	const sub = await freshSubscription(user.id);
	const owned = await db()
		.select({ id: videos.id })
		.from(videos)
		.where(eq(videos.ownerId, user.id as UserId));
	const live =
		sub?.status && PRO_SUBSCRIPTION_STATUSES.includes(sub.status) ? sub : null;
	return {
		block: blockFor(user.email, sub),
		email: user.email,
		recordings: owned.length,
		paidUntil:
			live?.cancelAtPeriodEnd && live.currentPeriodEnd
				? live.currentPeriodEnd.toISOString()
				: null,
	};
}

export type DeleteResult =
	| { ok: true }
	| { ok: false; error: string; block?: DeletionBlock };

/**
 * Organisations the user owns. One with other members is handed to its longest-standing other member;
 * one the user is alone in is deleted with everything that hangs off it.
 */
async function releaseOwnedOrganizations(
	tx: Parameters<Parameters<ReturnType<typeof db>["transaction"]>[0]>[0],
	userId: UserId,
) {
	const owned = await tx
		.select({ id: organizations.id })
		.from(organizations)
		.where(eq(organizations.ownerId, userId));
	const doomed: OrgId[] = [];
	let handedOver = 0;
	for (const org of owned) {
		const [heir] = await tx
			.select({
				id: organizationMembers.id,
				userId: organizationMembers.userId,
			})
			.from(organizationMembers)
			.where(
				and(
					eq(organizationMembers.organizationId, org.id),
					ne(organizationMembers.userId, userId),
				),
			)
			.orderBy(asc(organizationMembers.createdAt))
			.limit(1);
		if (heir) {
			await tx
				.update(organizations)
				.set({ ownerId: heir.userId })
				.where(eq(organizations.id, org.id));
			await tx
				.update(organizationMembers)
				.set({ role: "owner" })
				.where(eq(organizationMembers.id, heir.id));
			handedOver += 1;
		} else doomed.push(org.id);
	}
	if (doomed.length) {
		const spaceRows = await tx
			.select({ id: spaces.id })
			.from(spaces)
			.where(inArray(spaces.organizationId, doomed));
		const spaceIds = spaceRows.map((s) => s.id);
		if (spaceIds.length) {
			await tx
				.delete(spaceVideos)
				.where(inArray(spaceVideos.spaceId, spaceIds));
			await tx
				.delete(spaceMembers)
				.where(inArray(spaceMembers.spaceId, spaceIds));
			await tx.delete(spaces).where(inArray(spaces.id, spaceIds));
		}
		await tx
			.delete(sharedVideos)
			.where(inArray(sharedVideos.organizationId, doomed));
		await tx.delete(folders).where(inArray(folders.organizationId, doomed));
		await tx
			.delete(organizationInvites)
			.where(inArray(organizationInvites.organizationId, doomed));
		await tx
			.delete(integrationInstallations)
			.where(inArray(integrationInstallations.organizationId, doomed));
		await tx
			.delete(organizationSso)
			.where(inArray(organizationSso.organizationId, doomed));
		await tx.delete(notifications).where(inArray(notifications.orgId, doomed));
		await tx
			.delete(organizationMembers)
			.where(inArray(organizationMembers.organizationId, doomed));
		await tx.delete(organizations).where(inArray(organizations.id, doomed));
	}
	return { deleted: doomed.length, handedOver };
}

/** Removes every row that names the person. Recordings are removed before this runs. */
async function erasePersonalData(userId: UserId, email: string) {
	return db().transaction(async (tx) => {
		const orgs = await releaseOwnedOrganizations(tx, userId);
		await tx.delete(sessions).where(eq(sessions.userId, userId));
		await tx.delete(accounts).where(eq(accounts.userId, userId));
		await tx
			.delete(verificationTokens)
			.where(eq(verificationTokens.identifier, email));
		await tx.delete(authApiKeys).where(eq(authApiKeys.userId, userId));
		await tx.delete(agentApiKeys).where(eq(agentApiKeys.userId, userId));
		await tx
			.delete(agentApiIdempotency)
			.where(eq(agentApiIdempotency.userId, userId));
		await tx
			.delete(agentApiAuthorizationCodes)
			.where(eq(agentApiAuthorizationCodes.userId, userId));
		await tx
			.delete(agentApiOperations)
			.where(eq(agentApiOperations.userId, userId));
		await tx.delete(mcpOAuthCodes).where(eq(mcpOAuthCodes.userId, userId));
		await tx.delete(mcpOAuthTokens).where(eq(mcpOAuthTokens.userId, userId));
		await tx.delete(userAiSettings).where(eq(userAiSettings.userId, userId));
		await tx.delete(loopsSyncJobs).where(eq(loopsSyncJobs.userId, userId));
		await tx
			.delete(organizationMembers)
			.where(eq(organizationMembers.userId, userId));
		await tx.delete(spaceMembers).where(eq(spaceMembers.userId, userId));
		await tx
			.delete(organizationInvites)
			.where(
				or(
					eq(organizationInvites.invitedByUserId, userId),
					eq(organizationInvites.invitedEmail, email),
				),
			);
		await tx.delete(comments).where(eq(comments.authorId, userId));
		await tx
			.delete(sharedVideos)
			.where(eq(sharedVideos.sharedByUserId, userId));
		await tx.delete(notifications).where(eq(notifications.recipientId, userId));
		const convs = await tx
			.select({ id: messengerConversations.id })
			.from(messengerConversations)
			.where(eq(messengerConversations.userId, userId));
		const convIds = convs.map((c) => c.id);
		await tx
			.delete(messengerSupportEmails)
			.where(eq(messengerSupportEmails.userId, userId));
		if (convIds.length) {
			await tx
				.delete(messengerMessages)
				.where(inArray(messengerMessages.conversationId, convIds));
			await tx
				.delete(messengerConversations)
				.where(inArray(messengerConversations.id, convIds));
		}
		await tx
			.delete(messengerMessages)
			.where(eq(messengerMessages.userId, userId));
		await tx.delete(storageObjects).where(eq(storageObjects.ownerId, userId));
		await tx
			.delete(storageIntegrations)
			.where(eq(storageIntegrations.ownerId, userId));
		await tx.delete(s3Buckets).where(eq(s3Buckets.ownerId, userId));
		await tx
			.delete(screencapExpiryWarnings)
			.where(eq(screencapExpiryWarnings.userId, userId));
		await tx
			.delete(screencapUserClients)
			.where(eq(screencapUserClients.userId, userId));
		await tx
			.delete(screencapUserSources)
			.where(eq(screencapUserSources.userId, userId));
		await tx
			.update(screencapGuestEvents)
			.set({ userId: null })
			.where(eq(screencapGuestEvents.userId, userId));
		await tx
			.delete(screencapUserAdmin)
			.where(eq(screencapUserAdmin.userId, userId));
		await tx
			.delete(screencapSubscriptions)
			.where(eq(screencapSubscriptions.userId, userId));
		const [res] = await tx.delete(users).where(eq(users.id, userId));
		if ((res as { affectedRows?: number }).affectedRows !== 1)
			throw new Error("user row not deleted");
		return orgs;
	});
}

function planWords(plan: ScreencapPlanInfo | null): string {
	if (!plan) return "plan unknown";
	switch (plan.reason) {
		case "subscribed":
			return "Pro (paying, cancelled)";
		case "early_member":
			return "Pro (early member)";
		case "comp":
			return "Pro (given by admin)";
		case "not_launched":
			return "Pro";
		default:
			return "Free";
	}
}

/**
 * The owner deletes their own account. Order: confirm, refuse while a subscription renews, remove the
 * recordings (the nightly purge deletes their files after the usual 7 days), end any subscription set to
 * cancel and delete the Stripe customer, erase every row that names the person, then email them and tell
 * the founder. Nothing is erased if a recording could not be removed.
 */
export async function deleteOwnAccount(
	userId: string,
	typedEmail: string,
	deps: {
		send?: typeof sendEmail;
		alert?: typeof telegramAlert;
		now?: () => number;
	} = {},
): Promise<DeleteResult> {
	const send = deps.send ?? sendEmail;
	const alert = deps.alert ?? telegramAlert;
	const now = deps.now ?? (() => Date.now());

	const [user] = await db()
		.select()
		.from(users)
		.where(eq(users.id, userId as UserId))
		.limit(1);
	if (!user) return { ok: false, error: "Account not found." };
	if (!emailConfirmed(typedEmail, user.email))
		return { ok: false, error: "Type your email address exactly to confirm." };

	const sub = await freshSubscription(userId);
	const block = blockFor(user.email, sub);
	if (block === "admin")
		return {
			ok: false,
			block,
			error: "Admin accounts cannot be deleted here.",
		};
	if (block === "paying")
		return {
			ok: false,
			block,
			error: "Cancel your Pro subscription first, then delete your account.",
		};

	const plan = await getScreencapPlan(userId).catch(() => null);
	const actor = {
		adminEmail: SELF_DELETE_ACTOR,
		reason: "Owner deleted their account",
		source: "own" as const,
		notify: false,
	};

	const owned = await db()
		.select({ id: videos.id })
		.from(videos)
		.where(eq(videos.ownerId, userId as UserId));
	let removed = 0;
	const failed: string[] = [];
	for (const v of owned) {
		const res = await removeRecordingInternal(String(v.id), actor, {
			quiet: true,
		});
		if (res.ok) removed += 1;
		else failed.push(String(v.id));
	}
	try {
		removed += await moveArchivedToRemoved(userId, user.email, actor);
	} catch (error) {
		console.error("[screencap-delete] archived videos not moved", error);
		failed.push("archived");
	}
	if (failed.length) {
		console.error("[screencap-delete] recordings not removed", failed);
		return {
			ok: false,
			error:
				"Some recordings could not be removed, so your account was not deleted. Try again in a minute.",
		};
	}

	// Ends a subscription already set to cancel (the rest of the paid month ends with the account) and
	// deletes the Stripe customer so the email does not stay at Stripe.
	await cancelScreencapSubscription(userId);

	let orgs: { deleted: number; handedOver: number };
	try {
		orgs = await erasePersonalData(user.id, user.email);
	} catch (error) {
		console.error("[screencap-delete] erase failed", error);
		return {
			ok: false,
			error:
				"Your recordings were removed but the account could not be deleted. Try again, or write to email@screencap.co.",
		};
	}

	await logAdminAction({
		adminEmail: SELF_DELETE_ACTOR,
		action: "user.self_delete",
		targetType: "user",
		targetId: userId,
		targetLabel: user.email,
		source: "own",
		details: {
			recordingsRemoved: removed,
			plan: plan?.reason ?? null,
			organizationsDeleted: orgs.deleted,
			organizationsHandedOver: orgs.handedOver,
		},
	});

	const webUrl = serverEnv().WEB_URL;
	try {
		await send({
			email: user.email,
			subject: screencapAccountDeletedSubject(),
			react: createElement(ScreencapAccountDeleted, {
				email: user.email,
				recordings: removed,
				webUrl,
			}) as ReactElement<unknown, string | JSXElementConstructor<unknown>>,
		});
	} catch (error) {
		console.error("[screencap-delete] confirmation email failed", error);
	}

	const name = [user.name, user.lastName].filter((x) => x?.trim()).join(" ");
	await alert(
		deletionAlertText({
			name: name || null,
			email: user.email,
			createdAt: user.created_at,
			recordings: removed,
			plan: planWords(plan),
			now: now(),
		}),
	);

	return { ok: true };
}
