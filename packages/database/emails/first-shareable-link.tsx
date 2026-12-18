import {
	BrandButton,
	EmailDocument,
	EmailFooter,
	EmailHeading,
	EmailParagraph,
	KIT,
	LinkFallback,
} from "./components/screencap-email-kit";

export function FirstShareableLink({
	email = "",
	url = "",
	videoName = "",
}: {
	email: string;
	url: string;
	videoName: string;
}) {
	void email;
	return (
		<EmailDocument preview="You made your first Screencap recording">
			<EmailHeading>Your first recording is ready to share</EmailHeading>
			<EmailParagraph>
				<strong style={{ color: KIT.navy }}>{videoName}</strong> has a link
				anyone can open. Send it to whoever needs to see it.
			</EmailParagraph>
			<BrandButton href={url}>Open your recording</BrandButton>
			<LinkFallback url={url} />
			<EmailFooter text="You get this email once, after your first recording." />
		</EmailDocument>
	);
}
