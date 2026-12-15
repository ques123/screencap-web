import { describe, expect, it } from "vitest";
import {
	buildExpiryNotice,
	expiringSoonCutoff,
	expiryMark,
	expiryNoticeLead,
	formatShortDay,
} from "@/lib/screencap-library-expiry";

const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 16, 12, 0, 0);

describe("library expiry marks", () => {
	it("is later when more than a day is left", () => {
		const m = expiryMark(new Date(now - 5 * DAY), 14, now);
		expect(m.kind).toBe("later");
		expect(m.label).toMatch(/^Expires \d{1,2} [A-Z][a-z]+$/);
	});
	it("is soon within the next 24 hours", () => {
		expect(expiryMark(new Date(now - 13.5 * DAY), 14, now).kind).toBe("soon");
	});
	it("says today once the time is up", () => {
		const m = expiryMark(new Date(now - 15 * DAY), 14, now);
		expect(m).toEqual({ label: "Expires today", kind: "today" });
	});
	it("formats the recorded day in English", () => {
		expect(formatShortDay(new Date(2026, 8, 15))).toBe("15 Sep");
	});
});

describe("expiry notice", () => {
	it("cuts off at retention minus one day", () => {
		expect(expiringSoonCutoff(14, now).getTime()).toBe(now - 13 * DAY);
	});
	it("is null without videos", () => {
		expect(buildExpiryNotice(0, null, 14, now)).toBeNull();
	});
	it("uses the latest expiry, never a past date", () => {
		const overdue = buildExpiryNotice(3, new Date(now - 20 * DAY), 14, now);
		expect(overdue?.by).toBe(new Date(now).toISOString());
		const soon = buildExpiryNotice(2, new Date(now - 13.5 * DAY), 14, now);
		expect(new Date(soon?.by ?? 0).getTime()).toBe(now - 13.5 * DAY + 14 * DAY);
	});
	it("reads right in singular and plural", () => {
		expect(expiryNoticeLead(1, "16 December")).toBe(
			"1 video expires by 16 December.",
		);
		expect(expiryNoticeLead(2, "16 December")).toBe(
			"2 videos expire by 16 December.",
		);
	});
});
