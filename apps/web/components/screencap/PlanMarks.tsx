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

export function ProBar() {
	return (
		<div className="sc-probar" aria-hidden>
			{/* biome-ignore lint/a11y/noSvgWithoutTitle: decorative */}
			<svg viewBox="0 0 300 24" preserveAspectRatio="none">
				<rect
					x="1.5"
					y="3.5"
					width="262"
					height="17"
					rx="8.5"
					fill="#1E66B8"
					stroke="#0B2440"
					strokeWidth="2.5"
				/>
				<path d="M262 1.5 L297 12 L262 22.5 Z" fill="#0B2440" />
			</svg>
		</div>
	);
}
