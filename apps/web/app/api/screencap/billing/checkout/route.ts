import { db } from "@cap/database";
import { getCurrentUser } from "@cap/database/auth/session";
import { screencapSubscriptions, type users } from "@cap/database/schema";
import { serverEnv } from "@cap/env";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import type Stripe from "stripe";
import {
	getScreencapPlan,
	PRO_SUBSCRIPTION_STATUSES,
} from "@/lib/screencap-plan";
import {
	screencapPriceId,
	screencapStripe,
	screencapStripeAvailable,
	storeScreencapCustomerId,
	syncScreencapSubscription,
} from "@/lib/screencap-stripe";

export const dynamic = "force-dynamic";

const CHECKOUT_WINDOW_MS = 10 * 60 * 1000;

/** Best effort: expires the customer's other open checkout sessions that are older than `keep`. */
async function expireOlderOpenCheckouts(
	stripe: Stripe,
	customerId: string,
	keep: Stripe.Checkout.Session,
) {
	try {
		const open = await stripe.checkout.sessions.list({
			customer: customerId,
			status: "open",
			limit: 20,
		});
		for (const s of open.data) {
			if (s.id === keep.id) continue;
			// Only older ones: two requests racing each other then never expire each other's session.
			if (
				s.created > keep.created ||
				(s.created === keep.created && s.id > keep.id)
			)
				continue;
			await stripe.checkout.sessions.expire(s.id).catch((error: unknown) => {
				console.error(
					"[screencap-billing] could not expire checkout",
					s.id,
					error,
				);
			});
		}
	} catch (error) {
		console.error("[screencap-billing] could not list open checkouts", error);
	}
}

async function readRow(userId: string) {
	const [row] = await db()
		.select()
		.from(screencapSubscriptions)
		.where(
			eq(screencapSubscriptions.userId, userId as typeof users.$inferSelect.id),
		)
		.limit(1);
	return row;
}

export async function POST() {
	const user = await getCurrentUser();
	if (!user)
		return NextResponse.json({ error: "Not signed in" }, { status: 401 });

	const priceId = screencapPriceId();
	if (!screencapStripeAvailable() || !priceId)
		return NextResponse.json(
			{ error: "Billing is not available yet." },
			{ status: 503 },
		);
	let plan = await getScreencapPlan(user.id);
	if (plan.reason === "not_launched")
		return NextResponse.json(
			{ error: "Billing is not available yet." },
			{ status: 503 },
		);
	// A subscription that exists in Stripe but has not reached us yet must send the user to the
	// portal, never to a second checkout: sync first and look again.
	try {
		const stored = await readRow(String(user.id));
		if (stored?.stripeCustomerId) {
			await syncScreencapSubscription(String(user.id));
			plan = await getScreencapPlan(user.id);
		}
	} catch (error) {
		console.error("[screencap-billing] pre-checkout sync failed", error);
		return NextResponse.json(
			{ error: "Could not start checkout." },
			{ status: 500 },
		);
	}
	// An admin forced this account to Free: paying would not change its plan.
	if (plan.reason === "forced_free")
		return NextResponse.json(
			{
				error: "Your plan was set by support. Please contact us to change it.",
			},
			{ status: 409 },
		);
	// Early members and accounts given Pro by an admin must never be charged for what they have.
	if (plan.plan === "pro" && plan.reason !== "subscribed")
		return NextResponse.json(
			{ error: "You're already on Pro." },
			{ status: 409 },
		);

	try {
		const stripe = screencapStripe();
		const webUrl = serverEnv().WEB_URL;
		const returnUrl = `${webUrl}/dashboard/settings/plan`;
		const row = await readRow(String(user.id));

		let customerId = row?.stripeCustomerId ?? null;
		const replacedCustomerId = customerId;
		if (
			customerId &&
			row?.stripeSubscriptionId &&
			row.status &&
			PRO_SUBSCRIPTION_STATUSES.includes(row.status)
		) {
			const portal = await stripe.billingPortal.sessions.create({
				customer: customerId,
				return_url: returnUrl,
			});
			return NextResponse.json({ url: portal.url });
		}

		// A stored customer that Stripe no longer knows (deleted, or made with other keys) is replaced.
		if (customerId) {
			const existing = await stripe.customers
				.retrieve(customerId)
				.catch((error: { code?: string }) => {
					if (error?.code === "resource_missing") return null;
					throw error;
				});
			if (!existing || existing.deleted) customerId = null;
		}
		if (!customerId) {
			// The idempotency key makes two simultaneous requests share one customer (it includes the
			// customer being replaced, so a later replacement is not served the old answer).
			const customer = await stripe.customers.create(
				{ email: user.email, metadata: { userId: String(user.id) } },
				{
					idempotencyKey: `screencap-customer-${String(user.id)}-${replacedCustomerId ?? "first"}`,
				},
			);
			customerId = customer.id;
			await storeScreencapCustomerId(String(user.id), customerId);
		}

		// One open checkout per customer, so two tabs can never pay for two subscriptions:
		// clicks within the same 10 minutes share one session (idempotency key), and a newer session
		// expires every older open one for the customer.
		const params = {
			mode: "subscription" as const,
			customer: customerId,
			line_items: [{ price: priceId, quantity: 1 }],
			client_reference_id: String(user.id),
			subscription_data: { metadata: { userId: String(user.id) } },
			success_url: `${returnUrl}?upgraded=1`,
			cancel_url: returnUrl,
		};
		const bucket = Math.floor(Date.now() / CHECKOUT_WINDOW_MS);
		let session = await stripe.checkout.sessions.create(params, {
			idempotencyKey: `screencap-checkout-${String(user.id)}-${customerId}-${bucket}`,
		});
		// The shared session may already be finished or expired (a replay returns it as it is now).
		if (session.status !== "open" || !session.url)
			session = await stripe.checkout.sessions.create(params, {
				idempotencyKey: `screencap-checkout-${String(user.id)}-${customerId}-${bucket}-${Date.now()}`,
			});
		await expireOlderOpenCheckouts(stripe, customerId, session);
		if (!session.url)
			return NextResponse.json(
				{ error: "Could not start checkout." },
				{ status: 502 },
			);
		return NextResponse.json({ url: session.url });
	} catch (error) {
		console.error("[screencap-billing] checkout failed", error);
		return NextResponse.json(
			{ error: "Could not start checkout." },
			{ status: 500 },
		);
	}
}
