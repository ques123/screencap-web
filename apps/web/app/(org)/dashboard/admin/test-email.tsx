import { sendEmail } from "@cap/database/emails/config";
import {
	EmailDocument,
	EmailFooter,
	EmailHeading,
	EmailParagraph,
} from "@cap/database/emails/components/screencap-email-kit";

export async function sendTestEmailTo(email: string) {
	await sendEmail({
		email,
		subject: "Screencap test email",
		replyTo: "email@screencap.co",
		react: (
			<EmailDocument preview="Email sending works">
				<EmailHeading>Email sending works</EmailHeading>
				<EmailParagraph margin="0">
					This is a test email from the Screencap admin panel. If you can read
					it, email is set up.
				</EmailParagraph>
				<EmailFooter text="Sent from Admin, Settings." />
			</EmailDocument>
		),
	});
}
