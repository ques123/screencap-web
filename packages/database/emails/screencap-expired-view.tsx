import { Body, Head, Html, Preview } from "@react-email/components";
import {
	BODY_FONT,
	brandFontCss,
	type DateInput,
	DayStrip,
	EmailFooter,
	EmailHeading,
	EmailParagraph,
	EmailShell,
	isValidDate,
	KIT,
	longDate,
	shortDate,
	UpgradeButton,
} from "./components/screencap-email-kit";

const SUBJECT_NAME_MAX = 60;

function cleanName(name: string) {
	// Names are plain text. Drop control characters and line breaks so they can't bend the subject.
	// biome-ignore lint/suspicious/noControlCharactersInRegex: intentional
	return name.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
}

export function screencapExpiredViewSubject(videoName: string) {
	const name = cleanName(videoName) || "Untitled video";
	const short =
		name.length > SUBJECT_NAME_MAX
			? `${name.slice(0, SUBJECT_NAME_MAX - 3).trimEnd()}...`
			: name;
	return `Someone tried to watch ${short}`;
}

export function ScreencapExpiredView({
	videoName = "",
	recordedAt,
	expiredAt,
	retentionDays = 14,
	webUrl = "https://screencap.co",
	email = "",
	manageNotificationsUrl,
}: {
	/** Kept so callers can keep passing it; the email mentions no address. */
	email?: string;
	videoName: string;
	/** When the video was recorded. Optional: the dates are left out without it. */
	recordedAt?: DateInput | null;
	/** When the video expired. */
	expiredAt?: DateInput | null;
	retentionDays: number;
	webUrl: string;
	manageNotificationsUrl?: string;
}) {
	void email;
	const subject = screencapExpiredViewSubject(videoName);
	const name = cleanName(videoName) || "Untitled video";
	const rec = isValidDate(recordedAt) ? recordedAt : null;
	const exp = isValidDate(expiredAt) ? expiredAt : null;

	let intro =
		"They opened its link and saw a page saying the video has expired.";
	if (rec && exp) {
		intro += ` It was recorded on ${longDate(rec)} and expired on ${longDate(exp)}.`;
	} else if (exp) {
		intro += ` It expired on ${longDate(exp)}.`;
	} else if (rec) {
		intro += ` It was recorded on ${longDate(rec)}.`;
	}

	return (
		<Html>
			<Head>
				<style>{brandFontCss(webUrl)}</style>
			</Head>
			<Preview>{subject}</Preview>
			<Body style={{ margin: 0, padding: 0, backgroundColor: KIT.bg }}>
				<EmailShell webUrl={webUrl}>
					<EmailHeading>{`Someone tried to watch ${name}`}</EmailHeading>
					<EmailParagraph>{intro}</EmailParagraph>
					<DayStrip
						count={retentionDays}
						warnDay={false}
						leftCaption={rec ? `Recorded ${shortDate(rec)}` : null}
						rightCaption={exp ? `Expired ${shortDate(exp)}` : null}
					/>
					<EmailParagraph margin="18px 0 22px">
						{`On the free plan, videos are available for ${retentionDays} days. On Pro, videos do not expire.`}
					</EmailParagraph>
					<UpgradeButton
						href={`${webUrl}/dashboard/settings/plan?from=expired-email`}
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
					<EmailFooter
						text="You get this email because you own this video."
						linkText={
							manageNotificationsUrl ? "Disable this notification" : undefined
						}
						linkHref={manageNotificationsUrl}
					/>
				</EmailShell>
			</Body>
		</Html>
	);
}

export default ScreencapExpiredView;
