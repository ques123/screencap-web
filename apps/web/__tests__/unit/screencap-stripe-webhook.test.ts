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
		// By default Stripe's current copy equals the event's copy.
		mocks.retrieveSubscription.mockImplementation(
			async () => mocks.constructEvent.mock.results.at(-1)?.value?.data?.object,
		);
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

	const missing = () =>
		Object.assign(new Error("No such subscription"), {
			code: "resource_missing",
		});

	it("a replayed old checkout never moves a paying user to the old customer", async () => {
		// Old checkout for user_1 on cus_old; that subscription has since ended. user_1 now pays on cus_current.
		mocks.constructEvent.mockReturnValue({
			id: "evt_old",
			type: "checkout.session.completed",
			data: {
				object: {
					mode: "subscription",
					customer: "cus_old",
					client_reference_id: "user_1",
					subscription: "sub_old",
				},
			},
		});
		mocks.retrieveSubscription.mockResolvedValue({
			id: "sub_old",
			customer: "cus_old",
			status: "canceled",
			metadata: { userId: "user_1" },
			items: { data: [{ price: { id: "price_ours" } }] },
		});
		mocks.rows = [[{ id: "user_1" }], [{ customerId: "cus_current" }]];
		const res = await POST(req());
		expect(res.status).toBe(200);
		expect(mocks.store).not.toHaveBeenCalled();
		// The sync still runs, on the stored (current) customer, so the user stays Pro.
		expect(mocks.sync).toHaveBeenCalledWith("user_1", expect.anything());
	});

	it("a genuine new checkout stores its customer (its subscription is live)", async () => {
		mocks.constructEvent.mockReturnValue({
			id: "evt_new",
			type: "checkout.session.completed",
			data: {
				object: {
					mode: "subscription",
					customer: "cus_new",
					client_reference_id: "user_1",
					subscription: "sub_new",
				},
			},
		});
		mocks.retrieveSubscription.mockResolvedValue({
			id: "sub_new",
			customer: "cus_new",
			status: "active",
			metadata: { userId: "user_1" },
			items: { data: [{ price: { id: "price_ours" } }] },
		});
		mocks.rows = [[{ id: "user_1" }], [{ customerId: "cus_replaced" }]];
		await POST(req());
		expect(mocks.store).toHaveBeenCalledWith("user_1", "cus_new");
	});

	it("judges a replayed subscription event by Stripe's current state, not the event's", async () => {
		const ev = subEvent("customer.subscription.updated", "price_ours", {
			userId: "user_1",
		});
		(ev.data.object as { status?: string }).status = "active"; // stale copy in the event
		mocks.constructEvent.mockReturnValue(ev);
		mocks.retrieveSubscription.mockResolvedValue({
			...ev.data.object,
			status: "canceled", // what Stripe says now
		});
		mocks.rows = [[{ id: "user_1" }], [{ customerId: "cus_current" }]];
		const res = await POST(req());
		expect(res.status).toBe(200);
		expect(mocks.store).not.toHaveBeenCalled();
	});

	it("acknowledges an event for a subscription Stripe does not know, without retry", async () => {
		mocks.constructEvent.mockReturnValue(
			subEvent("customer.subscription.updated", "price_ours", {
				userId: "user_1",
			}),
		);
		mocks.retrieveSubscription.mockRejectedValue(missing());
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const res = await POST(req());
		expect(res.status).toBe(200);
		expect(mocks.sync).not.toHaveBeenCalled();
		expect(mocks.store).not.toHaveBeenCalled();
	});

	it("acknowledges a placeholder checkout whose subscription does not exist", async () => {
		mocks.constructEvent.mockReturnValue({
			id: "evt_test",
			type: "checkout.session.completed",
			data: {
				object: {
					mode: "subscription",
					customer: "cus_00000000000000",
					client_reference_id: null,
					subscription: "sub_00000000000000",
				},
			},
		});
		mocks.retrieveSubscription.mockRejectedValue(missing());
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const res = await POST(req());
		expect(res.status).toBe(200);
		expect(mocks.sync).not.toHaveBeenCalled();
	});

	it("acknowledges malformed events instead of failing", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});
		const shapes = [
			{ id: "e1", type: "customer.subscription.updated", data: {} },
			{ id: "e2", type: "customer.subscription.updated", data: { object: {} } },
			{
				id: "e3",
				type: "customer.subscription.updated",
				data: { object: { id: "sub_x", customer: { no: "id" } } },
			},
			{ id: "e4", type: "invoice.paid", data: { object: { customer: null } } },
		];
		for (const ev of shapes) {
			mocks.constructEvent.mockReturnValue(ev);
			mocks.retrieveSubscription.mockResolvedValue({ id: "sub_x" }); // no items
			const res = await POST(req());
			expect(res.status).toBe(200);
		}
		expect(mocks.sync).not.toHaveBeenCalled();
	});

	it("acknowledges an unknown customer when looking up the user", async () => {
		mocks.constructEvent.mockReturnValue({
			id: "e5",
			type: "invoice.paid",
			data: { object: { customer: "cus_gone", subscription: null } },
		});
		mocks.retrieveCustomer.mockRejectedValue(
			Object.assign(new Error("No such customer"), {
				code: "resource_missing",
			}),
		);
		vi.spyOn(console, "warn").mockImplementation(() => {});
		mocks.rows = [[]];
		const res = await POST(req());
		expect(res.status).toBe(200);
		expect(mocks.sync).not.toHaveBeenCalled();
	});

	it("still returns 500 on a real Stripe outage so Stripe retries", async () => {
		mocks.constructEvent.mockReturnValue(
			subEvent("customer.subscription.updated", "price_ours", {
				userId: "user_1",
			}),
		);
		mocks.retrieveSubscription.mockRejectedValue(
			Object.assign(new Error("api down"), { type: "StripeAPIError" }),
		);
		vi.spyOn(console, "error").mockImplementation(() => {});
		const res = await POST(req());
		expect(res.status).toBe(500);
	});

	it("returns 500, not processed, when storing the customer fails", async () => {
		mocks.constructEvent.mockReturnValue(
			subEvent("customer.subscription.created", "price_ours", {
				userId: "user_1",
			}),
		);
		mocks.rows = [[{ id: "user_1" }], []];
		mocks.store.mockRejectedValueOnce(new Error("db down"));
		vi.spyOn(console, "error").mockImplementation(() => {});
		const res = await POST(req());
		expect(res.status).toBe(500);
		expect(mocks.sync).not.toHaveBeenCalled();
	});

	it("returns 500 when looking up the customer fails for any reason other than not found", async () => {
		mocks.constructEvent.mockReturnValue({
			id: "e6",
			type: "invoice.paid",
			data: { object: { customer: "cus_1", subscription: null } },
		});
		mocks.retrieveCustomer.mockRejectedValue(
			Object.assign(new Error("rate limited"), { code: "rate_limit" }),
		);
		vi.spyOn(console, "error").mockImplementation(() => {});
		const res = await POST(req());
		expect(res.status).toBe(500);
	});

	it("still maps a genuine event whose customer was deleted, through the stored customer", async () => {
		mocks.constructEvent.mockReturnValue({
			id: "e7",
			type: "invoice.payment_failed",
			data: { object: { customer: "cus_1", subscription: null } },
		});
		mocks.retrieveCustomer.mockRejectedValue(
			Object.assign(new Error("No such customer"), {
				code: "resource_missing",
			}),
		);
		// customer lookup in our table finds user_1, then the user row, then the stored customer
		mocks.rows = [
			[{ userId: "user_1" }],
			[{ id: "user_1" }],
			[{ customerId: "cus_1" }],
		];
		const res = await POST(req());
		expect(res.status).toBe(200);
		expect(mocks.sync).toHaveBeenCalledWith("user_1", expect.anything());
	});
});
