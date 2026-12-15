import { Button, Popover, PopoverContent, PopoverTrigger } from "@cap/ui";
import { faCheck, faCircleInfo } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import clsx from "clsx";
import { HardDrive, Link2, Sparkles } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { memo, useEffect, useRef, useState } from "react";
import { useDashboardContext } from "@/app/(org)/dashboard/Contexts";
import { Tooltip } from "@/components/Tooltip";

export const UsageButton = memo(
	({
		subscribed,
		toggleMobileNav,
	}: {
		subscribed: boolean;
		toggleMobileNav?: () => void;
	}) => {
		const { sidebarCollapsed, shareableLinkUsage, setUpgradeModalOpen, user } =
			useDashboardContext();

		// Screencap's own plans. Upstream's "subscribed" is true for everyone here, so once the paid
		// plan has launched this box shows the account's real plan instead (sticker box, see
		// screencap-shell.css). While the plan system is off ("not_launched") the old box below stays.
		const screencapPlan = user?.screencapPlan;
		if (screencapPlan && screencapPlan.reason !== "not_launched") {
			const state = planBoxState(screencapPlan);
			if (sidebarCollapsed) {
				return (
					<Tooltip position="right" content={state.summary}>
						<Link
							className="block mx-auto w-fit rounded-xl outline-none focus-visible:outline-[3px] focus-visible:outline-[var(--sc-accent)]"
							href="/dashboard/settings/plan"
							onClick={toggleMobileNav}
							aria-label={state.summary}
						>
							<span className="sc-pbox-dot">
								{state.free ? (
									<Sparkles className="size-4" aria-hidden />
								) : (
									<i aria-hidden />
								)}
							</span>
						</Link>
					</Tooltip>
				);
			}
			return (
				<Link
					href="/dashboard/settings/plan"
					onClick={toggleMobileNav}
					className={clsx(
						"sc-pbox",
						state.row && "sc-pbox--row",
						state.bad && "sc-pbox--bad",
					)}
				>
					<span className="sc-pbox-t">
						{!state.free && <i aria-hidden />}
						{state.title}
					</span>
					{state.text && <span className="sc-pbox-p">{state.text}</span>}
					{state.action && <span className="sc-pbox-a">{state.action}</span>}
				</Link>
			);
		}

		if (subscribed) {
			if (sidebarCollapsed) {
				return (
					<Tooltip position="right" content="Pro. Unlimited shareable links.">
						<Link
							className="flex justify-center mx-auto w-full"
							href="/dashboard/settings/workspace"
						>
							<Button
								size="lg"
								className="overflow-hidden p-0 w-10 h-10 rounded-full truncate min-w-[unset] max-w-10"
								variant="blue"
							>
								<FontAwesomeIcon className="text-white size-4" icon={faCheck} />
							</Button>
						</Link>
					</Tooltip>
				);
			}

			return (
				<div className="p-3 w-full rounded-xl bg-gray-3">
					<div className="flex justify-between items-center">
						<span className="text-xs font-medium text-gray-11">
							Shareable links
						</span>
						<span className="text-xs font-semibold text-gray-12">
							Unlimited
						</span>
					</div>
					<Link className="block mt-3" href="/dashboard/settings/workspace">
						<Button size="sm" variant="blue" className="w-full">
							<FontAwesomeIcon
								className="mr-1 text-white size-4"
								icon={faCheck}
							/>
							<p className="text-white">Pro</p>
						</Button>
					</Link>
				</div>
			);
		}

		const openUpgrade = () => {
			setUpgradeModalOpen(true);
			toggleMobileNav?.();
		};

		if (sidebarCollapsed) {
			return (
				<Tooltip
					position="right"
					content={
						shareableLinkUsage
							? `Upgrade to Pro. ${shareableLinkUsage.used}/${shareableLinkUsage.limit} shareable links used this month.`
							: "Upgrade to Pro"
					}
				>
					<Button
						variant="blue"
						onClick={openUpgrade}
						aria-label="Upgrade to Pro"
						className="p-0 mx-auto w-10 h-10 rounded-full min-w-[unset] max-w-10"
					>
						<Sparkles className="text-white size-4" />
					</Button>
				</Tooltip>
			);
		}

		if (!shareableLinkUsage) {
			return (
				<Button variant="blue" onClick={openUpgrade} className="w-full">
					Upgrade to Pro
				</Button>
			);
		}

		return (
			<div className="p-3 w-full rounded-xl bg-gray-3">
				<ShareableLinksMeter
					used={shareableLinkUsage.used}
					limit={shareableLinkUsage.limit}
					onShowBenefits={openUpgrade}
				/>
				<Button
					variant="blue"
					size="sm"
					onClick={openUpgrade}
					className="mt-3 w-full"
				>
					Upgrade to Pro
				</Button>
				<button
					type="button"
					onClick={openUpgrade}
					className="mt-2 w-full text-[11px] text-center text-gray-10 transition-colors hover:text-gray-12"
				>
					What&apos;s included in Pro?
				</button>
			</div>
		);
	},
);

