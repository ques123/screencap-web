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
	return typeof v === "string" ? v : v.id;
}

function subscriptionHasOurPrice(sub: Stripe.Subscription, priceId: string) {
	return sub.items.data.some((i) => i.price.id === priceId);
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

		if (event.type === "checkout.session.completed") {
			const session = event.data.object as Stripe.Checkout.Session;
			if (session.mode !== "subscription")
				return NextResponse.json({ received: true });
			customerId = idOf(session.customer);
			userId = session.client_reference_id ?? null;
			const subId = idOf(session.subscription);
			if (subId) subscription = await stripe.subscriptions.retrieve(subId);
		} else if (event.type.startsWith("customer.subscription.")) {
			subscription = event.data.object as Stripe.Subscription;
			customerId = idOf(subscription.customer);
		} else {
			const invoice = event.data.object as Stripe.Invoice;
			customerId = idOf(invoice.customer);
			// Newer API versions no longer put the subscription on the invoice. Without it the
			// customer is enough: the sync below reads that customer's subscriptions from Stripe.
			const subId = idOf(invoice.subscription);
			if (subId) subscription = await stripe.subscriptions.retrieve(subId);
		}

		if (subscription && !subscriptionHasOurPrice(subscription, priceId))
			return NextResponse.json({ received: true });

		userId = subscription?.metadata?.userId || userId;
		if (!userId && customerId) {
			const customer = await stripe.customers.retrieve(customerId);
			if (!customer.deleted) userId = customer.metadata?.userId || null;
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

		// A late event from an older customer of the same user must never replace the stored one (the
		// sync would then find no subscription there and mark a paying user canceled). Store the event's
		// customer only when none is stored yet, on a completed checkout, or for a live subscription on
		// our price. Otherwise just sync the stored customer.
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
		if (
			!storedId ||
			storedId === customerId ||
			event.type === "checkout.session.completed" ||
			live
		) {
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
