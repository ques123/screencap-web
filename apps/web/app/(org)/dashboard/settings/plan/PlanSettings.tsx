"use client";

import { Button, Card, CardDescription, CardTitle } from "@cap/ui";
import { useState } from "react";

type Props = {
	reason: string;
	retentionDays: number;
	status: string | null;
	periodEnd: string | null;
	cancelAtPeriodEnd: boolean;
	canPay: boolean;
};

function formatDate(iso: string | null) {
	if (!iso) return null;
	return new Date(iso).toLocaleDateString("en-GB", {
		day: "numeric",
		month: "long",
		year: "numeric",
		timeZone: "UTC",
	});
}

export function PlanSettings({
	reason,
	retentionDays,
	status,
	periodEnd,
	cancelAtPeriodEnd,
	canPay,
}: Props) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function go(path: string) {
		setBusy(true);
		setError(null);
		try {
			const res = await fetch(path, { method: "POST" });
			const data = (await res.json().catch(() => null)) as {
				url?: string;
				error?: string;
			} | null;
			if (!res.ok || !data?.url) {
				setError(data?.error ?? "Something went wrong. Try again.");
				setBusy(false);
				return;
			}
			window.location.href = data.url;
		} catch {
			setError("Something went wrong. Try again.");
			setBusy(false);
		}
	}

	const date = formatDate(periodEnd);
	let title = "You're on Pro";
	let body: string | null = null;
	let isPro = true;
	if (reason === "early_member")
		body = "You joined before the paid plan started, so Pro is free for you.";
	else if (reason === "subscribed") {
		if (status === "past_due")
			body = "Your last payment failed. Update your card to stay on Pro.";
		else if (cancelAtPeriodEnd && date)
			body = `Ends on ${date}. After that your account moves to the free plan.`;
		else body = date ? `$5 a month. Renews on ${date}.` : "$5 a month.";
	} else if (reason === "free" || reason === "forced_free") {
		isPro = false;
		title = "You're on the free plan";
		body = `Videos stay available for ${retentionDays} days after you record them, then they expire.`;
	}

	return (
		<div className="flex flex-col gap-6">
			<Card className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
				<div className="space-y-1">
					<CardTitle>{title}</CardTitle>
					{body && <CardDescription>{body}</CardDescription>}
				</div>
				{reason === "subscribed" && (
					<Button
						type="button"
						size="sm"
						variant="gray"
						spinner={busy}
						disabled={busy}
						onClick={() => go("/api/screencap/billing/portal")}
					>
						Manage billing
					</Button>
				)}
			</Card>
			{!isPro && (
				<Card className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
					<div className="space-y-1">
						<CardTitle>Pro, $5 a month</CardTitle>
						<CardDescription>
							Your videos do not expire. Cancel any time.
						</CardDescription>
					</div>
					<Button
						type="button"
						size="sm"
						variant="dark"
						spinner={busy}
						disabled={busy || !canPay}
						onClick={() => go("/api/screencap/billing/checkout")}
					>
						Upgrade to Pro
					</Button>
				</Card>
			)}
			{error && <p className="text-sm text-red-11">{error}</p>}
		</div>
	);
}
