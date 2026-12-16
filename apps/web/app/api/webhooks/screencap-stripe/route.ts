import { db } from "@cap/database";
import { screencapSubscriptions, users } from "@cap/database/schema";
import { serverEnv } from "@cap/env";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import type Stripe from "stripe";
import {
	screencapPriceId,
	screencapStripe,
	screencapStripeAvailable,
	storeScreencapCustomerId,
	syncScreencapSubscription,
} from "@/lib/screencap-stripe";

export const dynamic = "force-dynamic";

const handled = new Set([
	"checkout.session.completed",
	"customer.subscription.created",
	"customer.subscription.updated",
	"customer.subscription.deleted",
	"invoice.payment_failed",
	"invoice.paid",
]);

const LIVE_STATUSES = ["active", "trialing", "past_due"];

type UserId = typeof users.$inferSelect.id;

function idOf(v: string | { id: string } | null | undefined): string | null {
	if (!v) return null;
	if (typeof v === "string") return v;
	return typeof v.id === "string" ? v.id : null;
}

function subscriptionHasOurPrice(sub: Stripe.Subscription, priceId: string) {
	// Defensive: a malformed or placeholder event must be ignored, not crash into a retry loop.
	const items = (sub as { items?: { data?: unknown } } | null)?.items?.data;
	return (
		Array.isArray(items) &&
		items.some(
			(i) => (i as { price?: { id?: string } } | null)?.price?.id === priceId,
		)
	);
}

function isMissing(error: unknown) {
	return (error as { code?: string } | null)?.code === "resource_missing";
}

export async function POST(request: Request) {
	const secret = serverEnv().SCREENCAP_STRIPE_WEBHOOK_SECRET;
	const priceId = screencapPriceId();
	if (!secret || !screencapStripeAvailable() || !priceId)
		return NextResponse.json({ error: "Not configured" }, { status: 503 });

	const signature = request.headers.get("stripe-signature");
	if (!signature)
		return NextResponse.json({ error: "Missing signature" }, { status: 400 });
	const raw = await request.text();
	const stripe = screencapStripe();
	let event: Stripe.Event;
	try {
		event = stripe.webhooks.constructEvent(raw, signature, secret);
	} catch {
		return NextResponse.json({ error: "Bad signature" }, { status: 400 });
	}

	if (!handled.has(event.type)) return NextResponse.json({ received: true });

	try {
		let customerId: string | null = null;
		let userId: string | null = null;
		let subscription: Stripe.Subscription | null = null;

		// Every decision uses the subscription as it is in Stripe now, never the event's copy: a replayed
		// or late event carries an old state (e.g. "active" for a subscription that has since ended).
		// An id Stripe does not know (a placeholder or test event) is acknowledged and ignored, so it
		// is not retried for days.
		const fresh = async (subId: string | null) => {
			if (!subId) return null;
			try {
				return await stripe.subscriptions.retrieve(subId);
			} catch (error) {
				if (isMissing(error)) return "missing" as const;
				throw error;
			}
		};
		let subId: string | null = null;
		const object = (event.data?.object ?? null) as Record<
			string,
			unknown
		> | null;
		if (!object) return NextResponse.json({ received: true });

		if (event.type === "checkout.session.completed") {
			const session = object as unknown as Stripe.Checkout.Session;
			if (session.mode !== "subscription")
				return NextResponse.json({ received: true });
			customerId = idOf(session.customer);
			userId = session.client_reference_id ?? null;
			subId = idOf(session.subscription);
		} else if (event.type.startsWith("customer.subscription.")) {
			const s0 = object as unknown as Stripe.Subscription;
			subId = typeof s0.id === "string" ? s0.id : null;
			customerId = idOf(s0.customer);
			if (!subId) return NextResponse.json({ received: true });
		} else {
			const invoice = object as unknown as Stripe.Invoice;
			customerId = idOf(invoice.customer);
			// Newer API versions no longer put the subscription on the invoice. Without it the
			// customer is enough: the sync below reads that customer's subscriptions from Stripe.
			subId = idOf(invoice.subscription);
		}
		const current = await fresh(subId);
		if (current === "missing") {
			console.warn(
				"[screencap-stripe] event for a subscription Stripe does not know",
				{
					type: event.type,
					id: event.id,
				},
			);
			return NextResponse.json({ received: true });
		}
		subscription = current;
		if (subscription) customerId = idOf(subscription.customer) ?? customerId;

		if (subscription && !subscriptionHasOurPrice(subscription, priceId))
			return NextResponse.json({ received: true });

		userId = subscription?.metadata?.userId || userId;
		if (!userId && customerId) {
			const customer = await stripe.customers
				.retrieve(customerId)
				.catch((error: unknown) => {
					if (isMissing(error)) return null;
					throw error;
				});
			if (customer && !customer.deleted)
				userId = customer.metadata?.userId || null;
		}
		if (!userId && customerId) {
			const [row] = await db()
				.select({ userId: screencapSubscriptions.userId })
				.from(screencapSubscriptions)
				.where(eq(screencapSubscriptions.stripeCustomerId, customerId))
				.limit(1);
			if (row) userId = String(row.userId);
		}
		if (!userId || !customerId) {
			console.warn("[screencap-stripe] event not mapped to a user", {
				type: event.type,
				id: event.id,
			});
			return NextResponse.json({ received: true });
		}
		const [user] = await db()
			.select({ id: users.id })
			.from(users)
			.where(eq(users.id, userId as UserId))
			.limit(1);
		if (!user) {
			console.warn("[screencap-stripe] unknown user in event", {
				id: event.id,
			});
			return NextResponse.json({ received: true });
		}

		// A late or replayed event from an older customer of the same user must never replace the stored
		// one (the sync would then find no subscription there and mark a paying user canceled). Store the
		// event's customer only when none is stored yet, or when its subscription is live on our price
		// right now in Stripe. A replayed checkout gets no exception: a genuine new checkout has a live
		// subscription anyway. Otherwise just sync the stored customer.
		const [stored] = await db()
			.select({ customerId: screencapSubscriptions.stripeCustomerId })
			.from(screencapSubscriptions)
			.where(eq(screencapSubscriptions.userId, userId as UserId))
			.limit(1);
		const storedId = stored?.customerId ?? null;
		const live =
			!!subscription &&
			LIVE_STATUSES.includes(subscription.status) &&
			subscriptionHasOurPrice(subscription, priceId);
		if (!storedId || storedId === customerId || live) {
			if (storedId !== customerId)
				await storeScreencapCustomerId(userId, customerId);
		}
		await syncScreencapSubscription(userId, { stripe });
		return NextResponse.json({ received: true });
	} catch (error) {
		console.error("[screencap-stripe] webhook failed", event.type, error);
		return NextResponse.json({ error: "Processing failed" }, { status: 500 });
	}
}
