import { describe, expect, it } from "vitest";
import {
	getDownloadVariant,
	getOnboardingSteps,
} from "@/app/(org)/onboarding/steps";

const UA = {
	mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
	windows:
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0",
	linux:
		"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
	chromeOs:
		"Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
	iphone:
		"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
	android:
		"Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36",
	androidTablet:
		"Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
};

describe("getOnboardingSteps", () => {
	it("keeps the download step for someone without the desktop app", () => {
		expect(getOnboardingSteps(false)).toEqual([
			"welcome",
			"organization-setup",
			"download",
		]);
	});

	it("drops the download step once the desktop app has signed in", () => {
		expect(getOnboardingSteps(false, true)).toEqual([
			"welcome",
			"organization-setup",
		]);
	});

	it("leaves Cap builds with every step", () => {
		expect(getOnboardingSteps(true, true)).toEqual([
			"welcome",
			"organization-setup",
			"custom-domain",
			"invite-team",
			"download",
		]);
	});
});

describe("getDownloadVariant", () => {
	it("offers the Mac app on a Mac", () => {
		expect(getDownloadVariant(UA.mac)).toBe("mac");
	});

	it("offers the Windows app on Windows", () => {
		expect(getDownloadVariant(UA.windows)).toBe("windows");
	});

	it("offers browser recording on other computers", () => {
		expect(getDownloadVariant(UA.linux)).toBe("browser");
		expect(getDownloadVariant(UA.chromeOs)).toBe("browser");
	});

	it("sends phones and tablets to their computer", () => {
		expect(getDownloadVariant(UA.iphone)).toBe("mobile");
		expect(getDownloadVariant(UA.android)).toBe("mobile");
		expect(getDownloadVariant(UA.androidTablet)).toBe("mobile");
	});

	it("tells an iPad from a Mac by touch points", () => {
		expect(getDownloadVariant(UA.mac, 5)).toBe("mobile");
		expect(getDownloadVariant(UA.mac, 0)).toBe("mac");
	});

	it("falls back to the Mac page for an unknown device", () => {
		expect(getDownloadVariant("")).toBe("mac");
	});
});
