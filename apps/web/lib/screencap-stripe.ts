import "server-only";
import { db } from "@cap/database";
import { screencapSubscriptions, type users } from "@cap/database/schema";
import { serverEnv } from "@cap/env";
import { eq } from "drizzle-orm";
import Stripe from "stripe";
import { logAdminAction } from "@/lib/screencap-admin/audit";
import {
	clearExpiryWarningsForUser,
	restoreArchivedVideosForUser,
} from "@/lib/screencap-archive";
import { getScreencapPlan } from "@/lib/screencap-plan";
import { alertNewSale, claimNewSale } from "@/lib/screencap-pro-alerts";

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

const LIVE_STATUSES = ["active", "trialing", "past_due"];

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
	opts?: {
		stripe?: Stripe;
		record?: typeof logAdminAction;
		claimSale?: typeof claimNewSale;
		alertSale?: typeof alertNewSale;
	},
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
	let list: Stripe.ApiList<Stripe.Subscription>;
	let customerGone = false;
	try {
		list = await client.subscriptions.list({
			customer: row.stripeCustomerId,
			status: "all",
			limit: 100,
		});
	} catch (error) {
		// The stored customer no longer exists in Stripe (deleted, or made with other keys): treat it as
		// "no subscription" and forget the customer so a later checkout creates a new one.
		if ((error as { code?: string } | null)?.code !== "resource_missing")
			throw error;
		customerGone = true;
		list = { data: [] } as unknown as Stripe.ApiList<Stripe.Subscription>;
	}
	const sub = pickScreencapSubscription(list.data, priceId);
	const liveOnPrice = list.data
		.filter(
			(s) =>
				LIVE_STATUSES.includes(s.status) &&
				s.items.data.some((i) => i.price.id === priceId),
		)
		.sort((a, b) => a.created - b.created);
	// Two live subscriptions on our price means the user paid twice (e.g. two checkouts finished at
	// once). Keep one (the oldest that is not already set to end) and cancel the rest now so they are
	// never charged again. The refund of the extra first payment is manual (the key cannot refund), so it
	// is recorded in the admin audit log (panel Log tab, CSV export), where it stays until handled. Nothing
	// is sent anywhere.
	const keep =
		liveOnPrice.find((s) => !s.cancel_at_period_end) ?? liveOnPrice[0];
	if (keep && liveOnPrice.length > 1) {
		const extras = liveOnPrice.filter((s) => s.id !== keep.id);
		const cancelled: string[] = [];
		const failed: string[] = [];
		for (const extra of extras) {
			try {
				await client.subscriptions.cancel(extra.id);
				cancelled.push(extra.id);
			} catch (error) {
				console.error(
					"[screencap-stripe] could not cancel duplicate",
					extra.id,
					error,
				);
				failed.push(extra.id);
			}
		}
		const todo = [
			cancelled.length
				? `Refund by hand in Stripe the first payment of ${cancelled.join(", ")} (cancelled automatically).`
				: "",
			failed.length
				? `Cancel AND refund by hand in Stripe: ${failed.join(", ")} (automatic cancel failed).`
				: "",
		]
			.filter(Boolean)
			.join(" ");
		console.error(
			`[screencap-stripe] user ${userId}: ${liveOnPrice.length} live subscriptions, kept ${keep.id}. ${todo}`,
		);
		await (opts?.record ?? logAdminAction)({
			adminEmail: "system (billing)",
			action: "billing.duplicate_subscription",
			targetType: "user",
			targetId: userId,
			targetLabel: `Duplicate Pro subscription: refund needed (kept ${keep.id})`,
			reason: todo,
			details: {
				kept: keep.id,
				cancelled,
				cancelFailed: failed,
				refundNeeded: [...cancelled, ...failed],
			},
		});
	}
	const mirrored = keep ?? sub;

	if (!mirrored) {
		await db()
			.update(screencapSubscriptions)
			.set({
				status: "canceled",
				stripeSubscriptionId: null,
				cancelAtPeriodEnd: false,
				...(customerGone ? { stripeCustomerId: null } : {}),
			})
			.where(eq(screencapSubscriptions.userId, userId as UserId));
		return { status: "canceled" };
	}

	// Stripe API 2023-10-16 (stripe-node 14): the period end is on the subscription itself
	// (current_period_end, unix seconds). Newer API versions move it to the item, so fall back.
	const itemEnd = (
		mirrored.items.data[0] as unknown as
			| { current_period_end?: number }
			| undefined
	)?.current_period_end;
	const periodEnd = mirrored.current_period_end ?? itemEnd ?? null;
	// A new paying customer: the stored status moves from not live to live. The claim is one
	// conditional UPDATE, so only one of the webhook and the plan page's sync alerts.
	let newSale = false;
	if (LIVE_STATUSES.includes(mirrored.status)) {
		try {
			newSale = await (opts?.claimSale ?? claimNewSale)(
				userId,
				mirrored.status,
			);
		} catch (error) {
			console.error("[screencap-stripe] sale claim failed", error);
		}
	}
	await db()
		.update(screencapSubscriptions)
		.set({
			stripeSubscriptionId: mirrored.id,
			status: mirrored.status,
			priceId,
			currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
			cancelAtPeriodEnd: mirrored.cancel_at_period_end,
		})
		.where(eq(screencapSubscriptions.userId, userId as UserId));

	const plan = await getScreencapPlan(userId);
	if (plan.plan === "pro") await clearExpiryWarningsForUser(userId);
	if (plan.plan === "pro" && plan.reason === "subscribed")
		await restoreArchivedVideosForUser(userId);
	if (newSale) {
		const item = mirrored.items.data.find((i) => i.price.id === priceId);
		// Fire and forget: never hold up the webhook or the plan page for Telegram.
		void (opts?.alertSale ?? alertNewSale)(userId, {
			unitAmount: item?.price.unit_amount ?? null,
			currency: item?.price.currency ?? null,
			interval: item?.price.recurring?.interval ?? null,
		});
	}
	return { status: mirrored.status };
}
