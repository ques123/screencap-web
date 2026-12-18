import {
	EmailDocument,
	EmailFooter,
	EmailHeading,
	EmailParagraph,
	KIT,
} from "./components/screencap-email-kit";

export function screencapRemovalSubject(kind: "recording" | "account") {
	return kind === "recording"
		? "Your Screencap recording was removed"
		: "Your Screencap account was restricted";
}

// The wording below is the EU DSA statement of reasons (Article 17). Restyle freely; change the words
// only with the compliance docs.
export function ScreencapRemoval({
	kind = "recording",
	email = "",
	title = null,
	link = null,
	reason = "",
	source = "own",
}: {
	kind: "recording" | "account";
	email: string;
	title?: string | null;
	link?: string | null;
	reason: string;
	source: "report" | "own";
}) {
	const first =
		kind === "recording"
			? `We removed this recording from Screencap: ${title?.trim() || "(untitled)"}${link ? ` (${link})` : ""}.`
			: `We blocked your Screencap account (${email}). You can no longer sign in, and your recordings were made private.`;
	const linkStyle = { color: KIT.accent };
	return (
		<EmailDocument preview={screencapRemovalSubject(kind)}>
			<EmailHeading>{screencapRemovalSubject(kind)}</EmailHeading>
			<EmailParagraph margin="0 0 14px">{first}</EmailParagraph>
			<EmailParagraph margin="0 0 14px">
				<strong style={{ color: KIT.navy }}>Why:</strong> {reason}
				<br />
				These rules are in our Acceptable Use Policy:{" "}
				<a href="https://screencap.co/acceptable-use" style={linkStyle}>
					screencap.co/acceptable-use
				</a>
			</EmailParagraph>
			<EmailParagraph margin="0 0 14px">
				{source === "own"
					? "We found this ourselves while reviewing the service."
					: "We acted after we received a report about this content."}{" "}
				A person made this decision. It was not made by automated tools.
			</EmailParagraph>
			<EmailParagraph margin="0 0 14px">
				If you think we got this wrong, you can appeal. Reply to this email or
				write to email@screencap.co within 6 months, and tell us anything we
				should know. A person reviews every appeal, and we will tell you the
				result.
			</EmailParagraph>
			<EmailParagraph margin="0">
				If you live in the European Union, you can also use an out-of-court
				dispute settlement body certified under the Digital Services Act, or
				take the matter to a court. Appealing to us first is not required.
			</EmailParagraph>
			<EmailFooter text="Screencap, run by Dharma Loop LLC" />
		</EmailDocument>
	);
}

export default ScreencapRemoval;
