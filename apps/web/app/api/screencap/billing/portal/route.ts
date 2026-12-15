import { db } from "@cap/database";
import { getCurrentUser } from "@cap/database/auth/session";
import { screencapSubscriptions, type users } from "@cap/database/schema";
import { serverEnv } from "@cap/env";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import {
	screencapStripe,
	screencapStripeAvailable,
} from "@/lib/screencap-stripe";

export const dynamic = "force-dynamic";

export async function POST() {
	const user = await getCurrentUser();
	if (!user)
		return NextResponse.json({ error: "Not signed in" }, { status: 401 });
	if (!screencapStripeAvailable())
		return NextResponse.json(
			{ error: "Billing is not available yet." },
			{ status: 503 },
		);
	const [row] = await db()
		.select({ customer: screencapSubscriptions.stripeCustomerId })
		.from(screencapSubscriptions)
		.where(
			eq(
				screencapSubscriptions.userId,
				user.id as typeof users.$inferSelect.id,
			),
		)
		.limit(1);
	if (!row?.customer)
		return NextResponse.json(
			{ error: "No billing account found." },
			{ status: 404 },
		);
	try {
		const portal = await screencapStripe().billingPortal.sessions.create({
			customer: row.customer,
			return_url: `${serverEnv().WEB_URL}/dashboard/settings/plan`,
		});
		return NextResponse.json({ url: portal.url });
	} catch (error) {
		console.error("[screencap-billing] portal failed", error);
		return NextResponse.json(
			{ error: "Could not open billing." },
			{ status: 500 },
		);
	}
}
