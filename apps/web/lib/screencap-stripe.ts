import "server-only";
import { db } from "@cap/database";
import { screencapSubscriptions, type users } from "@cap/database/schema";
import { serverEnv } from "@cap/env";
import { eq } from "drizzle-orm";
import Stripe from "stripe";
import { restoreArchivedVideosForUser } from "@/lib/screencap-archive";
import { getScreencapPlan } from "@/lib/screencap-plan";

type UserId = typeof users.$inferSelect.id;

/** True only when both the secret key and the price id are configured. */
export function screencapStripeAvailable(): boolean {
	const env = serverEnv();
	return Boolean(
		env.SCREENCAP_STRIPE_SECRET_KEY && env.SCREENCAP_STRIPE_PRICE_ID,
	);
}

/** Never call without checking screencapStripeAvailable() first. */
export function screencapStripe(): Stripe {
	const key = serverEnv().SCREENCAP_STRIPE_SECRET_KEY;
	if (!key) throw new Error("SCREENCAP_STRIPE_SECRET_KEY is not set");
	return new Stripe(key, {
		apiVersion: "2023-10-16",
		appInfo: { name: "Screencap" },
	});
}

export function screencapPriceId(): string | null {
	return serverEnv().SCREENCAP_STRIPE_PRICE_ID ?? null;
}

const STATUS_RANK: Record<string, number> = {
	active: 0,
	trialing: 0,
	past_due: 0,
};

/** Best subscription for our price: live statuses first, then the most recently created. */
export function pickScreencapSubscription(
	subs: Stripe.Subscription[],
	priceId: string,
): Stripe.Subscription | null {
	const matching = subs.filter((s) =>
		s.items.data.some((i) => i.price.id === priceId),
	);
	if (matching.length === 0) return null;
	return [...matching].sort((a, b) => {
		const ra = STATUS_RANK[a.status] ?? 1;
		const rb = STATUS_RANK[b.status] ?? 1;
		if (ra !== rb) return ra - rb;
		return b.created - a.created;
	})[0] as Stripe.Subscription;
}

export async function storeScreencapCustomerId(
	userId: string,
	customerId: string,
) {
	await db()
		.insert(screencapSubscriptions)
		.values({ userId: userId as UserId, stripeCustomerId: customerId })
		.onDuplicateKeyUpdate({ set: { stripeCustomerId: customerId } });
}

/**
 * Reads the user's subscriptions fresh from Stripe and mirrors the best one into
 * screencap_subscriptions. Safe to call repeatedly. When the user is Pro by subscription afterwards,
 * archived videos are restored. Does nothing when the user has no stored customer.
 */
export async function syncScreencapSubscription(
	userId: string,
	opts?: { stripe?: Stripe },
): Promise<{ status: string | null }> {
	const priceId = screencapPriceId();
	if (!priceId) return { status: null };
	const [row] = await db()
		.select()
		.from(screencapSubscriptions)
		.where(eq(screencapSubscriptions.userId, userId as UserId))
		.limit(1);
	if (!row?.stripeCustomerId) return { status: null };

	const client = opts?.stripe ?? screencapStripe();
	const list = await client.subscriptions.list({
		customer: row.stripeCustomerId,
		status: "all",
		limit: 100,
	});
	const sub = pickScreencapSubscription(list.data, priceId);

	if (!sub) {
		await db()
			.update(screencapSubscriptions)
			.set({
				status: "canceled",
				stripeSubscriptionId: null,
				cancelAtPeriodEnd: false,
			})
			.where(eq(screencapSubscriptions.userId, userId as UserId));
		return { status: "canceled" };
	}

	// Stripe API 2023-10-16 (stripe-node 14): the period end is on the subscription itself
	// (current_period_end, unix seconds). Newer API versions move it to the item, so fall back.
	const itemEnd = (
		sub.items.data[0] as unknown as { current_period_end?: number } | undefined
	)?.current_period_end;
	const periodEnd = sub.current_period_end ?? itemEnd ?? null;
	await db()
		.update(screencapSubscriptions)
		.set({
			stripeSubscriptionId: sub.id,
			status: sub.status,
			priceId,
			currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
			cancelAtPeriodEnd: sub.cancel_at_period_end,
		})
		.where(eq(screencapSubscriptions.userId, userId as UserId));

	const plan = await getScreencapPlan(userId);
	if (plan.plan === "pro" && plan.reason === "subscribed")
		await restoreArchivedVideosForUser(userId);
	return { status: sub.status };
}
