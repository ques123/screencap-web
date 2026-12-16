import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	rows: [] as unknown[][],
	set: vi.fn(),
	restore: vi.fn(),
	clearWarnings: vi.fn(),
	plan: vi.fn(),
	list: vi.fn(),
	claimSale: vi.fn(),
	alertSale: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@cap/database", () => ({
	db: () => ({
		select: () => ({
			from: () => ({
				where: () => ({
					limit: () => Promise.resolve(mocks.rows.shift() ?? []),
				}),
			}),
		}),
		update: () => ({
			set: (v: unknown) => {
				mocks.set(v);
				return { where: () => Promise.resolve() };
			},
		}),
	}),
}));
vi.mock("@cap/database/schema", () => ({
	screencapSubscriptions: {},
	users: {},
}));
vi.mock("@cap/env", () => ({
	serverEnv: () => ({
		SCREENCAP_STRIPE_SECRET_KEY: "sk_test",
		SCREENCAP_STRIPE_PRICE_ID: "price_ours",
	}),
}));
vi.mock("@/lib/screencap-archive", () => ({
	restoreArchivedVideosForUser: mocks.restore,
	clearExpiryWarningsForUser: mocks.clearWarnings,
}));
vi.mock("@/lib/screencap-plan", () => ({ getScreencapPlan: mocks.plan }));
vi.mock("@/lib/screencap-pro-alerts", () => ({
	claimNewSale: mocks.claimSale,
	alertNewSale: mocks.alertSale,
}));

import { syncScreencapSubscription } from "@/lib/screencap-stripe";

const stripe = { subscriptions: { list: mocks.list } } as never;

function sub(over: object = {}) {
	return {
		id: "sub_1",
		status: "active",
		created: 100,
		current_period_end: 1800000000,
		cancel_at_period_end: false,
		items: { data: [{ price: { id: "price_ours" } }] },
		...over,
	};
}

