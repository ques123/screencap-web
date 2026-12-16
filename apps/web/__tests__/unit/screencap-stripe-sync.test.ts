import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	rows: [] as unknown[][],
	set: vi.fn(),
	restore: vi.fn(),
	clearWarnings: vi.fn(),
	plan: vi.fn(),
	list: vi.fn(),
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

	it("keeps the oldest live subscription and logs the extras", async () => {
		const err = vi.spyOn(console, "error").mockImplementation(() => {});
		mocks.rows = [[{ stripeCustomerId: "cus_1" }]];
		mocks.list.mockResolvedValue({
			data: [
				sub({ id: "sub_b", created: 200 }),
				sub({ id: "sub_a", created: 100 }),
			],
		});
		mocks.plan.mockResolvedValue({ plan: "pro", reason: "subscribed" });
		await syncScreencapSubscription("user_1", { stripe });
		expect(mocks.set).toHaveBeenCalledWith(
			expect.objectContaining({ stripeSubscriptionId: "sub_a" }),
		);
		expect(err).toHaveBeenCalledTimes(1);
		expect(String(err.mock.calls[0]?.[0])).toContain("user_1");
		expect(String(err.mock.calls[0]?.[0])).toContain("sub_b");
		err.mockRestore();
	});

	it("clears the user's expiry warnings when the plan is Pro", async () => {
		mocks.rows = [[{ stripeCustomerId: "cus_1" }]];
		mocks.list.mockResolvedValue({ data: [sub()] });
		mocks.plan.mockResolvedValue({ plan: "pro", reason: "subscribed" });
		await syncScreencapSubscription("user_1", { stripe });
		expect(mocks.clearWarnings).toHaveBeenCalledWith("user_1");
	});
});
