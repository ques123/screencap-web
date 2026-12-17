import "server-only";
import { db } from "@cap/database";
import {
	agentApiKeys,
	authApiKeys,
	mcpOAuthTokens,
	screencapArchivedVideos,
	screencapRemovedVideos,
	screencapSubscriptions,
	screencapUserAdmin,
	users,
	videos,
} from "@cap/database/schema";
import { and, desc, eq, isNull, like, or, sql } from "drizzle-orm";
import {
	clearExpiryWarningsForUser,
	countArchivedVideosForUsers,
	restoreArchivedVideosForUser,
} from "@/lib/screencap-archive";
import {
	getScreencapPlansForUsers,
	PRO_SUBSCRIPTION_STATUSES,
	type ScreencapPlanInfo,
	type ScreencapPlanReason,
} from "@/lib/screencap-plan";
import {
	screencapStripe,
	screencapStripeAvailable,
} from "@/lib/screencap-stripe";
import { isAdminEmail } from "./access";
import { logAdminAction, telegramAlert } from "./audit";
import { appsForUsers, getUserClients } from "./clients";
import { sendRemovalNotice } from "./notices";
import { listRecordings, removeRecordingInternal } from "./recordings";
import { getSettings } from "./settings";
import {
	classifySignupSource,
	getUserSource,
	sourcesForUsers,
} from "./sources";
import type {
	ActionInput,
	ActionResult,
	AdminUserDetail,
	AdminUserRow,
	SignupSource,
} from "./types";

const REVOKED = "screencap_revoked";

type UserId = typeof users.$inferSelect.id;

