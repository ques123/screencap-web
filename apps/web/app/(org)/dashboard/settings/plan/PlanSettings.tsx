"use client";

import { Button, Card, CardDescription, CardTitle } from "@cap/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useDashboardContext } from "@/app/(org)/dashboard/Contexts";
import { PlanStrip, ProBar } from "@/components/screencap/PlanMarks";
import "@/app/screencap-plan-pages.css";

type Props = {
	reason: string;
	retentionDays: number;
	status: string | null;
	periodEnd: string | null;
	cancelAtPeriodEnd: boolean;
	canPay: boolean;
	/** Number of this user's videos that expire within the next 3 days. */
	expiringSoon: number;
	/** True on the first view after a successful checkout (?upgraded=1 and now subscribed). */
	justUpgraded?: boolean;
};

function formatDate(iso: string | null) {
	if (!iso) return null;
	return new Date(iso).toLocaleDateString("en-GB", {
		day: "numeric",
		month: "short",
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
	expiringSoon,
	justUpgraded = false,
}: Props) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	// The sidebar and the rest of the dashboard get the plan from the layout, which is rendered
	// alongside this page and so can still hold the plan from before Stripe was read (straight after
	// paying, or after cancelling in the billing portal). When they disagree with this page, reload
	// the layout data once so the whole dashboard shows the same plan.
	const router = useRouter();
	const { user } = useDashboardContext();
	const refreshed = useRef(false);
	const shellPlan = user?.screencapPlan;
	const shellReason = shellPlan?.reason;
	const shellStatus = shellPlan?.subscription?.status ?? null;
	const shellCancel = shellPlan?.subscription?.cancelAtPeriodEnd ?? false;
	useEffect(() => {
		if (refreshed.current || !shellReason) return;
		const paying = reason === "subscribed";
		const stale =
			shellReason !== reason ||
			(paying && (shellStatus !== status || shellCancel !== cancelAtPeriodEnd));
		if (stale) {
			refreshed.current = true;
			router.refresh();
		}
	}, [
		router,
		reason,
		status,
		cancelAtPeriodEnd,
		shellReason,
		shellStatus,
		shellCancel,
	]);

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
	const isFree = reason === "free" || reason === "forced_free";
	const errorLine = error && (
		<p role="alert" className="sc-plan-alert">
			{error}
		</p>
	);

	if (isFree) {
		return (
			<div className="sc-plan-sky">
				<div className="sc-plan-pair">
					<section className="sc-sticker sc-plan-card">
						<span className="sc-tag sc-tag--tilt">Your plan</span>
						<h2 className="sc-plan-name">Free</h2>
						<div className="sc-plan-price">
							<b>$0</b>
						</div>
						<p className="sc-plan-sub">No card needed</p>
						<div className="sc-plan-motif">
							<PlanStrip days={retentionDays} />
						</div>
						<ul className="sc-plan-list">
							<li>No limit on recording length, up to 4K</li>
							<li>No watermark</li>
							<li>Share links with view counts and comments</li>
							<li>
								Each video is available for {retentionDays} days, then it
								expires
							</li>
						</ul>
						{expiringSoon > 0 && (
							<div className="sc-plan-foot">
								<div className="sc-plan-warn">
									{expiringSoon === 1
										? "1 video expires in the next 3 days."
										: `${expiringSoon} videos expire in the next 3 days.`}
								</div>
							</div>
						)}
					</section>
					<section className="sc-sticker sc-plan-card sc-plan-card--pro">
						<h2 className="sc-plan-name">Pro</h2>
						<div className="sc-plan-price">
							<b>$5</b>
							<span>a month</span>
						</div>
						<p className="sc-plan-sub">Billed monthly on Stripe</p>
						<div className="sc-plan-motif">
							<ProBar days={retentionDays} />
						</div>
						<ul className="sc-plan-list">
							<li>Everything in Free</li>
							<li>Videos do not expire</li>
						</ul>
						<div className="sc-plan-foot">
							<button
								type="button"
								className="sc-btn sc-btn--dark sc-btn--lg"
								disabled={busy || !canPay}
								onClick={() => go("/api/screencap/billing/checkout")}
							>
								<span className="sc-rd" />
								Upgrade to Pro
							</button>
							<span className="sc-plan-foot-note">
								$5 a month. Cancel any time.
							</span>
						</div>
					</section>
				</div>
				{errorLine}
			</div>
		);
	}

	if (justUpgraded) {
		return (
			<div className="sc-plan-sky">
				<section className="sc-sticker sc-plan-confirm">
					<span className="sc-tag sc-plan-confirm-tag">Payment received</span>
					<h1 className="sc-plan-confirm-h1">You're on Pro!</h1>
					<p className="sc-plan-confirm-lead">Your videos do not expire.</p>
					<div className="sc-plan-confirm-bar">
						<ProBar days={retentionDays} />
					</div>
					<p className="sc-plan-confirm-money">
						<span>$5 a month.</span>
						{date && (
							<>
								{" "}
								<span>Renews on {date}.</span>
							</>
						)}{" "}
						<span>Cancel any time.</span>
					</p>
					<div className="sc-plan-confirm-acts">
						<Link
							href="/dashboard/caps"
							className="sc-btn sc-btn--dark sc-btn--lg"
						>
							<span className="sc-rd" />
							Go to my recordings
						</Link>
						<button
							type="button"
							className="sc-plan-confirm-link"
							disabled={busy}
							onClick={() => go("/api/screencap/billing/portal")}
						>
							Manage billing
						</button>
					</div>
					{errorLine}
				</section>
			</div>
		);
	}

	// Already on Pro, any later visit: the ordinary settings look.
	const pastDue = reason === "subscribed" && status === "past_due";
	const cancelling =
		reason === "subscribed" && !pastDue && cancelAtPeriodEnd && !!date;
	let lines: string[];
	if (reason === "early_member")
		lines = [
			"You joined before the paid plan started, so Pro is free for you. Your videos do not expire.",
		];
	else if (reason !== "subscribed")
		lines = ["Pro is included with your account. Your videos do not expire."];
	else if (pastDue) lines = [];
	else if (cancelling)
		lines = [
			`Ends on ${date}. After that your account moves to the free plan, where videos expire ${retentionDays} days after recording.`,
		];
	else
		lines = [
			"Your videos do not expire.",
			date ? `$5 a month. Renews on ${date}.` : "$5 a month.",
		];

	return (
		<div className="flex flex-col gap-6">
			<Card className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
				<div className="space-y-1">
					<CardTitle>You're on Pro</CardTitle>
					{pastDue && (
						<p
							role="alert"
							className="px-3 py-2 mt-2 text-sm rounded-lg border bg-amber-2 border-amber-4 text-amber-11"
						>
							Your last payment failed. Update your card to stay on Pro.
						</p>
					)}
					{lines.map((l) => (
						<CardDescription key={l}>{l}</CardDescription>
					))}
					{reason === "subscribed" && !pastDue && !cancelling && (
						<p className="text-xs text-gray-10">Cancel any time.</p>
					)}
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
						{pastDue ? "Update your card" : "Manage billing"}
					</Button>
				)}
			</Card>
			{error && (
				<p role="alert" className="text-sm text-red-11">
					{error}
				</p>
			)}
		</div>
	);
}
