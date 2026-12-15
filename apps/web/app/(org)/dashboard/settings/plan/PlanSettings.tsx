"use client";

import { useState } from "react";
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
							<ProBar />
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
				<p className="sc-plan-line">
					Accounts created before the paid plan started have Pro at no charge.
				</p>
			</div>
		);
	}

	// Pro states: one centred card.
	const pastDue = reason === "subscribed" && status === "past_due";
	const cancelling =
		reason === "subscribed" && !pastDue && cancelAtPeriodEnd && !!date;
	const free = reason !== "subscribed";
	let sub: string;
	if (free)
		sub =
			reason === "early_member"
				? "Early member. You joined before the paid plan started, so Pro is free for you."
				: "Pro is included with your account.";
	else if (cancelling)
		sub = `Pro ends on ${date}. After that you are on the free plan, where videos are available for ${retentionDays} days.`;
	else sub = date ? `Renews on ${date}` : "";

	return (
		<div className="sc-plan-sky">
			<section className="sc-sticker sc-plan-card sc-plan-card--solo sc-plan-card--pro">
				<span className="sc-tag sc-tag--tilt">Your plan</span>
				<h2 className="sc-plan-name">Pro</h2>
				{pastDue && (
					<p className="sc-plan-alert sc-plan-alert--top">
						We could not take your last payment. Update your card to stay on
						Pro.
					</p>
				)}
				<div className="sc-plan-price">
					<b>{free ? "$0" : "$5"}</b>
					{!free && <span>a month</span>}
				</div>
				{sub && <p className="sc-plan-sub">{sub}</p>}
				<div className="sc-plan-motif">
					<ProBar />
				</div>
				<ul className="sc-plan-list">
					<li>Everything in Free</li>
					<li>Videos do not expire</li>
				</ul>
				{reason === "subscribed" && (
					<div className="sc-plan-foot">
						{pastDue ? (
							<>
								<button
									type="button"
									className="sc-btn sc-btn--dark sc-btn--lg"
									disabled={busy}
									onClick={() => go("/api/screencap/billing/portal")}
								>
									<span className="sc-rd" />
									Update your card
								</button>
								<span className="sc-plan-foot-note">Opens Stripe.</span>
							</>
						) : cancelling ? (
							<>
								<button
									type="button"
									className="sc-btn sc-btn--dark sc-btn--lg"
									disabled={busy}
									onClick={() => go("/api/screencap/billing/portal")}
								>
									<span className="sc-rd" />
									Keep Pro
								</button>
								<span className="sc-plan-foot-note">
									$5 a month. Cancel any time.
								</span>
							</>
						) : (
							<>
								<button
									type="button"
									className="sc-btn sc-btn--lg"
									disabled={busy}
									onClick={() => go("/api/screencap/billing/portal")}
								>
									<span className="sc-rd" />
									Manage billing
								</button>
								<span className="sc-plan-foot-note">Cancel any time.</span>
							</>
						)}
					</div>
				)}
				{errorLine}
			</section>
		</div>
	);
}
