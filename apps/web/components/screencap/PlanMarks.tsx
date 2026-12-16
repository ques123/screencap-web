/** The two motifs shared by the plan page and the expired pages (see screencap-sticker.css). */

export function PlanStrip({
	days = 14,
	big = false,
}: {
	days?: number;
	big?: boolean;
}) {
	const count = Math.min(Math.max(Math.round(days) || 14, 2), 31);
	return (
		<div className={big ? "sc-strip sc-strip--big" : "sc-strip"} aria-hidden>
			{Array.from({ length: count }, (_, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: static decoration
				<i key={i} />
			))}
		</div>
	);
}

/**
 * The Pro row: the same blocks as the Free strip, all kept, with a tick on the last one where the
 * Free strip has its red "expired" block. Pass the same `days` and `big` as the strip beside it so
 * the two rows line up block for block.
 */
export function ProBar({
	days = 14,
	big = false,
}: {
	days?: number;
	big?: boolean;
}) {
	const count = Math.min(Math.max(Math.round(days) || 14, 2), 31);
	return (
		<div
			className={
				big ? "sc-strip sc-strip--pro sc-strip--big" : "sc-strip sc-strip--pro"
			}
			aria-hidden
		>
			{Array.from({ length: count }, (_, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: static decoration
				<i key={i}>
					{i === count - 1 && (
						// biome-ignore lint/a11y/noSvgWithoutTitle: decorative
						<svg viewBox="0 0 20 20">
							<path
								d="M5 10.5 L8.6 14 L15 6.5"
								fill="none"
								stroke="#fff"
								strokeWidth="2.6"
								strokeLinecap="round"
								strokeLinejoin="round"
							/>
						</svg>
					)}
				</i>
			))}
		</div>
	);
}
