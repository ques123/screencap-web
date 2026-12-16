import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	constructEvent: vi.fn(),
	retrieveSubscription: vi.fn(),
	retrieveCustomer: vi.fn(),
	sync: vi.fn(),
	store: vi.fn(),
	rows: [] as unknown[][],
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
	serverEnv: () => ({ SCREENCAP_STRIPE_WEBHOOK_SECRET: "whsec_test" }),
}));
vi.mock("@/lib/screencap-stripe", () => ({
	screencapPriceId: () => "price_ours",
	screencapStripeAvailable: () => true,
	screencapStripe: () => ({
		webhooks: { constructEvent: mocks.constructEvent },
		subscriptions: { retrieve: mocks.retrieveSubscription },
		customers: { retrieve: mocks.retrieveCustomer },
	}),
	storeScreencapCustomerId: mocks.store,
	syncScreencapSubscription: mocks.sync,
}));

import { POST } from "@/app/api/webhooks/screencap-stripe/route";

function req(signature: string | null = "sig") {
	return new Request("http://localhost/api/webhooks/screencap-stripe", {
		method: "POST",
		body: "{}",
		headers: signature ? { "stripe-signature": signature } : {},
	});
}

function subEvent(type: string, price: string, metadata: object = {}) {
	return {
		id: "evt_1",
		type,
		data: {
			object: {
				id: "sub_1",
				customer: "cus_1",
				metadata,
				items: { data: [{ price: { id: price } }] },
			},
		},
	};
}

describe("screencap stripe webhook", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.rows = [];
	});

	it("rejects a missing signature", async () => {
		const res = await POST(req(null));
		expect(res.status).toBe(400);
	});

	it("rejects a bad signature", async () => {
		mocks.constructEvent.mockImplementation(() => {
			throw new Error("bad");
		});
		const res = await POST(req());
		expect(res.status).toBe(400);
		expect(mocks.sync).not.toHaveBeenCalled();
	});

	it("returns 200 for unhandled events", async () => {
		mocks.constructEvent.mockReturnValue({ id: "e", type: "charge.updated" });
		const res = await POST(req());
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ received: true });
		expect(mocks.sync).not.toHaveBeenCalled();
	});

	it("maps a created subscription to its user and syncs", async () => {
		mocks.constructEvent.mockReturnValue(
			subEvent("customer.subscription.created", "price_ours", {
				userId: "user_1",
			}),
		);
		mocks.rows = [[{ id: "user_1" }]];
		const res = await POST(req());
		expect(res.status).toBe(200);
		expect(mocks.store).toHaveBeenCalledWith("user_1", "cus_1");
		expect(mocks.sync).toHaveBeenCalledWith("user_1", expect.anything());
	});

	it("ignores a subscription with a different price", async () => {
		mocks.constructEvent.mockReturnValue(
			subEvent("customer.subscription.updated", "price_other", {
				userId: "user_1",
			}),
		);
		const res = await POST(req());
		expect(res.status).toBe(200);
		expect(mocks.sync).not.toHaveBeenCalled();
	});

	it("returns 500 when processing fails so Stripe retries", async () => {
		mocks.constructEvent.mockReturnValue(
			subEvent("customer.subscription.updated", "price_ours", {
				userId: "user_1",
			}),
		);
		mocks.rows = [[{ id: "user_1" }]];
		mocks.sync.mockRejectedValueOnce(new Error("boom"));
		const res = await POST(req());
		expect(res.status).toBe(500);
	});

	it("does not overwrite the stored customer from a stale event", async () => {
		mocks.constructEvent.mockReturnValue(
			subEvent("customer.subscription.deleted", "price_ours", {
				userId: "user_1",
			}),
		);
		// user row, then the stored customer (a different one from the event's cus_1)
		mocks.rows = [[{ id: "user_1" }], [{ customerId: "cus_current" }]];
		const res = await POST(req());
		expect(res.status).toBe(200);
		expect(mocks.store).not.toHaveBeenCalled();
		expect(mocks.sync).toHaveBeenCalledWith("user_1", expect.anything());
	});

	it("stores the event's customer when the subscription is live", async () => {
		const ev = subEvent("customer.subscription.updated", "price_ours", {
			userId: "user_1",
		});
		(ev.data.object as { status?: string }).status = "active";
		mocks.constructEvent.mockReturnValue(ev);
		mocks.rows = [[{ id: "user_1" }], [{ customerId: "cus_current" }]];
		await POST(req());
		expect(mocks.store).toHaveBeenCalledWith("user_1", "cus_1");
	});
});
