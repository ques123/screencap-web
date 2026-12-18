import {
	DetailRows,
	EmailDocument,
	EmailFooter,
	EmailHeading,
	QuoteCard,
} from "./components/screencap-email-kit";

/** Goes to us, not to users. */
export function Feedback({
	userEmail = "",
	feedback = "",
	os,
	version,
}: {
	userEmail: string;
	feedback: string;
	os?: string;
	version?: string;
}) {
	const rows: [string, string][] = [["From", userEmail]];
	if (os || version)
		rows.push([
			"Platform",
			`${os || "Unknown"}${version ? ` v${version}` : ""}`,
		]);
	return (
		<EmailDocument preview={`New feedback from ${userEmail}`}>
			<EmailHeading>New feedback</EmailHeading>
			<DetailRows rows={rows} />
			<QuoteCard>{feedback}</QuoteCard>
			<EmailFooter text="Reply to this email to answer them directly." />
		</EmailDocument>
	);
}
