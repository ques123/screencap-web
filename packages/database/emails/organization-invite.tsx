import {
	BrandButton,
	EmailDocument,
	EmailFooter,
	EmailHeading,
	EmailParagraph,
	LinkFallback,
} from "./components/screencap-email-kit";

export function OrganizationInvite({
	email = "",
	url = "",
	organizationName = "",
}: {
	email: string;
	url: string;
	organizationName: string;
}) {
	return (
		<EmailDocument
			preview={`Invitation to join ${organizationName} on Screencap`}
		>
			<EmailHeading>{`Join ${organizationName} on Screencap`}</EmailHeading>
			<EmailParagraph>
				{`You are invited to the ${organizationName} team. Join to watch and share the team's recordings.`}
			</EmailParagraph>
			<BrandButton href={url}>Join the team</BrandButton>
			<LinkFallback url={url} />
			<EmailFooter
				text={`You get this email because someone invited ${email}. Not expecting it? You can ignore it.`}
			/>
		</EmailDocument>
	);
}
