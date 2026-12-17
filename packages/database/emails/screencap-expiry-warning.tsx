import { Body, Head, Html, Preview } from "@react-email/components";
import {
	addDays,
	BODY_FONT,
	brandFontCss,
	type DateInput,
	DayStrip,
	DISPLAY_FONT,
	dateRange,
	dayKey,
	EmailFooter,
	EmailHeading,
	EmailParagraph,
	EmailShell,
	isValidDate,
	KIT,
	UpgradeButton,
} from "./components/screencap-email-kit";

export const EXPIRY_WARNING_MAX_LISTED = 10;

const SUBJECT_NAME_MAX = 60;

function cleanName(name: string) {
	// Names are plain text. Drop control characters and line breaks so they can't bend the subject.
	// biome-ignore lint/suspicious/noControlCharactersInRegex: intentional
	return name.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
}

/** One video: its name in the subject. Several: the count. */
export function screencapExpiryWarningSubject(count: number, firstName = "") {
	if (count === 1) {
		const name = cleanName(firstName) || "Untitled video";
		const short =
			name.length > SUBJECT_NAME_MAX
				? `${name.slice(0, SUBJECT_NAME_MAX - 3).trimEnd()}...`
				: name;
		return `Your video "${short}" expires tomorrow`;
	}
	return `${count} of your videos expire tomorrow`;
}

export type ExpiryWarningVideo = {
	id: string;
	name: string;
	/** When the video was recorded. The expiry date is this plus retentionDays. */
	createdAt?: DateInput | null;
	/** End-to-end encrypted recordings cannot be downloaded from the website. */
	encrypted?: boolean;
};

