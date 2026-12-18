import { Body, Head, Html, Img, Preview } from "@react-email/components";
import type { ReactNode } from "react";

// Shared pieces for every Screencap email. Email clients are hostile, so everything is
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

/** Loads the brand heading font in mail clients that allow web fonts (Apple Mail, iOS Mail); others use the fallbacks. */
export const brandFontCss = (webUrl: string) =>
	`@font-face{font-family:'Bricolage Grotesque';font-style:normal;font-weight:200 800;font-display:swap;src:url('${webUrl}/fonts/BricolageGrotesque-Variable.woff2') format('woff2');}`;

/**
 * Phone layout and Gmail dark mode. Kept apart from the font CSS: some clients drop a whole style
 * block over one rule they dislike. Gmail keeps class selectors and media queries.
 * Gmail's app inverts colours in dark mode (it ignores prefers-color-scheme): background images are
 * not inverted, and the two blend layers turn inverted text back to white. Gmail renders <body> as a
 * div after a <u>, which is what "u + .body" targets, so no other client sees these rules.
 */
export const RESPONSIVE_CSS = [
	"@media only screen and (max-width:620px){",
	".sc-outer{padding:12px 6px 20px !important}",
	".sc-card{width:100% !important}",
	".sc-pad{padding:18px 20px 24px !important}",
	".sc-h1{font-size:26px !important;line-height:29px !important;letter-spacing:-0.5px !important}",
	".sc-btnwrap{width:100% !important}",
	".sc-btn{display:block !important;text-align:center !important;font-size:17px !important;padding:14px 12px !important}",
	".sc-code{font-size:34px !important;letter-spacing:6px !important}",
	"}",
	"u + .body .sc-blend-screen{background:#000;mix-blend-mode:screen}",
	"u + .body .sc-blend-diff{background:#000;mix-blend-mode:difference}",
].join("");

