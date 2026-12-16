import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@cap/env", () => ({ serverEnv: () => ({}) }));
vi.mock("@cap/database", () => ({ db: () => ({}) }));
vi.mock("@cap/database/schema", () => ({
	screencapSettings: {},
	screencapAdminLog: {},
}));
vi.mock("@/lib/screencap-admin/audit", () => ({ logAdminAction: vi.fn() }));

import { validateSettingsPatch } from "@/lib/screencap-admin/settings";
import {
	mergeSettings,
	settingSources,
	settingsFromEnv,
} from "../../../../packages/database/screencap-settings";

describe("settings env fallback", () => {
	it("defaults to open with no limits", () => {
		expect(settingsFromEnv({})).toEqual({
			signupMode: "open",
			allowedDomains: [],
			blockedEmails: [],
			internalEmails: [],
			blockedCountries: [],
			maxRecordingMinutes: null,
			maxStorageHours: null,
			proLaunchAt: null,
			freeRetentionDays: 14,
		});
	});

	it("parses env vars", () => {
		const s = settingsFromEnv({
			CAP_ALLOWED_SIGNUP_DOMAINS: "A.com, b.org",
			CAP_BLOCKED_SIGNUP_DOMAINS: "bad.com,x@y.com",
			SCREENCAP_SIGNUP_BLOCKED_COUNTRIES: "ru, kp",
			SCREENCAP_MAX_RECORDING_SECONDS: "900",
			SCREENCAP_MAX_STORAGE_SECONDS: "7200",
		});
		expect(s.signupMode).toBe("allowlist");
		expect(s.allowedDomains).toEqual(["a.com", "b.org"]);
		expect(s.blockedEmails).toEqual(["bad.com", "x@y.com"]);
		expect(s.blockedCountries).toEqual(["RU", "KP"]);
		expect(s.maxRecordingMinutes).toBe(15);
		expect(s.maxStorageHours).toBe(2);
	});

	it("ignores junk numbers", () => {
		const s = settingsFromEnv({ SCREENCAP_MAX_RECORDING_SECONDS: "abc" });
		expect(s.maxRecordingMinutes).toBeNull();
	});
});

describe("DB rows override env", () => {
	const env = {
		CAP_ALLOWED_SIGNUP_DOMAINS: "a.com",
		SCREENCAP_MAX_RECORDING_SECONDS: "600",
	};
	it("row wins, including null meaning no limit", () => {
		const s = mergeSettings(env, {
			signupMode: "open",
			allowedDomains: ["Z.com"],
			maxRecordingMinutes: null,
			blockedCountries: ["th"],
		});
		expect(s.signupMode).toBe("open");
		expect(s.allowedDomains).toEqual(["z.com"]);
		expect(s.maxRecordingMinutes).toBeNull();
		expect(s.blockedCountries).toEqual(["TH"]);
	});
	it("missing or invalid rows fall back to env", () => {
		const s = mergeSettings(env, { maxRecordingMinutes: -3, signupMode: "x" });
		expect(s.maxRecordingMinutes).toBe(10);
		expect(s.signupMode).toBe("allowlist");
	});
	it("reports sources", () => {
		const src = settingSources({ signupMode: "open" });
		expect(src.signupMode).toBe("panel");
		expect(src.maxStorageHours).toBe("env");
	});
});

