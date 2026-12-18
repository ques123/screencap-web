import {
	BrandButton,
	EmailDocument,
	EmailFooter,
	EmailHeading,
	EmailParagraph,
	KIT,
	LinkFallback,
	QuoteCard,
} from "./components/screencap-email-kit";

export function NewComment({
	email = "",
	url = "",
	videoName = "",
	commenterName = "",
	commentContent = "",
	manageNotificationsUrl,
}: {
	email: string;
	url: string;
	videoName: string;
	commenterName: string;
	commentContent: string;
	manageNotificationsUrl?: string;
}) {
	void email;
	return (
		<EmailDocument preview={`New comment on your recording: ${videoName}`}>
			<EmailHeading>{`New comment on ${videoName}`}</EmailHeading>
			<EmailParagraph margin="0 0 12px">
				<strong style={{ color: KIT.navy }}>{commenterName}</strong> wrote:
			</EmailParagraph>
			<QuoteCard>{commentContent}</QuoteCard>
			<BrandButton href={url}>Reply</BrandButton>
			<LinkFallback url={url} />
			<EmailFooter
				text="You get this email because you own this video."
				linkText={manageNotificationsUrl ? "Turn off these emails" : undefined}
				linkHref={manageNotificationsUrl}
			/>
		</EmailDocument>
	);
}
