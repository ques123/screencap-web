import {
	BrandButton,
	EmailDocument,
	EmailFooter,
	EmailHeading,
	EmailParagraph,
	KIT,
	LinkFallback,
} from "./components/screencap-email-kit";

export function VideoViewerInvite({
	email,
	videoName,
	url,
}: {
	email: string;
	videoName: string;
	url: string;
}) {
	return (
		<EmailDocument
			preview={`You've been invited to watch ${videoName} on Screencap`}
		>
			<EmailHeading>{`You're invited to watch ${videoName}`}</EmailHeading>
			<EmailParagraph>
				Sign in to Screencap as{" "}
				<strong style={{ color: KIT.navy }}>{email}</strong> to watch it. No
				account yet? You can make one in a minute. You do not need to join the
				owner's team.
			</EmailParagraph>
			<BrandButton href={url}>Watch the recording</BrandButton>
			<LinkFallback url={url} />
			<EmailFooter text="You get this email because the owner shared this recording with you. Not expecting it? You can ignore it." />
		</EmailDocument>
	);
}
