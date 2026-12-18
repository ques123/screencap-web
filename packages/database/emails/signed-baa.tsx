import {
	EmailDocument,
	EmailFooter,
	EmailHeading,
	EmailParagraph,
} from "./components/screencap-email-kit";

export function SignedBaa({
	email = "",
	entityName = "",
	effectiveDate = "",
}: {
	email: string;
	entityName: string;
	effectiveDate: string;
}) {
	void email;
	return (
		<EmailDocument preview="Your Business Associate Agreement with Screencap is signed and active">
			<EmailHeading>Your signed BAA is attached</EmailHeading>
			<EmailParagraph margin="0 0 12px">
				{`The Business Associate Agreement between ${entityName} and Screencap is signed, effective ${effectiveDate}. The signed copy is attached as a PDF.`}
			</EmailParagraph>
			<EmailParagraph margin="0">
				The Signed BAA add-on is now on for your organization and bills at $99 a
				month. You can download the agreement any time from your organization's
				billing settings.
			</EmailParagraph>
			<EmailFooter text="Anything look wrong? Reply to this email and we will sort it out." />
		</EmailDocument>
	);
}
