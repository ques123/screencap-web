export const allOnboardingSteps = [
	"welcome",
	"organization-setup",
	"custom-domain",
	"invite-team",
	"download",
] as const;

export type OnboardingStep = (typeof allOnboardingSteps)[number];

/**
 * Steps shown for this build and this person. custom-domain is a Pro upsell and
 * invite-team is a seat checkout; neither applies to Screencap, so both only show
 * on Cap builds. On Screencap the download step is dropped for someone whose
 * desktop app has already signed in to the account: they have nothing to download.
 */
export function getOnboardingSteps(
	isCap: boolean,
	hasDesktopApp = false,
): OnboardingStep[] {
	return allOnboardingSteps.filter((s) => {
		if (isCap) return true;
		if (s === "custom-domain" || s === "invite-team") return false;
		if (s === "download" && hasDesktopApp) return false;
		return true;
	});
}

/** What the last onboarding step offers, by the device the person is on. */
export type DownloadVariant = "mac" | "windows" | "browser" | "mobile";

/**
 * Screencap ships a Mac app and a Windows app. Linux and ChromeOS record in the browser, and
 * phones and tablets cannot record at all, so each gets its own page.
 * iPadOS reports a Mac user agent; `maxTouchPoints` (browser only) tells it apart.
 */
export function getDownloadVariant(
	userAgent: string,
	maxTouchPoints = 0,
): DownloadVariant {
	if (/Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)) return "mobile";
	if (/Macintosh|Mac OS X/i.test(userAgent))
		return maxTouchPoints > 1 ? "mobile" : "mac";
	if (/Windows/i.test(userAgent)) return "windows";
	if (/Linux|CrOS|X11/i.test(userAgent)) return "browser";
	return "mac";
}
