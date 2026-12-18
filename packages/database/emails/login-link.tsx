import {
	BrandButton,
	EmailDocument,
	EmailFooter,
	EmailHeading,
	EmailParagraph,
	LinkFallback,
} from "./components/screencap-email-kit";

export function LoginLink({
	email = "",
	url = "",
}: {
	email: string;
	url: string;
}) {
	return (
		<EmailDocument preview="Your Screencap sign-in link">
			<EmailHeading>Sign in to Screencap</EmailHeading>
			<EmailParagraph>
				Press the button to sign in. Did not ask for it? You can ignore this
				email.
			</EmailParagraph>
			<BrandButton href={url}>Sign in</BrandButton>
			<LinkFallback url={url} />
			<EmailFooter
				text={`You get this email because someone asked to sign in to Screencap as ${email}.`}
			/>
		</EmailDocument>
	);
}
