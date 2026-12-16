import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	rows: [] as unknown[][],
	clear: vi.fn(),
	restore: vi.fn(),
	customersDel: vi.fn(),
	subsCancel: vi.fn(),
	subsUpdate: vi.fn(),
	deletes: [] as string[],
}));

function chain(): unknown {
	const p: Record<string, unknown> = {};
	const proxy: unknown = new Proxy(p, {
		get(_t, prop) {
			if (prop === "then") {
				const rows = mocks.rows.shift() ?? [];
				return (res: (v: unknown) => void) => res(rows);
			}
			return () => proxy;
		},
	});
	return proxy;
}

vi.mock("server-only", () => ({}));
vi.mock("@cap/database", () => {
	const handle = {
		select: () => chain(),
		insert: () => chain(),
		update: () => chain(),
		delete: () => chain(),
		transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(handle),
	};
	return { db: () => handle };
});
vi.mock("@cap/database/schema", () => {
	const table = () =>
		new Proxy({}, { get: (_t, k) => ({ col: String(k) }) }) as object;
	return {
		agentApiKeys: table(),
		authApiKeys: table(),
		mcpOAuthTokens: table(),
		screencapArchivedVideos: table(),
		screencapRemovedVideos: table(),
		screencapSubscriptions: table(),
		screencapUserAdmin: table(),
		users: table(),
		videos: table(),
	};
});
vi.mock("drizzle-orm", () => ({
	and: () => ({}),
	desc: () => ({}),
	eq: () => ({}),
	isNull: () => ({}),
	like: () => ({}),
	or: () => ({}),
	sql: Object.assign(() => ({ mapWith: () => ({}) }), {}),
}));
vi.mock("@/lib/screencap-archive", () => ({
	clearExpiryWarningsForUser: mocks.clear,
	countArchivedVideosForUsers: vi.fn(),
	restoreArchivedVideosForUser: mocks.restore,
}));
vi.mock("@/lib/screencap-plan", () => ({
	getScreencapPlansForUsers: vi.fn(),
	PRO_SUBSCRIPTION_STATUSES: ["active", "trialing", "past_due"],
}));
vi.mock("@/lib/screencap-stripe", () => ({
	screencapStripeAvailable: () => true,
	screencapStripe: () => ({
		customers: { del: mocks.customersDel },
		subscriptions: { cancel: mocks.subsCancel, update: mocks.subsUpdate },
	}),
}));
vi.mock("@/lib/screencap-admin/access", () => ({ isAdminEmail: () => false }));
vi.mock("@/lib/screencap-admin/audit", () => ({
	logAdminAction: vi.fn(),
	telegramAlert: vi.fn(),
}));
vi.mock("@/lib/screencap-admin/clients", () => ({
	appsForUsers: vi.fn(),
	getUserClients: vi.fn(),
}));
vi.mock("@/lib/screencap-admin/notices", () => ({
	sendRemovalNotice: vi.fn(),
}));
vi.mock("@/lib/screencap-admin/recordings", () => ({
	listRecordings: vi.fn(),
	removeRecordingInternal: vi.fn(),
}));
vi.mock("@/lib/screencap-admin/settings", () => ({ getSettings: vi.fn() }));
vi.mock("@/lib/screencap-admin/sources", () => ({
	sourceForUser: vi.fn(),
	sourcesForUsers: vi.fn(),
	getUserSource: vi.fn(),
}));

import {
	blockUser,
	deleteAccount,
	setProOverride,
} from "@/lib/screencap-admin/users";

