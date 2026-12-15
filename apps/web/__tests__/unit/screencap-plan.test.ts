import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@cap/database", () => ({ db: () => ({}) }));
vi.mock("@cap/database/screencap-settings", () => ({
	getSettings: async () => ({ proLaunchAt: null, freeRetentionDays: 14 }),
}));

import {
	decideScreencapPlan,
	PRO_SUBSCRIPTION_STATUSES,
} from "@/lib/screencap-plan";

const launchAt = new Date("2027-01-01T00:00:00.000Z");
const before = new Date("2026-12-31T23:59:59.000Z");
const after = new Date("2027-01-01T00:00:01.000Z");

const decide = (o: Partial<Parameters<typeof decideScreencapPlan>[0]> = {}) =>
	decideScreencapPlan({
		userCreatedAt: after,
		launchAt,
		override: null,
		subscriptionStatus: null,
		...o,
	});

describe("decideScreencapPlan", () => {
	it("is Pro for everyone until a launch moment is set", () => {
		expect(decide({ launchAt: null })).toEqual({
			plan: "pro",
			reason: "not_launched",
		});
		// even a forced-free override does nothing while the system is off
		expect(decide({ launchAt: null, override: "free" })).toEqual({
			plan: "pro",
			reason: "not_launched",
		});
	});

	it("honours the admin overrides before anything else", () => {
		expect(decide({ override: "pro" })).toEqual({
			plan: "pro",
			reason: "comp",
		});
		expect(
			decide({
				override: "free",
				subscriptionStatus: "active",
				userCreatedAt: before,
			}),
		).toEqual({ plan: "free", reason: "forced_free" });
	});

	it("is Pro while subscribed, for every Pro status", () => {
		expect([...PRO_SUBSCRIPTION_STATUSES]).toEqual([
			"active",
			"trialing",
			"past_due",
		]);
		for (const status of PRO_SUBSCRIPTION_STATUSES)
			expect(decide({ subscriptionStatus: status })).toEqual({
				plan: "pro",
				reason: "subscribed",
			});
	});

	it("is free for canceled, unpaid and other dead statuses", () => {
		for (const status of [
			"canceled",
			"unpaid",
			"incomplete",
			"incomplete_expired",
			"paused",
			"",
		])
			expect(decide({ subscriptionStatus: status })).toEqual({
				plan: "free",
				reason: "free",
			});
	});

	it("a subscription beats early membership in the reason", () => {
		expect(
			decide({ userCreatedAt: before, subscriptionStatus: "active" }),
		).toEqual({ plan: "pro", reason: "subscribed" });
	});

	it("keeps accounts created before launch on Pro", () => {
		expect(decide({ userCreatedAt: before })).toEqual({
			plan: "pro",
			reason: "early_member",
		});
		expect(decide({ userCreatedAt: new Date(launchAt.getTime() - 1) })).toEqual(
			{ plan: "pro", reason: "early_member" },
		);
	});

	it("treats an account created exactly at launch as free", () => {
		expect(decide({ userCreatedAt: new Date(launchAt.getTime()) })).toEqual({
			plan: "free",
			reason: "free",
		});
	});

	it("is free for accounts created after launch", () => {
		expect(decide({ userCreatedAt: after })).toEqual({
			plan: "free",
			reason: "free",
		});
	});

	it("lets a free-forced early member lose Pro, and a comp new user keep it", () => {
		expect(decide({ userCreatedAt: before, override: "free" }).plan).toBe(
			"free",
		);
		expect(decide({ userCreatedAt: after, override: "pro" }).plan).toBe("pro");
	});
});
