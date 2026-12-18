import {
	DetailRows,
	EmailDocument,
	EmailFooter,
	EmailHeading,
	QuoteCard,
} from "./components/screencap-email-kit";

/** Goes to us, not to users. */
export function MessengerSupportEmail({
	userEmail,
	userName,
	conversationId,
	message,
}: {
	userEmail: string;
	userName?: string | null;
	conversationId: string;
	message: string;
}) {
	return (
		<EmailDocument preview={`Messenger support request from ${userEmail}`}>
			<EmailHeading>Support request</EmailHeading>
			<DetailRows
				rows={[
					["From", `${userName ? `${userName} ` : ""}<${userEmail}>`],
					["Conversation", conversationId],
				]}
			/>
			<QuoteCard>{message}</QuoteCard>
			<EmailFooter text="Reply to this email to answer them directly." />
		</EmailDocument>
	);
}
