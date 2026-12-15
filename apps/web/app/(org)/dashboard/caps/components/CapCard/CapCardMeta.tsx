import { faComment, faEye, faSmile } from "@fortawesome/free-solid-svg-icons";
import {
	FontAwesomeIcon,
	type FontAwesomeIconProps,
} from "@fortawesome/react-fontawesome";
import Link from "next/link";
import type { ReactNode } from "react";
import { Tooltip } from "@/components/Tooltip";

/**
 * The compact row at the foot of a library card: share state, view / comment / reaction counts and
 * the analytics link. Same controls as CapCardAnalytics (used on the share page), card sized.
 */
export const CapCardMeta = ({
	capId,
	displayCount,
	totalComments,
	totalReactions,
	isLoadingAnalytics,
	leading,
}: {
	capId: string;
	displayCount: number;
	totalComments: number;
	totalReactions: number;
	isLoadingAnalytics: boolean;
	leading?: ReactNode;
}) => {
	const href = `/dashboard/analytics?capId=${capId}`;
	const counts: {
		icon: FontAwesomeIconProps["icon"];
		value: number;
		label: string;
	}[] = [
		{ icon: faEye, value: displayCount, label: "views" },
		{ icon: faComment, value: totalComments, label: "comments" },
		{ icon: faSmile, value: totalReactions, label: "reactions" },
	];
	return (
		<div className="sc-cap-meta">
			{leading}
			{counts.map(({ icon, value, label }) => (
				<Tooltip
					key={label}
					content="View analytics"
					className="bg-gray-12 text-gray-1 border-gray-11 shadow-lg"
					delayDuration={100}
				>
					<Link
						href={href}
						aria-label={isLoadingAnalytics ? label : `${value} ${label}`}
						className="inline-flex gap-1.5 items-center cursor-pointer text-[var(--scs-ink)]"
					>
						<FontAwesomeIcon
							className="size-3 text-[var(--scs-muted)]"
							icon={icon}
						/>
						{isLoadingAnalytics ? (
							<span className="h-1.5 w-3 rounded-full animate-pulse bg-gray-5" />
						) : (
							<span>{value}</span>
						)}
					</Link>
				</Tooltip>
			))}
			<Link
				href={href}
				target="_blank"
				rel="noopener noreferrer"
				className="ml-auto text-xs font-medium text-[var(--sc-accent)] hover:underline"
			>
				View analytics
			</Link>
		</div>
	);
};
