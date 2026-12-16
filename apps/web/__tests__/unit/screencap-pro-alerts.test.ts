import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@cap/database", () => ({ db: () => ({}) }));
vi.mock("@cap/database/schema", () => ({
	screencapSubscriptions: {},
	users: {},
	videos: {},
}));
vi.mock("@cap/env", () => ({ serverEnv: () => ({ WEB_URL: "https://x" }) }));
vi.mock("@/lib/screencap-admin/audit", () => ({ telegramAlert: vi.fn() }));

import {
	type AlertPerson,
	alertNewSale,
	alertUpgradeView,
	claimUpgradeView,
	saleText,
	upgradeViewText,
} from "@/lib/screencap-pro-alerts";

const NOW = Date.UTC(2026, 11, 20, 12);
const person = (over: Partial<AlertPerson> = {}): AlertPerson => ({
	id: "u1",
	name: "Ann Lee",
	email: "ann@example.com",
	createdAt: new Date(NOW - 3 * 86400 * 1000),
	videoCount: 4,
	...over,
});

describe("screencap pro alerts", () => {
	it("upgrade view text names the person, the source and the admin link", () => {
		expect(upgradeViewText(person(), "expired", NOW, "https://x")).toBe(
			[
				"👀 Opened the upgrade screen",
				"",
				"Ann Lee (free plan) opened the Pro page from an expired video page.",
				"",
				"Ann Lee · ann@example.com",
				"joined 3 days ago · 4 videos",
				"https://x/dashboard/admin/users/u1",
			].join("\n"),
		);
	});

	it("ignores unknown sources and falls back to the email for a nameless user", () => {
		const t = upgradeViewText(
			person({ name: null, videoCount: 1 }),
			"<script>",
			NOW,
			"https://x",
		);
		expect(t).toContain("ann@example.com (free plan) opened the Pro page.");
		expect(t).toContain("1 video\n");
		expect(t).not.toContain("<script>");
	});

	it("sale text shows the price", () => {
		expect(
			saleText(
				person(),
				{ unitAmount: 500, currency: "usd", interval: "month" },
				NOW,
				"https://x",
			).split("\n")[0],
		).toBe("💰 New Pro sale: 5.00 USD a month");
		expect(
			saleText(
				person(),
				{ unitAmount: null, currency: null, interval: null },
				NOW,
				"https://x",
			).split("\n")[0],
		).toBe("💰 New Pro sale: ?");
	});

	it("dedupes upgrade views per user for an hour", () => {
		expect(claimUpgradeView("d1", NOW)).toBe(true);
		expect(claimUpgradeView("d1", NOW + 59 * 60 * 1000)).toBe(false);
		expect(claimUpgradeView("d2", NOW + 1000)).toBe(true);
		expect(claimUpgradeView("d1", NOW + 60 * 60 * 1000)).toBe(true);
	});

	it("sends one upgrade-view alert per hour and never throws", async () => {
		const send = vi.fn().mockResolvedValue(undefined);
		const deps = {
			loadPerson: async () => person({ id: "s1" }),
			send,
			now: () => NOW,
			webUrl: () => "https://x",
		};
		await alertUpgradeView("s1", "sidebar", deps);
		await alertUpgradeView("s1", "sidebar", deps);
		expect(send).toHaveBeenCalledTimes(1);
		expect(send.mock.calls[0]?.[0]).toContain(
			"from the plan box in the sidebar",
		);
		await expect(
			alertUpgradeView("s2", null, {
				...deps,
				send: vi.fn().mockRejectedValue(new Error("down")),
			}),
		).resolves.toBeUndefined();
	});

	it("sale alert never throws", async () => {
		await expect(
			alertNewSale(
				"u1",
				{ unitAmount: 500, currency: "usd", interval: "month" },
				{ loadPerson: vi.fn().mockRejectedValue(new Error("db")) },
			),
		).resolves.toBeUndefined();
	});
});
