import { getCurrentUser } from "@cap/database/auth/session";
import { userHasDesktopApp } from "@cap/database/screencap-clients";
import { buildEnv } from "@cap/env";
import { headers } from "next/headers";
import { CustomDomainPage } from "../components/CustomDomainPage";
import { DownloadPage } from "../components/DownloadPage";
import { InviteTeamPage } from "../components/InviteTeamPage";
import { OrganizationSetupPage } from "../components/OrganizationSetupPage";
import { WelcomePage } from "../components/WelcomePage";
import { getDownloadVariant } from "../steps";

export default async function OnboardingStepPage({
	params,
}: {
	params: Promise<{
		steps:
			| "welcome"
			| "organization-setup"
			| "custom-domain"
			| "invite-team"
			| "download";
	}>;
}) {
	const step = (await params).steps[0];

	switch (step) {
		case "welcome":
			return <WelcomePage />;
		case "organization-setup": {
			const user = await getCurrentUser();
			const skipDownload =
				buildEnv.NEXT_PUBLIC_IS_CAP !== "true" && user
					? await userHasDesktopApp(user.id).catch(() => false)
					: false;
			return (
				<OrganizationSetupPage
					firstName={user?.name}
					skipDownload={skipDownload}
				/>
			);
		}
		case "custom-domain":
			return <CustomDomainPage />;
		case "invite-team":
			return <InviteTeamPage />;
		case "download": {
			const userAgent = (await headers()).get("user-agent") ?? "";
			return <DownloadPage initialVariant={getDownloadVariant(userAgent)} />;
		}
		default:
			return null;
	}
}
