import {
	BrandButton,
	EmailDocument,
	EmailFooter,
	EmailHeading,
	EmailParagraph,
	KIT,
	LinkFallback,
} from "./components/screencap-email-kit";

export function FirstView({
	email = "",
	url = "",
	videoName = "",
	viewerName = "",
	manageNotificationsUrl,
}: {
	email: string;
	url: string;
	videoName: string;
	viewerName: string;
	manageNotificationsUrl?: string;
}) {
	void email;
	return (
		<EmailDocument
			preview={`Your recording "${videoName}" just got its first view!`}
		>
			<EmailHeading>{`${videoName} got its first view`}</EmailHeading>
			<EmailParagraph>
				<strong style={{ color: KIT.navy }}>{viewerName}</strong> just watched
				it.
			</EmailParagraph>
			<BrandButton href={url}>Open your recording</BrandButton>
			<LinkFallback url={url} />
			<EmailFooter
				text="You get this email because you own this video."
				linkText={manageNotificationsUrl ? "Turn off these emails" : undefined}
				linkHref={manageNotificationsUrl}
			/>
		</EmailDocument>
	);
}
