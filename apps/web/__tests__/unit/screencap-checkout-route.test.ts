import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	user: null as unknown,
	available: true,
	plan: { reason: "free" } as { reason: string },
	rows: [] as unknown[][],
	checkoutCreate: vi.fn(),
	portalCreate: vi.fn(),
	customerCreate: vi.fn(),
	store: vi.fn(),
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
	screencapStripe: () => ({
		customers: { create: mocks.customerCreate },
		checkout: { sessions: { create: mocks.checkoutCreate } },
		billingPortal: { sessions: { create: mocks.portalCreate } },
	}),
}));

import { POST } from "@/app/api/screencap/billing/checkout/route";

describe("screencap checkout route", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.user = { id: "user_1", email: "a@b.co" };
		mocks.available = true;
		mocks.plan = { reason: "free" };
		mocks.rows = [];
		mocks.customerCreate.mockResolvedValue({ id: "cus_new" });
		mocks.checkoutCreate.mockResolvedValue({ url: "https://checkout.test/x" });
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
		mocks.plan = { reason: "not_launched" };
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

	it("returns a portal url when already subscribed", async () => {
		mocks.rows = [
			[
				{
					stripeCustomerId: "cus_1",
					stripeSubscriptionId: "sub_1",
					status: "active",
				},
			],
		];
		const res = await POST();
		expect(await res.json()).toEqual({ url: "https://portal.test/x" });
		expect(mocks.checkoutCreate).not.toHaveBeenCalled();
	});
});
