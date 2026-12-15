import { CAP_LOGO_URL } from "@cap/utils";
import { Img } from "@react-email/components";
import type { ReactNode } from "react";

// Shared pieces for the two Screencap expiry emails. Email clients are hostile, so everything is
// tables and inline styles. Nothing here depends on a style sheet, a web font or a shadow: the
// brand font falls back to Arial Black, and the thick-edged button degrades to a solid dark one.

export const KIT = {
	navy: "#0B2440",
	navyDeep: "#05121F",
	body: "#1B3A5C",
	muted: "#4F6B88",
	accent: "#1E66B8",
	sky: "#BFDDF5",
	bg: "#EAF3FC",
	line: "#D3E3F3",
	lineSoft: "#E3EEF9",
	strip: "#CFE3F6",
	rec: "#FF4A2E",
	sun: "#FFD84D",
};

export const DISPLAY_FONT =
	"'Bricolage Grotesque','Arial Black',Arial,Helvetica,sans-serif";
export const BODY_FONT = "Arial,Helvetica,sans-serif";

const MONTHS = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
];

export type DateInput = Date | string | number;

function toDate(d: DateInput): Date {
	return d instanceof Date ? d : new Date(d);
}

export function isValidDate(d: DateInput | null | undefined): d is DateInput {
	return d != null && !Number.isNaN(toDate(d).getTime());
}

/** UTC calendar day, as a sortable number. */
export function dayKey(d: DateInput): number {
	const x = toDate(d);
	return Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate());
}

/** "2 December" (UTC, English, no locale surprises). */
export function longDate(d: DateInput): string {
	const x = toDate(d);
	return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`;
}

/** "2 Dec" */
export function shortDate(d: DateInput): string {
	const x = toDate(d);
	return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]?.slice(0, 3)}`;
}

export function addDays(d: DateInput, days: number): Date {
	return new Date(toDate(d).getTime() + days * 86_400_000);
}

/**
 * One day: "2 December". Several days: "2 to 4 December" (same month) or "30 November to 2 December".
 * Short form drops the month names to three letters. The range is earliest to latest, so it stays true.
 */
export function dateRange(
	dates: DateInput[],
	format: "long" | "short",
): string | null {
	const days = dates.filter(isValidDate).sort((a, b) => dayKey(a) - dayKey(b));
	if (days.length === 0) return null;
	const first = days[0] as DateInput;
	const last = days[days.length - 1] as DateInput;
	const f = format === "long" ? longDate : shortDate;
	if (dayKey(first) === dayKey(last)) return f(first);
	const a = toDate(first);
	const b = toDate(last);
	if (a.getUTCMonth() === b.getUTCMonth()) {
		return `${a.getUTCDate()} to ${f(b)}`;
	}
	return `${f(a)} to ${f(b)}`;
}

export function EmailShell({
	webUrl,
	children,
}: {
	webUrl: string;
	children: ReactNode;
}) {
	return (
		<table
			role="presentation"
			width="100%"
			cellPadding={0}
			cellSpacing={0}
			border={0}
			bgcolor={KIT.bg}
			style={{ backgroundColor: KIT.bg }}
		>
			<tbody>
				<tr>
					<td align="center" style={{ padding: "24px 10px 30px" }}>
						<table
							role="presentation"
							width={600}
							cellPadding={0}
							cellSpacing={0}
							border={0}
							bgcolor="#ffffff"
							style={{
								width: "600px",
								maxWidth: "100%",
								backgroundColor: "#ffffff",
								border: `3px solid ${KIT.navy}`,
								borderBottom: `8px solid ${KIT.navy}`,
								borderRadius: "24px",
								borderCollapse: "separate",
							}}
						>
							<tbody>
								<tr>
									<td
										style={{
											backgroundColor: KIT.sky,
											borderRadius: "20px 20px 0 0",
											fontSize: 0,
											lineHeight: 0,
											overflow: "hidden",
										}}
									>
										{/* Decoration only: the email reads the same without it. */}
										<Img
											src={`${webUrl}/screencap/email-peaks.jpg`}
											alt=""
											width={594}
											height={104}
											style={{
												display: "block",
												width: "100%",
												height: "auto",
												maxHeight: "104px",
												border: 0,
												borderRadius: "20px 20px 0 0",
											}}
										/>
									</td>
								</tr>
								<tr>
									<td
										style={{
											padding: "22px 32px 30px",
											fontFamily: BODY_FONT,
											color: KIT.body,
											fontSize: "16px",
											lineHeight: "24px",
										}}
									>
										<table
											role="presentation"
											cellPadding={0}
											cellSpacing={0}
											border={0}
											style={{ marginBottom: "18px" }}
										>
											<tbody>
												<tr>
													<td style={{ paddingRight: "10px" }}>
														<Img
															src={CAP_LOGO_URL}
															width={36}
															height={36}
															alt="Screencap"
															style={{ display: "block", border: 0 }}
														/>
													</td>
													<td
														style={{
															fontFamily: DISPLAY_FONT,
															fontWeight: 800,
															fontSize: "22px",
															letterSpacing: "-0.5px",
															color: KIT.navy,
														}}
													>
														screencap
													</td>
												</tr>
											</tbody>
										</table>
										{children}
									</td>
								</tr>
							</tbody>
						</table>
					</td>
				</tr>
			</tbody>
		</table>
	);
}

