import { db } from "@cap/database";
import { getCurrentUser } from "@cap/database/auth/session";
import { videos } from "@cap/database/schema";
import { and, count, eq, lte } from "drizzle-orm";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { getScreencapPlan } from "@/lib/screencap-plan";
import { alertUpgradeView } from "@/lib/screencap-pro-alerts";
import {
	screencapStripeAvailable,
	syncScreencapSubscription,
} from "@/lib/screencap-stripe";
import { PlanSettings } from "./PlanSettings";

export const metadata: Metadata = { title: "Plan — Screencap" };
export const dynamic = "force-dynamic";

const SOON_DAYS = 3;

/** Videos of this user whose expiry (createdAt + retentionDays) is at most 3 days away. */
async function countExpiringSoon(userId: string, retentionDays: number) {
	try {
		const cutoff = new Date(
			Date.now() + (SOON_DAYS - retentionDays) * 24 * 3600 * 1000,
		);
		const [row] = await db()
			.select({ n: count() })
			.from(videos)
			.where(
				and(
					eq(videos.ownerId, userId as (typeof videos.$inferSelect)["ownerId"]),
					lte(videos.createdAt, cutoff),
				),
			);
		return Number(row?.n ?? 0);
	} catch (error) {
		console.error("[screencap-plan] expiring count failed", error);
		return 0;
	}
}

export default async function PlanPage({
	searchParams,
}: {
	searchParams: Promise<{ upgraded?: string; from?: string }>;
}) {
	const { upgraded, from } = await searchParams;
	const user = await getCurrentUser();
	if (!user) redirect("/login");
	if (screencapStripeAvailable()) {
		// Read Stripe on every visit (it does nothing for an account with no Stripe customer). After
		// checkout the webhook may be late, and after a visit to the billing portal a cancellation
		// should show at once; this also heals a missed webhook.
		await syncScreencapSubscription(user.id).catch((error) =>
			console.error("[screencap-plan] sync failed", error),
		);
	}
	// Fail open: if the plan lookup breaks, behave as if the plan system were off.
	const plan = await getScreencapPlan(user.id).catch((error) => {
		console.error("[screencap-plan] plan lookup failed", error);
		return {
			plan: "pro" as const,
			reason: "not_launched" as const,
			retentionDays: 14,
			subscription: null,
		};
	});
	if (plan.reason === "not_launched") redirect("/dashboard/settings/account");
	const isFree = plan.reason === "free" || plan.reason === "forced_free";
	// Founder alert (Telegram): a free user opened the upgrade screen. After the response, never throws.
	if (isFree) {
		const userId = String(user.id);
		after(() =>
			alertUpgradeView(userId, typeof from === "string" ? from : null),
		);
	}
	const expiringSoon = isFree
		? await countExpiringSoon(String(user.id), plan.retentionDays).catch(
				() => 0,
			)
		: 0;
	return (
		<PlanSettings
			expiringSoon={expiringSoon}
			reason={plan.reason}
			retentionDays={plan.retentionDays}
			status={plan.subscription?.status ?? null}
			periodEnd={plan.subscription?.currentPeriodEnd?.toISOString() ?? null}
			cancelAtPeriodEnd={plan.subscription?.cancelAtPeriodEnd ?? false}
			canPay={screencapStripeAvailable()}
			// Straight back from a successful Stripe checkout: the page confirms the upgrade.
			justUpgraded={upgraded === "1" && plan.reason === "subscribed"}
		/>
	);
}