describe("syncScreencapSubscription", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.rows = [];
		mocks.claimSale.mockResolvedValue(false);
	});

	it("alerts a new sale once, with the price, when the claim wins", async () => {
		mocks.rows = [[{ stripeCustomerId: "cus_1" }]];
		mocks.list.mockResolvedValue({
			data: [
				sub({
					items: {
						data: [
							{
								price: {
									id: "price_ours",
									unit_amount: 500,
									currency: "usd",
									recurring: { interval: "month" },
								},
							},
						],
					},
				}),
			],
		});
		mocks.plan.mockResolvedValue({ plan: "pro", reason: "subscribed" });
		mocks.claimSale.mockResolvedValue(true);
		await syncScreencapSubscription("user_1", { stripe });
		expect(mocks.claimSale).toHaveBeenCalledWith("user_1", "active");
		expect(mocks.alertSale).toHaveBeenCalledTimes(1);
		expect(mocks.alertSale).toHaveBeenCalledWith("user_1", {
			unitAmount: 500,
			currency: "usd",
			interval: "month",
		});
	});

	it("does not alert when the claim is lost (already live, or another sync won)", async () => {
		mocks.rows = [[{ stripeCustomerId: "cus_1" }]];
		mocks.list.mockResolvedValue({ data: [sub()] });
		mocks.plan.mockResolvedValue({ plan: "pro", reason: "subscribed" });
		await syncScreencapSubscription("user_1", { stripe });
		expect(mocks.alertSale).not.toHaveBeenCalled();
	});

	it("never claims or alerts for a subscription that is not live", async () => {
		mocks.rows = [[{ stripeCustomerId: "cus_1" }]];
		mocks.list.mockResolvedValue({ data: [sub({ status: "incomplete" })] });
		mocks.plan.mockResolvedValue({ plan: "free", reason: "free" });
		await syncScreencapSubscription("user_1", { stripe });
		expect(mocks.claimSale).not.toHaveBeenCalled();
		expect(mocks.alertSale).not.toHaveBeenCalled();
	});

	it("still syncs when the sale claim throws", async () => {
		mocks.rows = [[{ stripeCustomerId: "cus_1" }]];
		mocks.list.mockResolvedValue({ data: [sub()] });
		mocks.plan.mockResolvedValue({ plan: "pro", reason: "subscribed" });
		mocks.claimSale.mockRejectedValue(new Error("db down"));
		await syncScreencapSubscription("user_1", { stripe });
		expect(mocks.set).toHaveBeenCalledWith(
			expect.objectContaining({ status: "active" }),
		);
		expect(mocks.alertSale).not.toHaveBeenCalled();
	});

	it("upserts an active subscription and restores videos", async () => {
		mocks.rows = [[{ stripeCustomerId: "cus_1" }]];
		mocks.list.mockResolvedValue({ data: [sub()] });
		mocks.plan.mockResolvedValue({ plan: "pro", reason: "subscribed" });
		await syncScreencapSubscription("user_1", { stripe });
		expect(mocks.set).toHaveBeenCalledWith(
			expect.objectContaining({
				status: "active",
				stripeSubscriptionId: "sub_1",
				priceId: "price_ours",
				currentPeriodEnd: new Date(1800000000 * 1000),
				cancelAtPeriodEnd: false,
			}),
		);
		expect(mocks.restore).toHaveBeenCalledWith("user_1");
	});

	it("marks canceled and does not restore when nothing matches", async () => {
		mocks.rows = [[{ stripeCustomerId: "cus_1" }]];
		mocks.list.mockResolvedValue({
			data: [sub({ items: { data: [{ price: { id: "price_other" } }] } })],
		});
		await syncScreencapSubscription("user_1", { stripe });
		expect(mocks.set).toHaveBeenCalledWith(
			expect.objectContaining({ status: "canceled" }),
		);
		expect(mocks.restore).not.toHaveBeenCalled();
	});

	it("prefers an active subscription over a newer canceled one", async () => {
		mocks.rows = [[{ stripeCustomerId: "cus_1" }]];
		mocks.list.mockResolvedValue({
			data: [
				sub({ id: "sub_new", status: "canceled", created: 200 }),
				sub({ id: "sub_live", status: "active", created: 100 }),
			],
		});
		mocks.plan.mockResolvedValue({ plan: "pro", reason: "subscribed" });
		await syncScreencapSubscription("user_1", { stripe });
		expect(mocks.set).toHaveBeenCalledWith(
			expect.objectContaining({ stripeSubscriptionId: "sub_live" }),
		);
	});

	it("is idempotent", async () => {
		mocks.list.mockResolvedValue({ data: [sub()] });
		mocks.plan.mockResolvedValue({ plan: "pro", reason: "subscribed" });
		for (let i = 0; i < 2; i++) {
			mocks.rows = [[{ stripeCustomerId: "cus_1" }]];
			await syncScreencapSubscription("user_1", { stripe });
		}
		expect(mocks.set).toHaveBeenCalledTimes(2);
		expect(mocks.set.mock.calls[0]?.[0]).toEqual(mocks.set.mock.calls[1]?.[0]);
	});

	it("does nothing for a user without a customer", async () => {
		mocks.rows = [[]];
		await syncScreencapSubscription("user_1", { stripe });
		expect(mocks.list).not.toHaveBeenCalled();
		expect(mocks.set).not.toHaveBeenCalled();
	});

	it("treats resource_missing as no subscription and forgets the customer", async () => {
		mocks.rows = [[{ stripeCustomerId: "cus_gone" }]];
		mocks.list.mockRejectedValue(
			Object.assign(new Error("No such customer"), {
				code: "resource_missing",
			}),
		);
		const r = await syncScreencapSubscription("user_1", { stripe });
		expect(r.status).toBe("canceled");
		expect(mocks.set).toHaveBeenCalledWith(
			expect.objectContaining({
				status: "canceled",
				stripeSubscriptionId: null,
				stripeCustomerId: null,
			}),
		);
	});

	it("still throws other Stripe errors", async () => {
		mocks.rows = [[{ stripeCustomerId: "cus_1" }]];
		mocks.list.mockRejectedValue(
			Object.assign(new Error("rate"), { code: "rate_limit" }),
		);
		await expect(
			syncScreencapSubscription("user_1", { stripe }),
		).rejects.toThrow("rate");
		expect(mocks.set).not.toHaveBeenCalled();
	});

	it("keeps the oldest live subscription, cancels the extra and records the refund in the audit log", async () => {
		const err = vi.spyOn(console, "error").mockImplementation(() => {});
		const cancel = vi.fn().mockResolvedValue({});
		const record = vi.fn().mockResolvedValue(undefined);
		mocks.rows = [[{ stripeCustomerId: "cus_1" }]];
		mocks.list.mockResolvedValue({
			data: [
				sub({ id: "sub_b", created: 200 }),
				sub({ id: "sub_a", created: 100 }),
			],
		});
		mocks.plan.mockResolvedValue({ plan: "pro", reason: "subscribed" });
		await syncScreencapSubscription("user_1", {
			stripe: { subscriptions: { list: mocks.list, cancel } } as never,
			record,
		});
		expect(mocks.set).toHaveBeenCalledWith(
			expect.objectContaining({ stripeSubscriptionId: "sub_a" }),
		);
		expect(cancel).toHaveBeenCalledTimes(1);
		expect(cancel).toHaveBeenCalledWith("sub_b");
		expect(record).toHaveBeenCalledTimes(1);
		const entry = record.mock.calls[0]?.[0];
		expect(entry).toMatchObject({
			action: "billing.duplicate_subscription",
			targetType: "user",
			targetId: "user_1",
			details: {
				kept: "sub_a",
				cancelled: ["sub_b"],
				cancelFailed: [],
				refundNeeded: ["sub_b"],
			},
		});
		expect(String(entry?.reason)).toContain("Refund by hand in Stripe");
		err.mockRestore();
	});

	it("keeps the subscription that renews when the older one is already ending", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const cancel = vi.fn().mockResolvedValue({});
		mocks.rows = [[{ stripeCustomerId: "cus_1" }]];
		mocks.list.mockResolvedValue({
			data: [
				sub({ id: "sub_old", created: 100, cancel_at_period_end: true }),
				sub({ id: "sub_new", created: 200 }),
			],
		});
		mocks.plan.mockResolvedValue({ plan: "pro", reason: "subscribed" });
		await syncScreencapSubscription("user_1", {
			stripe: { subscriptions: { list: mocks.list, cancel } } as never,
			record: vi.fn().mockResolvedValue(undefined),
		});
		expect(mocks.set).toHaveBeenCalledWith(
			expect.objectContaining({ stripeSubscriptionId: "sub_new" }),
		);
		expect(cancel).toHaveBeenCalledWith("sub_old");
	});

	it("records a manual cancel and refund when the automatic cancel fails", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const cancel = vi.fn().mockRejectedValue(new Error("no permission"));
		const record = vi.fn().mockResolvedValue(undefined);
		mocks.rows = [[{ stripeCustomerId: "cus_1" }]];
		mocks.list.mockResolvedValue({
			data: [
				sub({ id: "sub_a", created: 100 }),
				sub({ id: "sub_b", created: 200 }),
			],
		});
		mocks.plan.mockResolvedValue({ plan: "pro", reason: "subscribed" });
		await syncScreencapSubscription("user_1", {
			stripe: { subscriptions: { list: mocks.list, cancel } } as never,
			record,
		});
		expect(record.mock.calls[0]?.[0]).toMatchObject({
			details: {
				cancelled: [],
				cancelFailed: ["sub_b"],
				refundNeeded: ["sub_b"],
			},
		});
		expect(String(record.mock.calls[0]?.[0]?.reason)).toContain(
			"Cancel AND refund by hand",
		);
		expect(mocks.set).toHaveBeenCalledWith(
			expect.objectContaining({ stripeSubscriptionId: "sub_a" }),
		);
	});

	it("does not cancel or record anything for a single subscription", async () => {
		const cancel = vi.fn();
		const record = vi.fn();
		mocks.rows = [[{ stripeCustomerId: "cus_1" }]];
		mocks.list.mockResolvedValue({ data: [sub()] });
		mocks.plan.mockResolvedValue({ plan: "pro", reason: "subscribed" });
		await syncScreencapSubscription("user_1", {
			stripe: { subscriptions: { list: mocks.list, cancel } } as never,
			record,
		});
		expect(cancel).not.toHaveBeenCalled();
		expect(record).not.toHaveBeenCalled();
	});

	it("clears the user's expiry warnings when the plan is Pro", async () => {
		mocks.rows = [[{ stripeCustomerId: "cus_1" }]];
		mocks.list.mockResolvedValue({ data: [sub()] });
		mocks.plan.mockResolvedValue({ plan: "pro", reason: "subscribed" });
		await syncScreencapSubscription("user_1", { stripe });
		expect(mocks.clearWarnings).toHaveBeenCalledWith("user_1");
	});

	it("never touches a subscription on another price or one that has already ended", async () => {
		const cancel = vi.fn();
		const record = vi.fn();
		mocks.rows = [[{ stripeCustomerId: "cus_1" }]];
		mocks.list.mockResolvedValue({
			data: [
				sub({ id: "sub_ours", created: 100 }),
				sub({
					id: "sub_other_product",
					created: 200,
					items: { data: [{ price: { id: "price_someone_else" } }] },
				}),
				sub({ id: "sub_ours_ended", created: 50, status: "canceled" }),
				sub({ id: "sub_ours_unpaid", created: 60, status: "unpaid" }),
			],
		});
		mocks.plan.mockResolvedValue({ plan: "pro", reason: "subscribed" });
		await syncScreencapSubscription("user_1", {
			stripe: { subscriptions: { list: mocks.list, cancel } } as never,
			record,
		});
		expect(cancel).not.toHaveBeenCalled();
		expect(record).not.toHaveBeenCalled();
		expect(mocks.set).toHaveBeenCalledWith(
			expect.objectContaining({ stripeSubscriptionId: "sub_ours" }),
		);
	});
});
