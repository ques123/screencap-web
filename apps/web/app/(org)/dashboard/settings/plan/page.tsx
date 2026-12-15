import { getCurrentUser } from "@cap/database/auth/session";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getScreencapPlan } from "@/lib/screencap-plan";
import {
	screencapStripeAvailable,
	syncScreencapSubscription,
} from "@/lib/screencap-stripe";
import { PlanSettings } from "./PlanSettings";

export const metadata: Metadata = { title: "Plan — Screencap" };
export const dynamic = "force-dynamic";

export default async function PlanPage() {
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
	const plan = await getScreencapPlan(user.id);
	if (plan.reason === "not_launched") redirect("/dashboard/settings/account");
	return (
		<PlanSettings
			reason={plan.reason}
			retentionDays={plan.retentionDays}
			status={plan.subscription?.status ?? null}
			periodEnd={plan.subscription?.currentPeriodEnd?.toISOString() ?? null}
			cancelAtPeriodEnd={plan.subscription?.cancelAtPeriodEnd ?? false}
			canPay={screencapStripeAvailable()}
		/>
	);
}
