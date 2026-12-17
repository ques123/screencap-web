import { Body, Head, Html, Preview } from "@react-email/components";
import {
	BODY_FONT,
	brandFontCss,
	EmailFooter,
	EmailHeading,
	EmailParagraph,
	EmailShell,
	KIT,
} from "./components/screencap-email-kit";

export function screencapAccountDeletedSubject() {
	return "Your Screencap account has been deleted";
}

export function ScreencapAccountDeleted({
	email = "",
	recordings = 0,
	webUrl = "https://screencap.co",
}: {
	email: string;
	recordings: number;
	webUrl: string;
}) {
	const subject = screencapAccountDeletedSubject();
	const videos =
		recordings === 0
			? null
			: recordings === 1
				? "Your recording went offline straight away, and its video files are erased within 7 days."
				: `Your ${recordings} recordings went offline straight away, and their video files are erased within 7 days.`;
	return (
		<Html>
			<Head>
				<style>{brandFontCss(webUrl)}</style>
			</Head>
			<Preview>{subject}</Preview>
			<Body style={{ margin: 0, padding: 0, backgroundColor: KIT.bg }}>
				<EmailShell webUrl={webUrl}>
					<EmailHeading>Your account is gone. Goodbye!</EmailHeading>
					<EmailParagraph margin="0 0 10px">
						We deleted the Screencap account for{" "}
						<strong style={{ color: KIT.navy }}>{email}</strong>, as you asked.
						Your profile, sign-ins, settings and API keys no longer exist.
					</EmailParagraph>
					{videos && (
						<EmailParagraph margin="0 0 10px">{videos}</EmailParagraph>
					)}
					<EmailParagraph>
						Thanks for recording with us. If you ever want to come back, sign up
						again with any email and you start fresh.
					</EmailParagraph>
					<div
						style={{
							fontFamily: BODY_FONT,
							fontSize: "15px",
							lineHeight: "22px",
							color: KIT.body,
						}}
					>
						Did not ask for this? Reply to this email or write to{" "}
						<a
							href="mailto:email@screencap.co"
							style={{ color: KIT.navy, textDecoration: "underline" }}
						>
							email@screencap.co
						</a>{" "}
						straight away.
					</div>
					<EmailFooter
						text="You get this email because the Screencap account for this address was deleted. It is the last email we send you."
						linkText="screencap.co"
						linkHref={webUrl}
					/>
				</EmailShell>
			</Body>
		</Html>
	);
}

export default ScreencapAccountDeleted;