export function EmailHeading({ children }: { children: ReactNode }) {
	return (
		<div
			style={{
				fontFamily: DISPLAY_FONT,
				fontWeight: 800,
				fontSize: "32px",
				lineHeight: "34px",
				letterSpacing: "-1px",
				color: KIT.navy,
				margin: "0 0 12px",
			}}
		>
			{children}
		</div>
	);
}

export function EmailParagraph({
	children,
	margin = "0 0 22px",
}: {
	children: ReactNode;
	margin?: string;
}) {
	return <div style={{ margin }}>{children}</div>;
}

/** Row of `count` blocks: soft blue, optionally the second to last yellow, the last red. */
export function DayStrip({
	count,
	warnDay,
	leftCaption,
	rightCaption,
}: {
	count: number;
	warnDay: boolean;
	leftCaption?: string | null;
	rightCaption?: string | null;
}) {
	const cells: ReactNode[] = [];
	for (let i = 0; i < count; i++) {
		const last = i === count - 1;
		const warn = warnDay && i === count - 2;
		if (i > 0) {
			cells.push(
				<td
					key={`g${i}`}
					width={4}
					style={{ fontSize: "1px", lineHeight: "1px" }}
				>
					&nbsp;
				</td>,
			);
		}
		cells.push(
			<td
				key={`c${i}`}
				height={16}
				style={{
					backgroundColor: last ? KIT.rec : warn ? KIT.sun : KIT.strip,
					border: `2px solid ${KIT.navy}`,
					borderRadius: "6px",
					fontSize: "1px",
					lineHeight: "1px",
				}}
			>
				&nbsp;
			</td>,
		);
	}
	return (
		<>
			<table
				role="presentation"
				width="100%"
				cellPadding={0}
				cellSpacing={0}
				border={0}
				style={{ borderCollapse: "separate" }}
			>
				<tbody>
					<tr>{cells}</tr>
				</tbody>
			</table>
			{(leftCaption || rightCaption) && (
				<table
					role="presentation"
					width="100%"
					cellPadding={0}
					cellSpacing={0}
					border={0}
				>
					<tbody>
						<tr>
							<td
								style={{
									fontFamily: BODY_FONT,
									fontSize: "13px",
									color: KIT.muted,
									paddingTop: "7px",
								}}
							>
								{leftCaption}
							</td>
							<td
								align="right"
								style={{
									fontFamily: BODY_FONT,
									fontSize: "13px",
									color: KIT.muted,
									paddingTop: "7px",
								}}
							>
								{rightCaption}
							</td>
						</tr>
					</tbody>
				</table>
			)}
		</>
	);
}

/** Dark sticker button. Border and bottom edge are plain borders, so without them it is still a dark button. */
export function UpgradeButton({ href }: { href: string }) {
	return (
		<table role="presentation" cellPadding={0} cellSpacing={0} border={0}>
			<tbody>
				<tr>
					<td>
						<a
							href={href}
							style={{
								display: "inline-block",
								backgroundColor: KIT.navy,
								color: "#ffffff",
								textDecoration: "none",
								fontFamily: DISPLAY_FONT,
								fontWeight: 800,
								fontSize: "18px",
								lineHeight: "20px",
								padding: "14px 24px",
								border: `3px solid ${KIT.navy}`,
								borderBottom: `7px solid ${KIT.navyDeep}`,
								borderRadius: "16px",
							}}
						>
							<span style={{ color: KIT.rec }}>&#9679;</span>
							&nbsp; Upgrade to Pro, $5 a month
						</a>
					</td>
				</tr>
			</tbody>
		</table>
	);
}

export function EmailFooter({
	text,
	linkText,
	linkHref,
}: {
	text: string;
	linkText?: string;
	linkHref?: string;
}) {
	return (
		<table
			role="presentation"
			width="100%"
			cellPadding={0}
			cellSpacing={0}
			border={0}
			style={{ marginTop: "26px", borderTop: `2px solid ${KIT.line}` }}
		>
			<tbody>
				<tr>
					<td
						style={{
							paddingTop: "14px",
							fontFamily: BODY_FONT,
							fontSize: "13px",
							lineHeight: "19px",
							color: KIT.muted,
						}}
					>
						{text}
						{linkHref && linkText && (
							<>
								{" "}
								<a href={linkHref} style={{ color: KIT.navy }}>
									{linkText}
								</a>
							</>
						)}
					</td>
				</tr>
			</tbody>
		</table>
	);
}