export function ScreencapExpiryWarning({
	videos = [],
	retentionDays = 14,
	webUrl = "https://screencap.co",
	sentAt,
}: {
	/** Kept so callers can keep passing it; the warning mentions no address. */
	email?: string;
	videos: ExpiryWarningVideo[];
	retentionDays: number;
	webUrl: string;
	/**
	 * When the warning goes out. The daily job expires a warned video at its next run, so nothing
	 * expires before the day after this. Without it, every date is recorded + retentionDays.
	 */
	sentAt?: DateInput | null;
}) {
	const count = videos.length;
	const single = count === 1;
	const subject = screencapExpiryWarningSubject(count, videos[0]?.name ?? "");
	const listed = videos.slice(0, EXPIRY_WARNING_MAX_LISTED);
	const more = count - listed.length;

	const recorded = videos
		.map((v) => v.createdAt)
		.filter((d): d is DateInput => d != null);
	// A video already past its retention days (its owner's Pro ended, or the account moved to Free)
	// expires tomorrow, not on recorded + retentionDays, which has already gone.
	const earliest = isValidDate(sentAt) ? addDays(sentAt, 1) : null;
	const isOverdue = (d: DateInput) =>
		earliest !== null && dayKey(addDays(d, retentionDays)) < dayKey(earliest);
	const expires = recorded.map((d) =>
		isOverdue(d) && earliest ? earliest : addDays(d, retentionDays),
	);
	const overdue = recorded.filter(isOverdue).length;
	const recordedLong = dateRange(recorded, "long");
	const expiresLong = dateRange(expires, "long");
	const recordedShort = dateRange(recorded, "short");
	const expiresShort = dateRange(expires, "short");
	// Judged on the expiry dates: older videos recorded on different days can all expire tomorrow.
	const sameDay = expiresLong !== null && !expiresLong.includes(" to ");

	const rule = `On the free plan, videos expire ${retentionDays} days after you record them`;
	let intro: string;
	if (single) {
		const recordedPart = recordedLong
			? `You recorded it on ${recordedLong}. `
			: "";
		const stopPart = expiresLong
			? `it expires on ${expiresLong}`
			: "it expires tomorrow";
		intro =
			overdue > 0
				? `${recordedPart}${rule}. Your account is on the free plan now and this video is older than that, so ${stopPart}.`
				: `${recordedPart}${rule}, so ${stopPart}.`;
	} else if (expiresLong) {
		const when = sameDay ? `on ${expiresLong}` : `from ${expiresLong}`;
		if (overdue === count)
			intro = `${rule}. Your account is on the free plan now and these videos are older than that, so they expire ${when}.`;
		else if (overdue > 0)
			intro = `${rule}. Your account is on the free plan now and some of these videos are older than that. These expire ${when}.`;
		else intro = `${rule}. These expire ${when}.`;
	} else {
		intro = `${rule}. These expire tomorrow.`;
	}

	// What expiry means for the owner. The email never says the video is deleted, and never says that
	// upgrading brings an expired video back (Chris, 2026-12-16).
	const effect = single
		? "After that, its share link stops working and it leaves your library. You will not be able to watch, edit or download it."
		: "After that, their share links stop working and they leave your library. You will not be able to watch, edit or download them.";
	// Downloading is only offered for videos that can be downloaded: encrypted ones cannot.
	const encryptedCount = videos.filter((v) => v.encrypted === true).length;
	const before = expiresLong
		? sameDay
			? `before ${expiresLong}`
			: "before they expire"
		: "before then";
	let download: string | null;
	if (encryptedCount === count) download = null;
	else if (single)
		download = `Or keep a copy yourself: download it from your library ${before}.`;
	else if (encryptedCount === 0)
		download = `Or keep copies yourself: download them from your library ${before}.`;
	else
		download = `Or keep copies yourself: download them from your library ${before}. End-to-end encrypted recordings cannot be downloaded.`;

	const name = cleanName(videos[0]?.name ?? "") || "Untitled video";
	const heading = single ? `${name} expires tomorrow` : subject;

	return (
		<Html>
			<Head>
				<style>{brandFontCss(webUrl)}</style>
			</Head>
			<Preview>{subject}</Preview>
			<Body style={{ margin: 0, padding: 0, backgroundColor: KIT.bg }}>
				<EmailShell webUrl={webUrl}>
					<EmailHeading>{heading}</EmailHeading>
					<EmailParagraph margin="0 0 10px">{intro}</EmailParagraph>
					<EmailParagraph>{effect}</EmailParagraph>
					<DayStrip
						count={retentionDays}
						warnDay
						leftCaption={recordedShort ? `Recorded ${recordedShort}` : null}
						rightCaption={
							expiresShort
								? overdue > 0
									? `Expires ${expiresShort}`
									: `Day ${retentionDays}: expires ${expiresShort}`
								: `Day ${retentionDays}: expires tomorrow`
						}
					/>
					{single ? (
						<div
							style={{ height: "24px", lineHeight: "24px", fontSize: "1px" }}
						>
							&nbsp;
						</div>
					) : (
						<table
							role="presentation"
							width="100%"
							cellPadding={0}
							cellSpacing={0}
							border={0}
							style={{
								margin: "18px 0 24px",
								borderBottom: `2px solid ${KIT.lineSoft}`,
							}}
						>
							<tbody>
								{listed.map((v) => (
									<tr key={v.id}>
										<td
											style={{
												padding: "11px 0",
												borderTop: `2px solid ${KIT.lineSoft}`,
												fontFamily: DISPLAY_FONT,
												fontWeight: 800,
												fontSize: "17px",
												color: KIT.navy,
											}}
										>
											<a
												href={`${webUrl}/s/${v.id}`}
												style={{
													color: KIT.navy,
													textDecoration: "underline",
												}}
											>
												{cleanName(v.name) || "Untitled video"}
											</a>
										</td>
										<td
											align="right"
											style={{
												padding: "11px 0 11px 8px",
												borderTop: `2px solid ${KIT.lineSoft}`,
											}}
										>
											<span
												style={{
													display: "inline-block",
													backgroundColor: KIT.sun,
													border: `2px solid ${KIT.navy}`,
													borderRadius: "9px",
													padding: "1px 9px",
													fontFamily: BODY_FONT,
													fontSize: "13px",
													lineHeight: "20px",
													fontWeight: "bold",
													color: KIT.navy,
													whiteSpace: "nowrap",
												}}
											>
												Expires tomorrow
											</span>
										</td>
									</tr>
								))}
								{more > 0 && (
									<tr>
										<td
											colSpan={2}
											style={{
												padding: "11px 0",
												borderTop: `2px solid ${KIT.lineSoft}`,
												fontFamily: BODY_FONT,
												fontSize: "15px",
												color: KIT.body,
											}}
										>
											{`and ${more} more`}
										</td>
									</tr>
								)}
							</tbody>
						</table>
					)}
					<UpgradeButton
						href={`${webUrl}/dashboard/settings/plan?from=warning-email`}
					/>
					<div
						style={{
							marginTop: "14px",
							fontFamily: BODY_FONT,
							fontSize: "14px",
							color: KIT.muted,
						}}
					>
						Cancel any time.
					</div>
					<div
						style={{
							marginTop: "10px",
							fontFamily: DISPLAY_FONT,
							fontWeight: 800,
							fontSize: "18px",
							lineHeight: "24px",
							color: KIT.accent,
						}}
					>
						On Pro, videos do not expire.
					</div>
					{download && (
						<EmailParagraph margin="12px 0 0">{download}</EmailParagraph>
					)}
					{/* No "disable" link: there is no setting for this notice. */}
					<EmailFooter
						text={`You get this email because you own ${single ? "this video" : "these videos"}.`}
					/>
				</EmailShell>
			</Body>
		</Html>
	);
}

export default ScreencapExpiryWarning;
