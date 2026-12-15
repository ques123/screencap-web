import "server-only";
import { db } from "@cap/database";
import {
	screencapSubscriptions,
	screencapUserAdmin,
	users,
} from "@cap/database/schema";
import { getSettings } from "@cap/database/screencap-settings";
import { inArray } from "drizzle-orm";

export type ScreencapPlan = "pro" | "free";
export type ScreencapPlanReason =
	| "not_launched"
	| "comp"
	| "forced_free"
	| "subscribed"
	| "early_member"
	| "free";
export type ScreencapPlanInfo = {
	plan: ScreencapPlan;
	reason: ScreencapPlanReason;
	retentionDays: number;
	launchAt: Date | null;
	subscription: {
		status: string;
		currentPeriodEnd: Date | null;
		cancelAtPeriodEnd: boolean;
	} | null;
};

/** Stripe statuses that keep Pro on. past_due stays Pro while Stripe retries the card. */
export const PRO_SUBSCRIPTION_STATUSES: readonly string[] = [
	"active",
	"trialing",
	"past_due",
];

/**
 * Pure plan decision. Order: plan system off, admin override, paying, early member, free.
 * An account created exactly at launchAt is NOT an early member.
 */
export function decideScreencapPlan(input: {
	userCreatedAt: Date;
	launchAt: Date | null;
	override: "pro" | "free" | null;
	subscriptionStatus: string | null;
}): { plan: ScreencapPlan; reason: ScreencapPlanReason } {
	if (input.launchAt === null) return { plan: "pro", reason: "not_launched" };
	if (input.override === "pro") return { plan: "pro", reason: "comp" };
	if (input.override === "free") return { plan: "free", reason: "forced_free" };
	if (
		input.subscriptionStatus !== null &&
		PRO_SUBSCRIPTION_STATUSES.includes(input.subscriptionStatus)
	)
		return { plan: "pro", reason: "subscribed" };
	if (input.userCreatedAt.getTime() < input.launchAt.getTime())
		return { plan: "pro", reason: "early_member" };
	return { plan: "free", reason: "free" };
}

function parseLaunchAt(value: string | null): Date | null {
	if (!value) return null;
	const d = new Date(value);
	return Number.isNaN(d.getTime()) ? null : d;
}

/** Plans for many users in three queries. Unknown user ids come back as free. */
export async function getScreencapPlansForUsers(
	userIds: string[],
): Promise<Map<string, ScreencapPlanInfo>> {
	const out = new Map<string, ScreencapPlanInfo>();
	const ids = [...new Set(userIds)];
	if (ids.length === 0) return out;
	const settings = await getSettings();
	const launchAt = parseLaunchAt(settings.proLaunchAt);
	const retentionDays = settings.freeRetentionDays;
	type Id = typeof users.$inferSelect.id;
	const [userRows, adminRows, subRows] = await Promise.all([
		db()
			.select({ id: users.id, createdAt: users.created_at })
			.from(users)
			.where(inArray(users.id, ids as Id[])),
		db()
			.select({
				userId: screencapUserAdmin.userId,
				proOverride: screencapUserAdmin.proOverride,
			})
			.from(screencapUserAdmin)
			.where(inArray(screencapUserAdmin.userId, ids as Id[])),
		db()
			.select({
				userId: screencapSubscriptions.userId,
				status: screencapSubscriptions.status,
				currentPeriodEnd: screencapSubscriptions.currentPeriodEnd,
				cancelAtPeriodEnd: screencapSubscriptions.cancelAtPeriodEnd,
			})
			.from(screencapSubscriptions)
			.where(inArray(screencapSubscriptions.userId, ids as Id[])),
	]);
	const created = new Map(userRows.map((u) => [String(u.id), u.createdAt]));
	const overrides = new Map(
		adminRows.map((a) => [String(a.userId), a.proOverride ?? null]),
	);
	const subs = new Map(subRows.map((s) => [String(s.userId), s]));
	for (const id of ids) {
		const userCreatedAt = created.get(id);
		const sub = subs.get(id) ?? null;
		const subscription = sub?.status
			? {
					status: sub.status,
					currentPeriodEnd: sub.currentPeriodEnd ?? null,
					cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
				}
			: null;
		if (!userCreatedAt) {
			out.set(id, {
				plan: "free",
				reason: "free",
				retentionDays,
				launchAt,
				subscription: null,
			});
			continue;
		}
		const decision = decideScreencapPlan({
			userCreatedAt,
			launchAt,
			override: overrides.get(id) ?? null,
			subscriptionStatus: subscription?.status ?? null,
		});
		out.set(id, { ...decision, retentionDays, launchAt, subscription });
	}
	return out;
}

/** Never throws for a missing user or admin row; a user that does not exist is free. */
export async function getScreencapPlan(
	userId: string,
): Promise<ScreencapPlanInfo> {
	const map = await getScreencapPlansForUsers([userId]);
	const info = map.get(userId);
	if (info) return info;
	const settings = await getSettings();
	return {
		plan: "free",
		reason: "free",
		retentionDays: settings.freeRetentionDays,
		launchAt: parseLaunchAt(settings.proLaunchAt),
		subscription: null,
	};
}
