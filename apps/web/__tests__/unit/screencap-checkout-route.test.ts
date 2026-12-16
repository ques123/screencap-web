import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	user: null as unknown,
	available: true,
	plan: { plan: "free", reason: "free" } as { plan: string; reason: string },
	rows: [] as unknown[][],
	checkoutCreate: vi.fn(),
	checkoutList: vi.fn(),
	checkoutExpire: vi.fn(),
	portalCreate: vi.fn(),
	customerCreate: vi.fn(),
	customerRetrieve: vi.fn(),
	store: vi.fn(),
	sync: vi.fn(),
}));

vi.mock("@cap/database/auth/session", () => ({
	getCurrentUser: async () => mocks.user,
}));
vi.mock("@cap/database", () => ({
	db: () => ({
		select: () => ({
			from: () => ({
				where: () => ({
					limit: () => Promise.resolve(mocks.rows.shift() ?? []),
				}),
			}),
		}),
	}),
}));
vi.mock("@cap/database/schema", () => ({
	screencapSubscriptions: {},
	users: {},
}));
vi.mock("@cap/env", () => ({
	serverEnv: () => ({ WEB_URL: "https://app.example" }),
}));
vi.mock("@/lib/screencap-plan", () => ({
	getScreencapPlan: async () => mocks.plan,
	PRO_SUBSCRIPTION_STATUSES: ["active", "trialing", "past_due"],
}));
vi.mock("@/lib/screencap-stripe", () => ({
	screencapPriceId: () => "price_from_env",
	screencapStripeAvailable: () => mocks.available,
	storeScreencapCustomerId: mocks.store,
	syncScreencapSubscription: mocks.sync,
	screencapStripe: () => ({
		customers: {
			create: mocks.customerCreate,
			retrieve: mocks.customerRetrieve,
		},
		checkout: {
			sessions: {
				create: mocks.checkoutCreate,
				list: mocks.checkoutList,
				expire: mocks.checkoutExpire,
			},
		},
		billingPortal: { sessions: { create: mocks.portalCreate } },
	}),
}));

import { POST } from "@/app/api/screencap/billing/checkout/route";

