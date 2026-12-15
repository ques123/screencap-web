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

export default async function PlanPage({
	searchParams,
}: {
	searchParams: Promise<{ upgraded?: string }>;
}) {
	const user = await getCurrentUser();
	if (!user) redirect("/login");
	const { upgraded } = await searchParams;
	if (upgraded && screencapStripeAvailable()) {
		// The webhook may be late; read Stripe now so the user sees Pro straight away.
		await syncScreencapSubscription(user.id).catch((error) =>
			console.error("[screencap-plan] sync after checkout failed", error),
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
