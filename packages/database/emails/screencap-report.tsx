import {
	EmailDocument,
	EmailFooter,
	EmailHeading,
	EmailParagraph,
	KIT,
} from "./components/screencap-email-kit";

export type ScreencapReportStage = "received" | "actioned" | "dismissed";

export function screencapReportSubject(stage: ScreencapReportStage) {
	return stage === "received"
		? "We received your report"
		: "We reviewed your report";
}

/**
 * Emails to the person who reported a recording (EU DSA Article 16: confirm receipt, then tell them the
 * decision). Only our own share link appears: never the recording's title, which its owner controls.
 * Restyle freely; change the words only with the compliance docs.
 */
export function ScreencapReport({
	stage = "received",
	link = "",
}: {
	stage: ScreencapReportStage;
	link: string;
}) {
	const subject = screencapReportSubject(stage);
	const linkStyle = { color: KIT.accent, wordBreak: "break-all" as const };
	return (
		<EmailDocument preview={subject}>
			<EmailHeading>{subject}</EmailHeading>
			<EmailParagraph margin="0 0 14px">
				Thank you for reporting this recording:{" "}
				<a href={link} style={linkStyle}>
					{link}
				</a>
			</EmailParagraph>
			{stage === "received" ? (
				<EmailParagraph margin="0">
					A person will review it, normally within 2 working days, and we will
					email you when we have decided. If you have more to tell us, reply to
					this email.
				</EmailParagraph>
			) : (
				<>
					<EmailParagraph margin="0 0 14px">
						{stage === "actioned"
							? "We reviewed it and took action under our Acceptable Use Policy. To protect everyone's privacy, we do not share the details of what we did."
							: "We reviewed it and decided that it does not break our Acceptable Use Policy, so we did not remove it."}{" "}
						A person made this decision. It was not made by automated tools.
					</EmailParagraph>
					<EmailParagraph margin={stage === "dismissed" ? "0 0 14px" : "0"}>
						Our rules:{" "}
						<a href="https://screencap.co/acceptable-use" style={linkStyle}>
							screencap.co/acceptable-use
						</a>
					</EmailParagraph>
					{stage === "dismissed" ? (
						<>
							<EmailParagraph margin="0 0 14px">
								If you disagree, or have information we did not have, reply to
								this email or write to abuse@screencap.co within 6 months. A
								person will look at it again and tell you the result. If the
								recording uses your copyrighted work, you can send a formal
								copyright notice:{" "}
								<a href="https://screencap.co/report" style={linkStyle}>
									screencap.co/report
								</a>
							</EmailParagraph>
							<EmailParagraph margin="0">
								If you live in the European Union, you can also use an
								out-of-court dispute settlement body certified under the Digital
								Services Act, or go to a court.
							</EmailParagraph>
						</>
					) : null}
				</>
			)}
			<EmailFooter text="Screencap, run by Dharma Loop LLC" />
		</EmailDocument>
	);
}

export default ScreencapReport;