describe("screencap checkout route", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.user = { id: "user_1", email: "a@b.co" };
		mocks.available = true;
		mocks.plan = { plan: "free", reason: "free" };
		mocks.rows = [];
		mocks.customerRetrieve.mockResolvedValue({ id: "cus_1" });
		mocks.customerCreate.mockResolvedValue({ id: "cus_new" });
		mocks.checkoutCreate.mockResolvedValue({
			id: "cs_new",
			created: 1000,
			status: "open",
			url: "https://checkout.test/x",
		});
		mocks.checkoutList.mockResolvedValue({ data: [] });
		mocks.checkoutExpire.mockResolvedValue({});
		mocks.portalCreate.mockResolvedValue({ url: "https://portal.test/x" });
	});

	it("401 when not signed in", async () => {
		mocks.user = null;
		expect((await POST()).status).toBe(401);
	});

	it("503 when billing is not configured", async () => {
		mocks.available = false;
		expect((await POST()).status).toBe(503);
	});

	it("503 when the plan system is not launched", async () => {
		mocks.plan = { plan: "pro", reason: "not_launched" };
		expect((await POST()).status).toBe(503);
	});

	it("uses the env price and stores the new customer first", async () => {
		const res = await POST();
		expect(await res.json()).toEqual({ url: "https://checkout.test/x" });
		expect(mocks.store).toHaveBeenCalledWith("user_1", "cus_new");
		const args = mocks.checkoutCreate.mock.calls[0]?.[0];
		expect(args.line_items).toEqual([{ price: "price_from_env", quantity: 1 }]);
		expect(args.client_reference_id).toBe("user_1");
		expect(args.subscription_data.metadata.userId).toBe("user_1");
		expect(args.success_url).toBe(
			"https://app.example/dashboard/settings/plan?upgraded=1",
		);
	});

	it("409 for an early member or an account given Pro, and never opens checkout", async () => {
		for (const reason of ["early_member", "comp"]) {
			mocks.plan = { plan: "pro", reason };
			expect((await POST()).status).toBe(409);
		}
		expect(mocks.checkoutCreate).not.toHaveBeenCalled();
		expect(mocks.customerCreate).not.toHaveBeenCalled();
	});

	it("reuses a stored customer that Stripe still knows", async () => {
		const r = { stripeCustomerId: "cus_1", status: "canceled" };
		mocks.rows = [[r], [r]];
		await POST();
		expect(mocks.customerCreate).not.toHaveBeenCalled();
		expect(mocks.checkoutCreate.mock.calls[0]?.[0].customer).toBe("cus_1");
	});

	it("replaces a stored customer that Stripe no longer knows", async () => {
		const r = { stripeCustomerId: "cus_gone", status: "canceled" };
		mocks.rows = [[r], [r]];
		mocks.customerRetrieve.mockRejectedValue({ code: "resource_missing" });
		await POST();
		expect(mocks.store).toHaveBeenCalledWith("user_1", "cus_new");
		expect(mocks.checkoutCreate.mock.calls[0]?.[0].customer).toBe("cus_new");
	});

	it("returns a portal url when already subscribed", async () => {
		const r = {
			stripeCustomerId: "cus_1",
			stripeSubscriptionId: "sub_1",
			status: "active",
		};
		mocks.rows = [[r], [r]];
		mocks.plan = { plan: "pro", reason: "subscribed" };
		const res = await POST();
		expect(await res.json()).toEqual({ url: "https://portal.test/x" });
		expect(mocks.checkoutCreate).not.toHaveBeenCalled();
	});

	it("syncs first and sends a user whose subscription just appeared in Stripe to the portal", async () => {
		const before = { stripeCustomerId: "cus_1", status: "canceled" };
		const after = {
			stripeCustomerId: "cus_1",
			stripeSubscriptionId: "sub_1",
			status: "active",
		};
		mocks.rows = [[before], [after]];
		mocks.sync.mockImplementation(async () => {
			mocks.plan = { plan: "pro", reason: "subscribed" };
		});
		const res = await POST();
		expect(mocks.sync).toHaveBeenCalledWith("user_1");
		expect(await res.json()).toEqual({ url: "https://portal.test/x" });
		expect(mocks.checkoutCreate).not.toHaveBeenCalled();
		expect(mocks.customerCreate).not.toHaveBeenCalled();
	});

	it("does not sync for a user without a stored customer", async () => {
		await POST();
		expect(mocks.sync).not.toHaveBeenCalled();
	});

	it("409 for a forced-free account and never reaches checkout", async () => {
		mocks.plan = { plan: "free", reason: "forced_free" };
		const res = await POST();
		expect(res.status).toBe(409);
		expect(mocks.checkoutCreate).not.toHaveBeenCalled();
		expect(mocks.customerCreate).not.toHaveBeenCalled();
	});

	it("creates the customer with an idempotency key derived from the user", async () => {
		await POST();
		expect(mocks.customerCreate.mock.calls[0]?.[1]).toEqual({
			idempotencyKey: expect.stringContaining("user_1"),
		});
	});

	it("gives clicks in the same 10 minutes one shared checkout (idempotency key per user, customer and window)", async () => {
		mocks.rows = [[], []];
		await POST();
		const [params, options] = mocks.checkoutCreate.mock.calls[0] ?? [];
		expect(params).toMatchObject({ customer: "cus_new", mode: "subscription" });
		expect(String(options?.idempotencyKey)).toMatch(
			/^screencap-checkout-user_1-cus_new-\d+$/,
		);
	});

	it("expires the customer's older open checkouts, never a newer one", async () => {
		mocks.rows = [[], [{ stripeCustomerId: "cus_1" }]];
		mocks.checkoutList.mockResolvedValue({
			data: [
				{ id: "cs_old", created: 900 },
				{ id: "cs_new", created: 1000 },
				{ id: "cs_newer", created: 1100 },
			],
		});
		const res = await POST();
		expect(res.status).toBe(200);
		expect(mocks.checkoutList).toHaveBeenCalledWith(
			expect.objectContaining({ customer: "cus_1", status: "open" }),
		);
		expect(mocks.checkoutExpire).toHaveBeenCalledTimes(1);
		expect(mocks.checkoutExpire).toHaveBeenCalledWith("cs_old");
	});

	it("makes a fresh session when the shared one is no longer open", async () => {
		mocks.rows = [[], []];
		mocks.checkoutCreate
			.mockResolvedValueOnce({
				id: "cs_done",
				created: 900,
				status: "expired",
				url: null,
			})
			.mockResolvedValueOnce({
				id: "cs_fresh",
				created: 1000,
				status: "open",
				url: "https://checkout.test/fresh",
			});
		const res = await POST();
		expect(await res.json()).toEqual({ url: "https://checkout.test/fresh" });
		expect(mocks.checkoutCreate).toHaveBeenCalledTimes(2);
		const k1 = String(mocks.checkoutCreate.mock.calls[0]?.[1]?.idempotencyKey);
		const k2 = String(mocks.checkoutCreate.mock.calls[1]?.[1]?.idempotencyKey);
		expect(k2).not.toBe(k1);
	});

	it("still returns the checkout when listing or expiring old ones fails", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		mocks.rows = [[], []];
		mocks.checkoutList.mockRejectedValue(new Error("no permission"));
		const res = await POST();
		expect(await res.json()).toEqual({ url: "https://checkout.test/x" });
	});
});
