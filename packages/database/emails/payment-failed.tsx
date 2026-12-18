import {
	BrandButton,
	EmailDocument,
	EmailFooter,
	EmailHeading,
	EmailParagraph,
} from "./components/screencap-email-kit";

export function PaymentFailed({
	email = "",
	billingUrl = "",
	nextRetryDate = null,
	finalAttempt = false,
}: {
	email: string;
	billingUrl: string;
	nextRetryDate?: string | null;
	finalAttempt?: boolean;
}) {
	void email;
	return (
		<EmailDocument
			preview={
				finalAttempt
					? "Your Pro plan ends unless the payment goes through"
					: "We could not take your Pro payment. Pro stays on while we try again."
			}
		>
			<EmailHeading>
				{finalAttempt
					? "Last chance to keep Pro"
					: "Your payment did not go through"}
			</EmailHeading>
			<EmailParagraph margin="0 0 10px">
				We tried to charge your card for Pro and the bank said no. It is usually
				an expired card or a one-off decline.
			</EmailParagraph>
			<EmailParagraph>
				{finalAttempt
					? "That was our last automatic try. If the payment does not go through, Pro ends and your account moves to the free plan, where videos expire."
					: `Pro stays on${nextRetryDate ? `, and we try again on ${nextRetryDate}` : " while we try again"}. The quickest fix is to update your card.`}
			</EmailParagraph>
			<BrandButton href={billingUrl}>Update your card</BrandButton>
			<EmailFooter text="Already updated it? Then you can ignore this email. Something looks wrong? Reply and we will sort it out." />
		</EmailDocument>
	);
}