describe("validateSettingsPatch", () => {
	it("normalises", () => {
		expect(
			validateSettingsPatch({
				allowedDomains: [" Foo.COM ", "foo.com"],
				blockedCountries: ["th"],
				maxStorageHours: null,
			}),
		).toEqual({
			allowedDomains: ["foo.com"],
			blockedCountries: ["TH"],
			maxStorageHours: null,
		});
	});
	it("validates the paid-plan settings", () => {
		expect(
			validateSettingsPatch({
				proLaunchAt: "2027-01-01T00:00:00Z",
				freeRetentionDays: 7,
			}),
		).toEqual({
			proLaunchAt: "2027-01-01T00:00:00.000Z",
			freeRetentionDays: 7,
		});
		expect(validateSettingsPatch({ proLaunchAt: null })).toEqual({
			proLaunchAt: null,
		});
		expect(() => validateSettingsPatch({ proLaunchAt: "soon" })).toThrow();
		expect(() => validateSettingsPatch({ freeRetentionDays: 0 })).toThrow();
		expect(() => validateSettingsPatch({ freeRetentionDays: 1.5 })).toThrow();
	});
	it("merges the paid-plan settings from rows", () => {
		const s = mergeSettings(
			{},
			{ proLaunchAt: "2027-01-01T00:00:00.000Z", freeRetentionDays: 30 },
		);
		expect(s.proLaunchAt).toBe("2027-01-01T00:00:00.000Z");
		expect(s.freeRetentionDays).toBe(30);
		const d = mergeSettings({}, { proLaunchAt: "junk", freeRetentionDays: 0 });
		expect(d.proLaunchAt).toBeNull();
		expect(d.freeRetentionDays).toBe(14);
	});
	it("rejects bad values", () => {
		expect(() =>
			validateSettingsPatch({ blockedCountries: ["USA"] }),
		).toThrow();
		expect(() => validateSettingsPatch({ maxRecordingMinutes: 0 })).toThrow();
		expect(() =>
			validateSettingsPatch({ allowedDomains: ["nodot"] }),
		).toThrow();
		expect(() => validateSettingsPatch({ signupMode: "x" as never })).toThrow();
	});
});

describe("guardLaunchDate", () => {
	const now = Date.parse("2026-12-20T10:07:30.000Z");

	it("accepts a future date as given", async () => {
		const { guardLaunchDate } = await import("@/lib/screencap-admin/settings");
		expect(guardLaunchDate("2026-12-25T00:00:00.000Z", null, now)).toEqual({
			action: "set",
			value: "2026-12-25T00:00:00.000Z",
		});
	});

	it("always allows switching the plan off", async () => {
		const { guardLaunchDate } = await import("@/lib/screencap-admin/settings");
		expect(guardLaunchDate(null, "2026-12-01T00:00:00.000Z", now)).toEqual({
			action: "set",
			value: null,
		});
	});

	it("refuses a date in the past, with a plain reason", async () => {
		const { guardLaunchDate, LAUNCH_IN_PAST_MESSAGE } = await import(
			"@/lib/screencap-admin/settings"
		);
		for (const past of [
			"2026-12-19T10:00:00.000Z",
			"2026-11-01T00:00:00.000Z",
			"2026-12-20T09:52:00.000Z", // 15.5 minutes ago
		])
			expect(() => guardLaunchDate(past, null, now)).toThrow(
				LAUNCH_IN_PAST_MESSAGE,
			);
		expect(LAUNCH_IN_PAST_MESSAGE).not.toMatch(/[\u2014]/);
	});

	it("reads a time typed moments ago as now, moved to the next minute", async () => {
		const { guardLaunchDate } = await import("@/lib/screencap-admin/settings");
		const got = guardLaunchDate("2026-12-20T10:05:00.000Z", null, now);
		expect(got).toEqual({ action: "set", value: "2026-12-20T10:08:00.000Z" });
		// every account that exists when the setting is saved is still before the launch moment
		expect(Date.parse((got as { value: string }).value)).toBeGreaterThan(now);
	});

	it("keeps the saved launch date when the form re-sends the same minute", async () => {
		const { guardLaunchDate } = await import("@/lib/screencap-admin/settings");
		// saved long ago, form sends it back at minute precision: unchanged, even though it is past
		expect(
			guardLaunchDate(
				"2026-12-01T09:30:00.000Z",
				"2026-12-01T09:30:41.000Z",
				now,
			),
		).toEqual({ action: "keep" });
	});

	it("refuses moving an existing launch date further back", async () => {
		const { guardLaunchDate } = await import("@/lib/screencap-admin/settings");
		expect(() =>
			guardLaunchDate(
				"2026-11-15T00:00:00.000Z",
				"2026-12-01T09:30:00.000Z",
				now,
			),
		).toThrow();
	});

	it("allows moving an existing launch date later", async () => {
		const { guardLaunchDate } = await import("@/lib/screencap-admin/settings");
		expect(
			guardLaunchDate(
				"2027-01-05T00:00:00.000Z",
				"2026-12-01T09:30:00.000Z",
				now,
			),
		).toEqual({ action: "set", value: "2027-01-05T00:00:00.000Z" });
	});
});
