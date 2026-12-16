import clsx from "clsx";
import type { ExpiryMark } from "@/lib/screencap-library-expiry";

/**
 * Free-plan expiry line under a video card's date. More than a day left: plain small muted text.
 * Expires today or tomorrow: the yellow tag (styles in screencap-shell.css).
 */
export const CapCardExpiry = ({ expiry }: { expiry: ExpiryMark }) => {
	if (expiry.kind === "later") {
		return (
			<p className="text-xs truncate text-gray-10" suppressHydrationWarning>
				{expiry.label}
			</p>
		);
	}
	return (
		<div className="sc-cap-exp" suppressHydrationWarning>
			<span
				className={clsx("sc-pill", expiry.kind === "today" && "sc-pill--tilt")}
			>
				<i aria-hidden />
				{expiry.label}
			</span>
		</div>
	);
};