type PlanBoxState = {
	free: boolean;
	row: boolean;
	bad: boolean;
	title: string;
	text: string | null;
	action: string | null;
	summary: string;
};

/** What the sidebar plan box says, per plan state (mockups C-plan-* and A-2a / A-2b). */
export function planBoxState(plan: {
	plan: "pro" | "free";
	reason: string;
	retentionDays: number;
	subscription?: {
		status: string;
		cancelAtPeriodEnd: boolean;
		currentPeriodEnd: string | null;
	} | null;
}): PlanBoxState {
	if (plan.plan === "free") {
		return {
			free: true,
			row: false,
			bad: false,
			title: "Free plan",
			text: `Videos expire ${plan.retentionDays} days after recording.`,
			action: "Pro, $5 a month",
			summary: `Free plan. Videos expire ${plan.retentionDays} days after recording. Pro is $5 a month.`,
		};
	}
	const paying = plan.reason === "subscribed";
	if (paying && plan.subscription?.status === "past_due") {
		return {
			free: false,
			row: true,
			bad: true,
			title: "Pro",
			text: null,
			action: "Update your card",
			summary: "Pro. Update your card.",
		};
	}
	if (paying && plan.subscription?.cancelAtPeriodEnd) {
		const end = plan.subscription.currentPeriodEnd
			? new Date(plan.subscription.currentPeriodEnd).toLocaleDateString(
					"en-GB",
					{ day: "numeric", month: "short", timeZone: "UTC" },
				)
			: null;
		if (end) {
			return {
				free: false,
				row: true,
				bad: false,
				title: "Pro",
				text: null,
				action: `ends ${end}`,
				summary: `Pro. Ends ${end}.`,
			};
		}
	}
	if (plan.reason === "early_member") {
		return {
			free: false,
			row: true,
			bad: false,
			title: "Pro",
			text: null,
			action: "early member",
			summary: "Pro. Early member.",
		};
	}
	return {
		free: false,
		row: false,
		bad: false,
		title: "Pro",
		text: "Videos do not expire.",
		action: null,
		summary: "Pro. Videos do not expire.",
	};
}