export const DEFAULT_WEB_URL = "https://screencap.co";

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
					<td
						align="center"
						className="sc-outer"
						style={{ padding: "24px 10px 30px" }}
					>
						<table
							role="presentation"
							width={600}
							className="sc-card"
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
										{/* The header picture carries the logo; with pictures off the alt text reads "Screencap". */}
										<Img
											src={`${webUrl}/screencap/email-header.jpg`}
											alt="Screencap"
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
										className="sc-pad"
										style={{
											padding: "22px 32px 30px",
											fontFamily: BODY_FONT,
											color: KIT.body,
											fontSize: "16px",
											lineHeight: "24px",
										}}
									>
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
			className="sc-h1"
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
	// Fixed widths, so a narrow screen squeezes the blocks evenly instead of collapsing them to slivers.
	const cellWidth = `${((100 - (count - 1)) / count).toFixed(2)}%`;
	for (let i = 0; i < count; i++) {
		const last = i === count - 1;
		const warn = warnDay && i === count - 2;
		if (i > 0) {
			cells.push(
				<td
					key={`g${i}`}
					width="1%"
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
				width={cellWidth}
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
				style={{ borderCollapse: "separate", tableLayout: "fixed" }}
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
								width="50%"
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
								width="50%"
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

/**
 * Dark sticker button. Border and bottom edge are plain borders, so without them it is still a dark
 * button. On a phone it fills the width. The background image and blend layers keep it navy with
 * white text in Gmail's dark mode, which otherwise turns it pale.
 */
export function BrandButton({
	href,
	children,
	dot = true,
}: {
	href: string;
	children: ReactNode;
	dot?: boolean;
}) {
	return (
		<table
			role="presentation"
			cellPadding={0}
			cellSpacing={0}
			border={0}
			className="sc-btnwrap"
		>
			<tbody>
				<tr>
					<td>
						<a
							href={href}
							className="sc-btn"
							style={{
								display: "inline-block",
								backgroundColor: KIT.navy,
								backgroundImage: `linear-gradient(${KIT.navy},${KIT.navy})`,
								color: "#ffffff",
								textDecoration: "none",
								fontFamily: DISPLAY_FONT,
								fontWeight: 800,
								fontSize: "18px",
								lineHeight: "22px",
								padding: "14px 24px",
								border: `3px solid ${KIT.navy}`,
								borderBottom: `7px solid ${KIT.navyDeep}`,
								borderRadius: "16px",
							}}
						>
							<span className="sc-blend-screen">
								<span className="sc-blend-diff">
									{dot && (
										<>
											<span style={{ color: KIT.rec }}>&#9679;</span>&nbsp;{" "}
										</>
									)}
									{children}
								</span>
							</span>
						</a>
					</td>
				</tr>
			</tbody>
		</table>
	);
}

export function UpgradeButton({ href }: { href: string }) {
	return <BrandButton href={href}>Upgrade to Pro, $5 a month</BrandButton>;
}

/** The whole document: head styles, inbox preview line, page and card. */
export function EmailDocument({
	webUrl = DEFAULT_WEB_URL,
	preview,
	children,
}: {
	webUrl?: string;
	preview: string;
	children: ReactNode;
}) {
	return (
		<Html>
			<Head>
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<meta name="color-scheme" content="light only" />
				<meta name="supported-color-schemes" content="light only" />
				<style>{RESPONSIVE_CSS}</style>
				<style>{brandFontCss(webUrl)}</style>
			</Head>
			<Preview>{preview}</Preview>
			<Body
				className="body"
				style={{ margin: 0, padding: 0, backgroundColor: KIT.bg }}
			>
				<EmailShell webUrl={webUrl}>{children}</EmailShell>
			</Body>
		</Html>
	);
}

/** "Button not working?" line with the bare address, for clients that block buttons. */
export function LinkFallback({ url }: { url: string }) {
	return (
		<div
			style={{
				marginTop: "16px",
				fontFamily: BODY_FONT,
				fontSize: "13px",
				lineHeight: "19px",
				color: KIT.muted,
				wordBreak: "break-all",
			}}
		>
			Button not working? Open{" "}
			<a href={url} style={{ color: KIT.accent }}>
				{url.replace(/^https?:\/\//, "")}
			</a>
		</div>
	);
}

/** Soft card for quoted text: a comment, a support message. Keeps line breaks. */
export function QuoteCard({ children }: { children: ReactNode }) {
	return (
		<table
			role="presentation"
			width="100%"
			cellPadding={0}
			cellSpacing={0}
			border={0}
			style={{ margin: "0 0 22px", borderCollapse: "separate" }}
		>
			<tbody>
				<tr>
					<td
						style={{
							backgroundColor: "#F3F8FD",
							border: `2px solid ${KIT.line}`,
							borderRadius: "14px",
							padding: "14px 18px",
							fontFamily: BODY_FONT,
							fontSize: "16px",
							lineHeight: "24px",
							color: KIT.navy,
							whiteSpace: "pre-wrap",
							wordBreak: "break-word",
						}}
					>
						{children}
					</td>
				</tr>
			</tbody>
		</table>
	);
}

/** Big sign-in code on a sky sticker. */
export function CodeCard({ code }: { code: string }) {
	return (
		<table
			role="presentation"
			cellPadding={0}
			cellSpacing={0}
			border={0}
			style={{ margin: "4px 0 22px", borderCollapse: "separate" }}
		>
			<tbody>
				<tr>
					<td
						className="sc-code"
						style={{
							backgroundColor: KIT.sky,
							backgroundImage: `linear-gradient(${KIT.sky},${KIT.sky})`,
							border: `3px solid ${KIT.navy}`,
							borderBottom: `7px solid ${KIT.navy}`,
							borderRadius: "16px",
							padding: "12px 26px",
							fontFamily: DISPLAY_FONT,
							fontWeight: 800,
							fontSize: "40px",
							lineHeight: "46px",
							letterSpacing: "8px",
							color: KIT.navy,
						}}
					>
						{code}
					</td>
				</tr>
			</tbody>
		</table>
	);
}

/** Label / value lines for the emails that go to us (feedback, support). */
export function DetailRows({ rows }: { rows: [string, ReactNode][] }) {
	return (
		<table
			role="presentation"
			width="100%"
			cellPadding={0}
			cellSpacing={0}
			border={0}
			style={{ margin: "0 0 18px" }}
		>
			<tbody>
				{rows.map(([label, value]) => (
					<tr key={label}>
						<td
							width={110}
							valign="top"
							style={{
								padding: "4px 12px 4px 0",
								fontFamily: BODY_FONT,
								fontSize: "14px",
								color: KIT.muted,
							}}
						>
							{label}
						</td>
						<td
							valign="top"
							style={{
								padding: "4px 0",
								fontFamily: BODY_FONT,
								fontSize: "15px",
								color: KIT.navy,
								fontWeight: "bold",
								wordBreak: "break-word",
							}}
						>
							{value}
						</td>
					</tr>
				))}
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
