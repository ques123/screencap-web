import { render } from "@react-email/render";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import {
	deletionAlertText,
	emailConfirmed,
	isRenewingSubscription,
} from "@/lib/screencap-account-deletion-rules";
import {
	ScreencapAccountDeleted,
	screencapAccountDeletedSubject,
} from "../../../../packages/database/emails/screencap-account-deleted";

const sub = (
	over: Partial<NonNullable<Parameters<typeof isRenewingSubscription>[0]>>,
) => ({
	stripeSubscriptionId: "sub_1",
	status: "active",
	cancelAtPeriodEnd: false,
	...over,
});

describe("isRenewingSubscription", () => {
	it("blocks a live subscription that will renew", () => {
		expect(isRenewingSubscription(sub({}))).toBe(true);
		expect(isRenewingSubscription(sub({ status: "trialing" }))).toBe(true);
		expect(isRenewingSubscription(sub({ status: "past_due" }))).toBe(true);
	});

	it("allows a subscription already set to cancel", () => {
		expect(isRenewingSubscription(sub({ cancelAtPeriodEnd: true }))).toBe(
			false,
		);
	});

	it("allows ended, missing or never-started subscriptions", () => {
		expect(isRenewingSubscription(null)).toBe(false);
		expect(isRenewingSubscription(sub({ status: "canceled" }))).toBe(false);
		expect(isRenewingSubscription(sub({ status: "incomplete" }))).toBe(false);
		expect(isRenewingSubscription(sub({ status: null }))).toBe(false);
		expect(isRenewingSubscription(sub({ stripeSubscriptionId: null }))).toBe(
			false,
		);
	});
});

describe("emailConfirmed", () => {
	it("ignores case and surrounding spaces", () => {
		expect(emailConfirmed("  Ann@Example.com ", "ann@example.com")).toBe(true);
	});

	it("refuses anything else", () => {
		expect(emailConfirmed("", "")).toBe(false);
		expect(emailConfirmed("ann@example.co", "ann@example.com")).toBe(false);
		expect(emailConfirmed("ann", "ann@example.com")).toBe(false);
	});
});

describe("deletionAlertText", () => {
	it("names the person, age, recordings and plan on plain lines", () => {
		const now = Date.UTC(2026, 11, 17, 12);
		const text = deletionAlertText({
			name: " Ann \n Lee ",
			email: "ann@example.com",
			createdAt: new Date(now - 3 * 86400000),
			recordings: 1,
			plan: "Free",
			now,
		});
		expect(text.split("\n")[0]).toBe("🗑️ Account deleted");
		expect(text).toContain("Ann Lee · ann@example.com deleted their");
		expect(text).toContain("joined 3 days ago · 1 recording · Free");
	});

	it("falls back to the email when there is no name", () => {
		const now = Date.now();
		const text = deletionAlertText({
			name: null,
			email: "x@y.z",
			createdAt: new Date(now - 60_000),
			recordings: 4,
			plan: "Pro (early member)",
			now,
		});
		expect(text).toContain("x@y.z deleted their");
		expect(text).toContain("joined just now · 4 recordings");
	});
});

describe("account deleted email", () => {
	const html = (recordings: number) =>
		render(
			createElement(ScreencapAccountDeleted, {
				email: "ann@example.com",
				recordings,
				webUrl: "https://screencap.co",
			}),
		);

	it("confirms the deletion to the address", async () => {
		const out = await html(3);
		expect(screencapAccountDeletedSubject()).toBe(
			"Your Screencap account has been deleted",
		);
		expect(out).toContain("ann@example.com");
		expect(out).toContain("Your 3 recordings went offline");
		expect(out).toContain("email@screencap.co");
		expect(out).not.toMatch(/—|–/);
	});

	it("has no recordings line when there were none", async () => {
		const out = await html(0);
		expect(out).not.toContain("went offline");
	});
});