describe("admin plan changes and account deletion", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.rows = [];
		mocks.restore.mockResolvedValue({ restored: 0, failed: 0 });
		vi.spyOn(console, "error").mockImplementation(() => {});
	});

	it("clears expiry warnings when an override is set to pro", async () => {
		mocks.rows = [[{ id: "u1", email: "a@b.co" }]];
		const r = await setProOverride("u1", "pro", "admin@x.co");
		expect(r.ok).toBe(true);
		expect(mocks.clear).toHaveBeenCalledWith("u1");
	});

	it("deleteAccount deletes the Stripe customer and the user's warnings", async () => {
		mocks.rows = [
			[{ id: "u1", email: "a@b.co" }], // findUser
			[], // owned videos
			[], // archived rows
			[
				{
					stripeCustomerId: "cus_1",
					stripeSubscriptionId: "sub_1",
				},
			], // subscription row
		];
		await deleteAccount("u1", { adminEmail: "admin@x.co" } as never);
		expect(mocks.subsCancel).toHaveBeenCalledWith("sub_1");
		expect(mocks.customersDel).toHaveBeenCalledWith("cus_1");
		expect(mocks.clear).toHaveBeenCalledWith("u1");
	});

	it("deleteAccount carries on when deleting the Stripe customer fails", async () => {
		mocks.customersDel.mockRejectedValue(new Error("nope"));
		mocks.rows = [
			[{ id: "u1", email: "a@b.co" }],
			[],
			[],
			[{ stripeCustomerId: "cus_1", stripeSubscriptionId: null }],
		];
		await deleteAccount("u1", { adminEmail: "admin@x.co" } as never);
		expect(mocks.clear).toHaveBeenCalledWith("u1");
	});

	const paying = {
		stripeSubscriptionId: "sub_1",
		status: "active",
		cancelAtPeriodEnd: false,
	};

	it("refuses to give Pro or force Free while the user's paid subscription renews", async () => {
		for (const override of ["pro", "free"] as const) {
			mocks.rows = [[{ id: "u1", email: "a@b.co" }], [paying]];
			const r = await setProOverride("u1", override, "admin@x.co");
			expect(r.ok).toBe(false);
			expect(String((r as { error?: string }).error)).toContain("pays for Pro");
		}
		expect(mocks.restore).not.toHaveBeenCalled();
	});

	it("allows the change once the subscription is set to end", async () => {
		mocks.rows = [
			[{ id: "u1", email: "a@b.co" }],
			[{ ...paying, cancelAtPeriodEnd: true }],
		];
		const r = await setProOverride("u1", "free", "admin@x.co");
		expect(r.ok).toBe(true);
	});

	it("allows going back to automatic even while paying", async () => {
		mocks.rows = [[{ id: "u1", email: "a@b.co" }]];
		const r = await setProOverride("u1", null, "admin@x.co");
		expect(r.ok).toBe(true);
	});

	// Block = find the user, then six writes inside the transaction, then the subscription lookup.
	const blockRows = (sub: unknown[]) => [
		[{ id: "u1", email: "a@b.co" }],
		[],
		[],
		[],
		[],
		[],
		[],
		sub,
		[],
	];

	it("blocking a paying user stops their subscription from renewing", async () => {
		mocks.rows = blockRows([paying]);
		mocks.subsUpdate.mockResolvedValue({});
		const r = await blockUser("u1", {
			adminEmail: "admin@x.co",
			reason: "AUP 3",
		});
		expect(r.ok).toBe(true);
		expect(mocks.subsUpdate).toHaveBeenCalledWith("sub_1", {
			cancel_at_period_end: true,
		});
		expect(mocks.subsCancel).not.toHaveBeenCalled();
		expect(String((r as { message?: string }).message)).toContain(
			"will not renew",
		);
	});

	it("blocking still succeeds, and says so, when Stripe refuses", async () => {
		mocks.rows = blockRows([paying]);
		mocks.subsUpdate.mockRejectedValue(new Error("stripe down"));
		const r = await blockUser("u1", { adminEmail: "admin@x.co" });
		expect(r.ok).toBe(true);
		expect(String((r as { message?: string }).message)).toContain(
			"could NOT be stopped",
		);
	});

	it("blocking a user who does not pay touches nothing in Stripe", async () => {
		mocks.rows = blockRows([]);
		const r = await blockUser("u1", { adminEmail: "admin@x.co" });
		expect(r.ok).toBe(true);
		expect(mocks.subsUpdate).not.toHaveBeenCalled();
		expect(String((r as { message?: string }).message)).not.toContain(
			"subscription",
		);
	});
});
