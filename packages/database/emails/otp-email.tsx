import {
	CodeCard,
	EmailDocument,
	EmailFooter,
	EmailHeading,
	EmailParagraph,
} from "./components/screencap-email-kit";

export function OTPEmail({
	email = "",
	code = "",
}: {
	email: string;
	code: string;
}) {
	return (
		<EmailDocument preview={`Your Screencap sign-in code: ${code}`}>
			<EmailHeading>Your sign-in code</EmailHeading>
			<EmailParagraph margin="0 0 16px">
				Type this code where you are signing in to Screencap.
			</EmailParagraph>
			<CodeCard code={code} />
			<EmailParagraph margin="0">
				It works for 10 minutes. Did not ask for it? You can ignore this email:
				nobody gets in without the code.
			</EmailParagraph>
			<EmailFooter
				text={`You get this email because someone asked to sign in to Screencap as ${email}.`}
			/>
		</EmailDocument>
	);
}