function likePattern(q: string): string {
	return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

async function findUser(userId: string) {
	const [u] = await db()
		.select()
		.from(users)
		.where(eq(users.id, userId as UserId))
		.limit(1);
	return u ?? null;
}

async function upsertAdminRow(
	userId: string,
	set: Partial<typeof screencapUserAdmin.$inferInsert>,
) {
	await db()
		.insert(screencapUserAdmin)
		.values({ userId: userId as UserId, ...set })
		.onDuplicateKeyUpdate({ set });
}

const userSelect = {
	id: users.id,
	email: users.email,
	name: users.name,
	createdAt: users.created_at,
	stripeSubscriptionStatus: users.stripeSubscriptionStatus,
	blockedAt: screencapUserAdmin.blockedAt,
	recordings:
		sql<number>`(SELECT COUNT(*) FROM ${videos} WHERE ${videos.ownerId} = ${users.id})`.mapWith(
			Number,
		),
	storedSeconds:
		sql<number>`(SELECT COALESCE(SUM(${videos.duration}), 0) FROM ${videos} WHERE ${videos.ownerId} = ${users.id})`.mapWith(
			Number,
		),
	lastActiveAt: sql<
		Date | string | null
	>`(SELECT MAX(${videos.createdAt}) FROM ${videos} WHERE ${videos.ownerId} = ${users.id})`,
};

type UserSelectRow = {
	id: string;
	email: string;
	name: string | null;
	createdAt: Date;
	stripeSubscriptionStatus: string | null;
	blockedAt: Date | null;
	recordings: number;
	storedSeconds: number;
	lastActiveAt: Date | string | null;
};

function toRow(
	r: UserSelectRow,
	apps: string[] = [],
	source: SignupSource = classifySignupSource(null),
	planInfo?: ScreencapPlanInfo,
	archivedVideos = 0,
): AdminUserRow {
	return {
		id: String(r.id),
		email: r.email,
		name: r.name,
		createdAt: r.createdAt,
		recordings: r.recordings,
		storedSeconds: r.storedSeconds,
		lastActiveAt: r.lastActiveAt ? new Date(r.lastActiveAt) : null,
		blocked: r.blockedAt !== null,
		proRevoked: r.stripeSubscriptionStatus === REVOKED,
		apps,
		source,
		plan: planInfo?.plan ?? "pro",
		planLabel: planInfo ? planLabel(planInfo) : "Pro (paid plan not launched)",
		archivedVideos,
	};
}

const PLAN_REASON_LABELS: Record<ScreencapPlanReason, string> = {
	not_launched: "Pro (paid plan not launched)",
	comp: "Pro (given by admin)",
	forced_free: "Free (set by admin)",
	subscribed: "Pro (paying)",
	early_member: "Pro (early member)",
	free: "Free",
};

export function planLabel(info: {
	plan: "pro" | "free";
	reason: ScreencapPlanReason;
}): string {
	return PLAN_REASON_LABELS[info.reason];
}

export async function listUsers(opts: {
	q?: string;
	limit?: number;
	offset?: number;
}): Promise<{ rows: AdminUserRow[]; total: number }> {
	const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
	const offset = Math.max(opts.offset ?? 0, 0);
	const q = opts.q?.trim();
	const where = q
		? or(
				eq(users.id, q as UserId),
				like(users.email, likePattern(q)),
				like(users.name, likePattern(q)),
			)
		: undefined;
	const [rows, [tot]] = await Promise.all([
		db()
			.select(userSelect)
			.from(users)
			.leftJoin(screencapUserAdmin, eq(screencapUserAdmin.userId, users.id))
			.where(where)
			.orderBy(desc(users.created_at))
			.limit(limit)
			.offset(offset),
		db()
			.select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
			.from(users)
			.where(where),
	]);
	const ids = rows.map((r) => String(r.id));
	const [apps, sources, plans, archived] = await Promise.all([
		appsForUsers(ids),
		sourcesForUsers(ids),
		getScreencapPlansForUsers(ids),
		countArchivedVideosForUsers(ids),
	]);
	return {
		rows: rows.map((r) =>
			toRow(
				r as unknown as UserSelectRow,
				apps.get(String(r.id)),
				sources.get(String(r.id)),
				plans.get(String(r.id)),
				archived.get(String(r.id)) ?? 0,
			),
		),
		total: tot?.n ?? 0,
	};
}

export async function getUserDetail(
	userId: string,
): Promise<AdminUserDetail | null> {
	const [row] = await db()
		.select(userSelect)
		.from(users)
		.leftJoin(screencapUserAdmin, eq(screencapUserAdmin.userId, users.id))
		.where(eq(users.id, userId as UserId))
		.limit(1);
	if (!row) return null;
	const [admin] = await db()
		.select()
		.from(screencapUserAdmin)
		.where(eq(screencapUserAdmin.userId, userId as UserId))
		.limit(1);
	const [recent, settings, clients, source, plans, archived] =
		await Promise.all([
			listRecordings({ ownerId: userId, limit: 50 }),
			getSettings(),
			getUserClients(userId),
			getUserSource(userId),
			getScreencapPlansForUsers([userId]),
			countArchivedVideosForUsers([userId]),
		]);
	const storageOverride = admin?.storageHoursOverride ?? null;
	const recordingOverride = admin?.recordingMinutesOverride ?? null;
	return {
		...toRow(
			row as unknown as UserSelectRow,
			clients.installed.map((c) =>
				[c.label, c.version].filter(Boolean).join(" "),
			),
			source,
			plans.get(userId),
			archived.get(userId) ?? 0,
		),
		proOverride: admin?.proOverride ?? null,
		blockedAt: admin?.blockedAt ?? null,
		blockReason: admin?.blockReason ?? null,
		storageHoursOverride: storageOverride,
		recordingMinutesOverride: recordingOverride,
		note: admin?.note ?? null,
		recentRecordings: recent.rows,
		clients,
		limits: {
			storageHours: storageOverride ?? settings.maxStorageHours,
			recordingMinutes: recordingOverride ?? settings.maxRecordingMinutes,
			storageFromOverride: storageOverride !== null,
			recordingFromOverride: recordingOverride !== null,
		},
	};
}

/** Marks blocked, signs out every session and hides all their recordings. No logging. */
type Tx = Parameters<Parameters<ReturnType<typeof db>["transaction"]>[0]>[0];

// Browser sessions die with authSessionVersion; the desktop app, API keys, agent keys and MCP tokens
// authenticate separately, so they are removed or revoked too.
async function revokeCredentials(tx: Tx, userId: string) {
	const now = new Date();
	await tx.delete(authApiKeys).where(eq(authApiKeys.userId, userId as UserId));
	await tx
		.update(agentApiKeys)
		.set({ revokedAt: now })
		.where(
			and(
				eq(agentApiKeys.userId, userId as UserId),
				isNull(agentApiKeys.revokedAt),
			),
		);
	await tx
		.update(mcpOAuthTokens)
		.set({ revokedAt: now })
		.where(
			and(
				eq(mcpOAuthTokens.userId, userId as UserId),
				isNull(mcpOAuthTokens.revokedAt),
			),
		);
}

async function applyBlock(userId: string, reason: string | null) {
	await db().transaction(async (tx) => {
		await revokeCredentials(tx, userId);
		const now = new Date();
		await tx
			.insert(screencapUserAdmin)
			.values({ userId: userId as UserId, blockedAt: now, blockReason: reason })
			.onDuplicateKeyUpdate({ set: { blockedAt: now, blockReason: reason } });
		await tx
			.update(users)
			.set({ authSessionVersion: sql`${users.authSessionVersion} + 1` })
			.where(eq(users.id, userId as UserId));
		await tx
			.update(videos)
			.set({ public: false })
			.where(eq(videos.ownerId, userId as UserId));
	});
}

export async function blockUser(
	userId: string,
	a: ActionInput,
): Promise<ActionResult> {
	try {
		const user = await findUser(userId);
		if (!user) return { ok: false, error: "User not found." };
		if (isAdminEmail(user.email))
			return { ok: false, error: "Admins cannot be blocked from the panel." };
		await applyBlock(userId, a.reason ?? null);
		// A blocked account cannot sign in to cancel, so stop its Pro subscription from renewing.
		const billing = await stopScreencapRenewal(userId);
		let notified = false;
		if (a.notify && a.reason)
			notified = await sendRemovalNotice({
				kind: "account",
				to: user.email,
				reason: a.reason,
				source: a.source ?? "own",
			});
		await logAdminAction({
			adminEmail: a.adminEmail,
			action: "user.block",
			targetType: "user",
			targetId: userId,
			targetLabel: user.email,
			reason: a.reason ?? null,
			source: a.source ?? null,
			notified,
		});
		await telegramAlert(
			`Screencap admin: blocked ${user.email} by ${a.adminEmail}. Reason: ${a.reason ?? "none"}.${billing}`,
		);
		return {
			ok: true,
			message: `User blocked, signed out everywhere, and recordings made private.${billing}`,
			notified,
		};
	} catch (error) {
		console.error("[screencap-admin] blockUser failed", error);
		return { ok: false, error: "Could not block the user." };
	}
}

export async function unblockUser(
	userId: string,
	a: Omit<ActionInput, "notify">,
): Promise<ActionResult> {
	try {
		const user = await findUser(userId);
		if (!user) return { ok: false, error: "User not found." };
		await upsertAdminRow(userId, { blockedAt: null, blockReason: null });
		await logAdminAction({
			adminEmail: a.adminEmail,
			action: "user.unblock",
			targetType: "user",
			targetId: userId,
			targetLabel: user.email,
			reason: a.reason ?? null,
		});
		return {
			ok: true,
			message:
				"User unblocked. Their recordings stay private until they change them.",
		};
	} catch (error) {
		console.error("[screencap-admin] unblockUser failed", error);
		return { ok: false, error: "Could not unblock the user." };
	}
}

export async function signOutEverywhere(
	userId: string,
	adminEmail: string,
): Promise<ActionResult> {
	try {
		const user = await findUser(userId);
		if (!user) return { ok: false, error: "User not found." };
		await db().transaction(async (tx) => {
			await tx
				.update(users)
				.set({ authSessionVersion: sql`${users.authSessionVersion} + 1` })
				.where(eq(users.id, userId as UserId));
			await revokeCredentials(tx, userId);
		});
		await logAdminAction({
			adminEmail,
			action: "user.signout",
			targetType: "user",
			targetId: userId,
			targetLabel: user.email,
		});
		return {
			ok: true,
			message:
				"Signed out of every session, including the Mac app and API keys.",
		};
	} catch (error) {
		console.error("[screencap-admin] signOutEverywhere failed", error);
		return { ok: false, error: "Could not sign the user out." };
	}
}

/**
 * Sets the user's live Screencap Pro subscription to end at the close of the period already paid for,
 * so it is never charged again. Returns a sentence for the admin (empty when there is nothing to stop).
 */
async function stopScreencapRenewal(userId: string): Promise<string> {
	try {
		const [row] = await db()
			.select()
			.from(screencapSubscriptions)
			.where(eq(screencapSubscriptions.userId, userId as UserId))
			.limit(1);
		if (
			!row?.stripeSubscriptionId ||
			!row.status ||
			!PRO_SUBSCRIPTION_STATUSES.includes(row.status) ||
			row.cancelAtPeriodEnd
		)
			return "";
		if (!screencapStripeAvailable())
			return " Their Pro subscription could not be stopped (Stripe is not configured): cancel it in Stripe.";
		await screencapStripe().subscriptions.update(row.stripeSubscriptionId, {
			cancel_at_period_end: true,
		});
		await db()
			.update(screencapSubscriptions)
			.set({ cancelAtPeriodEnd: true })
			.where(eq(screencapSubscriptions.userId, userId as UserId));
		return " Their Pro subscription will not renew.";
	} catch (error) {
		console.error("[screencap-admin] could not stop renewal", error);
		return " Their Pro subscription could NOT be stopped: cancel it in Stripe.";
	}
}

/** True when the user pays for Pro and the subscription is not already set to end. */
async function hasRenewingSubscription(userId: string): Promise<boolean> {
	const [row] = await db()
		.select()
		.from(screencapSubscriptions)
		.where(eq(screencapSubscriptions.userId, userId as UserId))
		.limit(1);
	return Boolean(
		row?.stripeSubscriptionId &&
			row.status &&
			PRO_SUBSCRIPTION_STATUSES.includes(row.status) &&
			!row.cancelAtPeriodEnd,
	);
}

/** Best effort: cancels the user's Screencap Pro subscription in Stripe now and drops the row. */
export async function cancelScreencapSubscription(userId: string) {
	try {
		const [row] = await db()
			.select()
			.from(screencapSubscriptions)
			.where(eq(screencapSubscriptions.userId, userId as UserId))
			.limit(1);
		if (!row) return;
		if (row.stripeSubscriptionId && screencapStripeAvailable()) {
			try {
				await screencapStripe().subscriptions.cancel(row.stripeSubscriptionId);
			} catch (error) {
				console.error("[screencap-admin] Stripe cancel failed", error);
			}
		}
		// Best effort: remove the customer too, so the user's email does not stay at Stripe.
		if (row.stripeCustomerId && screencapStripeAvailable()) {
			try {
				await screencapStripe().customers.del(row.stripeCustomerId);
			} catch (error) {
				console.error("[screencap-admin] Stripe customer delete failed", error);
			}
		}
		await db()
			.delete(screencapSubscriptions)
			.where(eq(screencapSubscriptions.userId, userId as UserId));
	} catch (error) {
		console.error("[screencap-admin] subscription cleanup failed", error);
	}
}

export async function deleteAccount(
	userId: string,
	a: ActionInput,
): Promise<ActionResult> {
	try {
		const user = await findUser(userId);
		if (!user) return { ok: false, error: "User not found." };
		if (isAdminEmail(user.email))
			return { ok: false, error: "Admins cannot be deleted from the panel." };
		const owned = await db()
			.select({ id: videos.id })
			.from(videos)
			.where(eq(videos.ownerId, userId as UserId));
		let removed = 0;
		const failures: string[] = [];
		for (const v of owned) {
			const res = await removeRecordingInternal(
				String(v.id),
				{
					adminEmail: a.adminEmail,
					reason: a.reason,
					source: a.source,
					notify: false,
				},
				{ quiet: true },
			);
			if (res.ok) removed += 1;
			else failures.push(String(v.id));
		}
		// Archived (expired) videos are handled like live ones: moved into the removal table, so the
		// nightly purge deletes their stored files after the same 7 day undo window.
		try {
			removed += await moveArchivedToRemoved(userId, user.email, a);
		} catch (error) {
			console.error("[screencap-admin] archived videos not moved", error);
			failures.push("archived");
		}
		await cancelScreencapSubscription(userId);
		try {
			await clearExpiryWarningsForUser(userId);
		} catch (error) {
			console.error("[screencap-admin] expiry warnings not cleared", error);
		}
		await applyBlock(userId, a.reason ?? "Account removed");
		let notified = false;
		if (a.notify && a.reason)
			notified = await sendRemovalNotice({
				kind: "account",
				to: user.email,
				reason: a.reason,
				source: a.source ?? "own",
			});
		await logAdminAction({
			adminEmail: a.adminEmail,
			action: "user.delete",
			targetType: "user",
			targetId: userId,
			targetLabel: user.email,
			reason: a.reason ?? null,
			source: a.source ?? null,
			notified,
			details: { recordingsRemoved: removed, failed: failures },
		});
		await telegramAlert(
			`Screencap admin: deleted account ${user.email} (${removed} recordings removed) by ${a.adminEmail}. Reason: ${a.reason ?? "none"}`,
		);
		if (failures.length)
			return {
				ok: false,
				error: `Account blocked, but ${failures.length} recording(s) could not be removed. Try again.`,
			};
		return {
			ok: true,
			message: `Account blocked and ${removed} recording(s) removed. They can be restored for 7 days.`,
			notified,
		};
	} catch (error) {
		console.error("[screencap-admin] deleteAccount failed", error);
		return { ok: false, error: "Could not delete the account." };
	}
}

/** Moves a user's archived videos into screencap_removed_videos (so the purge deletes their files). */
export async function moveArchivedToRemoved(
	userId: string,
	ownerEmail: string,
	a: ActionInput,
): Promise<number> {
	const rows = await db()
		.select()
		.from(screencapArchivedVideos)
		.where(eq(screencapArchivedVideos.ownerId, userId as UserId));
	let moved = 0;
	for (const row of rows) {
		if (row.state === "archived") {
			const now = new Date();
			const values = {
				videoId: row.videoId,
				ownerId: row.ownerId,
				ownerEmail,
				title: row.title,
				snapshot: row.snapshot,
				state: "removed" as const,
				reason: a.reason ?? null,
				source: a.source ?? "own",
				removedBy: a.adminEmail,
				removedAt: now,
				purgeAfter: new Date(now.getTime() + 7 * 24 * 3600 * 1000),
				resolvedAt: null,
			};
			await db().transaction(async (tx) => {
				await tx
					.insert(screencapRemovedVideos)
					.values(values)
					.onDuplicateKeyUpdate({ set: values });
				await tx
					.delete(screencapArchivedVideos)
					.where(eq(screencapArchivedVideos.videoId, row.videoId));
			});
			moved += 1;
		} else {
			// Restored: the live video was removed above, nothing left to keep.
			await db()
				.delete(screencapArchivedVideos)
				.where(eq(screencapArchivedVideos.videoId, row.videoId));
		}
	}
	return moved;
}

export async function setProOverride(
	userId: string,
	override: "pro" | "free" | null,
	adminEmail: string,
): Promise<ActionResult> {
	try {
		if (override !== null && override !== "pro" && override !== "free")
			return { ok: false, error: "Unknown plan setting." };
		const user = await findUser(userId);
		if (!user) return { ok: false, error: "User not found." };
		// Giving Pro or forcing Free would leave a paying user charged for a plan they no longer get
		// through the subscription. Stop the renewal first (Stripe or the user's Manage billing).
		if (override !== null && (await hasRenewingSubscription(userId)))
			return {
				ok: false,
				error:
					"This user pays for Pro and it renews. Cancel or end their subscription in Stripe first, then set the plan.",
			};
		await upsertAdminRow(userId, { proOverride: override });
		// A warning from before this change must not let a later archive skip a fresh warning.
		await clearExpiryWarningsForUser(userId);
		let restoreNote = "";
		if (override === "pro") {
			const r = await restoreArchivedVideosForUser(userId);
			if (r.restored > 0 || r.failed > 0)
				restoreNote = ` ${r.restored} archived video(s) restored${r.failed ? `, ${r.failed} could not be restored` : ""}.`;
		}
		await logAdminAction({
			adminEmail,
			action: "user.pro_override",
			targetType: "user",
			targetId: userId,
			targetLabel: user.email,
			details: { proOverride: override },
		});
		return {
			ok: true,
			message: `Plan set to ${override === "pro" ? "Pro (given by admin)" : override === "free" ? "Free (forced)" : "automatic"}.${restoreNote}`,
		};
	} catch (error) {
		console.error("[screencap-admin] setProOverride failed", error);
		return { ok: false, error: "Could not change the plan." };
	}
}

function validOverride(v: number | null): boolean {
	return v === null || (Number.isInteger(v) && v > 0 && v < 10_000_000);
}

export async function setUserOverrides(
	userId: string,
	o: {
		storageHoursOverride: number | null;
		recordingMinutesOverride: number | null;
		note?: string | null;
	},
	adminEmail: string,
): Promise<ActionResult> {
	try {
		if (
			!validOverride(o.storageHoursOverride) ||
			!validOverride(o.recordingMinutesOverride)
		)
			return {
				ok: false,
				error:
					"Limits must be whole numbers above 0, or empty to use the default.",
			};
		const user = await findUser(userId);
		if (!user) return { ok: false, error: "User not found." };
		const set: Partial<typeof screencapUserAdmin.$inferInsert> = {
			storageHoursOverride: o.storageHoursOverride,
			recordingMinutesOverride: o.recordingMinutesOverride,
		};
		if (o.note !== undefined) set.note = o.note?.trim() ? o.note.trim() : null;
		await upsertAdminRow(userId, set);
		await logAdminAction({
			adminEmail,
			action: "user.limits",
			targetType: "user",
			targetId: userId,
			targetLabel: user.email,
			details: {
				storageHoursOverride: o.storageHoursOverride,
				recordingMinutesOverride: o.recordingMinutesOverride,
			},
		});
		return { ok: true, message: "Limits saved." };
	} catch (error) {
		console.error("[screencap-admin] setUserOverrides failed", error);
		return { ok: false, error: "Could not save the limits." };
	}
}

export async function setProRevoked(
	userId: string,
	revoked: boolean,
	adminEmail: string,
): Promise<ActionResult> {
	try {
		const user = await findUser(userId);
		if (!user) return { ok: false, error: "User not found." };
		await db()
			.update(users)
			.set({ stripeSubscriptionStatus: revoked ? REVOKED : null })
			.where(eq(users.id, userId as UserId));
		await logAdminAction({
			adminEmail,
			action: revoked ? "user.pro_revoke" : "user.pro_restore",
			targetType: "user",
			targetId: userId,
			targetLabel: user.email,
		});
		return {
			ok: true,
			message: revoked ? "Pro revoked." : "Pro restored.",
		};
	} catch (error) {
		console.error("[screencap-admin] setProRevoked failed", error);
		return { ok: false, error: "Could not change Pro." };
	}
}

export async function isUserBlocked(u: {
	id?: string;
	email?: string;
}): Promise<boolean> {
	try {
		let id = u.id;
		if (!id && u.email) {
			const email = u.email.trim().toLowerCase();
			const settings = await getSettings();
			const domain = email.split("@")[1] ?? "";
			if (
				settings.blockedEmails.includes(email) ||
				settings.blockedEmails.includes(domain)
			)
				return true;
			const [found] = await db()
				.select({ id: users.id })
				.from(users)
				.where(eq(users.email, email))
				.limit(1);
			id = found ? String(found.id) : undefined;
		}
		if (!id) return false;
		const [row] = await db()
			.select({ blockedAt: screencapUserAdmin.blockedAt })
			.from(screencapUserAdmin)
			.where(and(eq(screencapUserAdmin.userId, id as UserId)))
			.limit(1);
		return Boolean(row?.blockedAt);
	} catch {
		return false;
	}
}

export { getUserLimitOverrides } from "./limit-overrides";