const ShareableLinksMeter = ({
	used,
	limit,
	onShowBenefits,
}: {
	used: number;
	limit: number;
	onShowBenefits?: () => void;
}) => {
	const atLimit = used >= limit;
	const [infoOpen, setInfoOpen] = useState(false);
	const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	const openInfo = () => {
		if (closeTimer.current) clearTimeout(closeTimer.current);
		setInfoOpen(true);
	};
	// Grace delay so the pointer can cross the gap between the trigger and
	// the panel without the panel closing underneath it.
	const scheduleInfoClose = () => {
		if (closeTimer.current) clearTimeout(closeTimer.current);
		closeTimer.current = setTimeout(() => setInfoOpen(false), 150);
	};
	useEffect(
		() => () => {
			if (closeTimer.current) clearTimeout(closeTimer.current);
		},
		[],
	);

	return (
		<div>
			<div className="flex justify-between items-center">
				<div className="flex gap-1.5 items-center">
					<span className="text-xs font-medium text-gray-11">
						Shareable links
					</span>
					<Popover open={infoOpen} onOpenChange={setInfoOpen}>
						<PopoverTrigger asChild>
							<button
								type="button"
								aria-label="About video limits"
								onMouseEnter={openInfo}
								onMouseLeave={scheduleInfoClose}
								onFocus={openInfo}
								onBlur={scheduleInfoClose}
								// preventDefault stops Radix's toggle-on-click, so a tap
								// (which fires mouseenter then click) opens instead of
								// opening and immediately closing again.
								onClick={(event) => {
									event.preventDefault();
									openInfo();
								}}
								className="flex items-center text-gray-9 transition-colors hover:text-gray-11 data-[state=open]:text-gray-11"
							>
								<FontAwesomeIcon icon={faCircleInfo} className="size-3" />
							</button>
						</PopoverTrigger>
						<PopoverContent
							side="top"
							align="start"
							sideOffset={8}
							onOpenAutoFocus={(event) => event.preventDefault()}
							onMouseEnter={openInfo}
							onMouseLeave={scheduleInfoClose}
							className="z-[60] p-0 w-72 border shadow-lg bg-gray-1 border-gray-4"
						>
							<div className="px-4 py-3 border-b border-gray-4">
								<p className="text-[13px] font-medium text-gray-12">
									Video limits
								</p>
								<p className="mt-0.5 text-xs text-gray-10">
									What counts toward your free plan
								</p>
							</div>
							<div className="flex flex-col gap-3.5 px-4 py-3.5">
								<div className="flex gap-3 items-start">
									<div className="flex justify-center items-center mt-0.5 rounded-md bg-gray-3 shrink-0 size-7">
										<Link2 className="size-3.5 text-gray-11" />
									</div>
									<div>
										<p className="text-xs font-medium text-gray-12">
											Shareable links
										</p>
										<p className="mt-0.5 text-xs leading-relaxed text-gray-10">
											{limit} per month on the free plan. Resets on the 1st of
											each month.
										</p>
									</div>
								</div>
								<div className="flex gap-3 items-start">
									<div className="flex justify-center items-center mt-0.5 rounded-md bg-gray-3 shrink-0 size-7">
										<HardDrive className="size-3.5 text-gray-11" />
									</div>
									<div>
										<p className="text-xs font-medium text-gray-12">
											Unlimited Studio mode videos
										</p>
										<p className="mt-0.5 text-xs leading-relaxed text-gray-10">
											Saved to your device. Always free.
										</p>
									</div>
								</div>
							</div>
							{onShowBenefits && (
								<button
									type="button"
									onClick={() => {
										setInfoOpen(false);
										onShowBenefits();
									}}
									className="flex justify-between items-center px-4 py-2.5 w-full text-xs font-medium border-t transition-colors border-gray-4 text-gray-11 hover:text-gray-12 hover:bg-gray-2"
								>
									What are the benefits of Pro?
									<span aria-hidden className="text-gray-9">
										&rarr;
									</span>
								</button>
							)}
						</PopoverContent>
					</Popover>
				</div>
				<span
					className={clsx(
						"text-xs font-semibold tabular-nums",
						atLimit ? "text-red-500" : "text-gray-12",
					)}
				>
					{used}/{limit}
				</span>
			</div>
			<div className="overflow-hidden mt-2.5 w-full h-1.5 rounded-full bg-gray-5">
				<motion.div
					initial={{ width: 0 }}
					animate={{
						width: `${Math.min(100, Math.round((used / limit) * 100))}%`,
					}}
					transition={{
						type: "spring",
						stiffness: 110,
						damping: 20,
						delay: 0.15,
					}}
					className={clsx(
						"h-full rounded-full",
						atLimit ? "bg-red-500" : "bg-blue-500",
					)}
				/>
			</div>
			{atLimit && (
				<p className="mt-2 text-[11px] leading-snug text-gray-10">
					Links over the limit stay locked unless you upgrade. You get {limit}{" "}
					new links on the 1st.
				</p>
			)}
		</div>
	);
};
