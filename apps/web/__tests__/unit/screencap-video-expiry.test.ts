import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	plan: vi.fn(),
	soon: [{ n: 0 }] as { n: number }[],
	archived: new Map<string, number>(),
	dbCalls: 0,
}));

vi.mock("server-only", () => ({}));
vi.mock("@cap/database", () => ({
	db: () => {
		mocks.dbCalls++;
		return {
			select: () => ({
				from: () => ({ where: () => Promise.resolve(mocks.soon) }),
			}),
		};
	},
}));
vi.mock("@cap/database/schema", () => ({
	videos: { ownerId: "ownerId", id: "id", createdAt: "createdAt" },
}));
vi.mock("drizzle-orm", () => ({
	and: () => ({}),
	count: () => ({}),
	eq: () => ({}),
	lt: () => ({}),
	ne: () => ({}),
}));
vi.mock("@/lib/screencap-plan", () => ({ getScreencapPlan: mocks.plan }));
vi.mock("@/lib/screencap-archive", () => ({
	countArchivedVideosForUsers: async () => mocks.archived,
}));

import {
	getOwnerExpiryCard,
	ownerExpiryCardText,
} from "@/lib/screencap-video-expiry";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 16, 12);
const recorded = (daysAgo: number) => new Date(NOW - daysAgo * DAY);

describe("ownerExpiryCardText", () => {
	it("names the expiry day for a fresh video", () => {
		const t = ownerExpiryCardText({
			videoCreatedAt: recorded(7),
			retentionDays: 14,
			othersExpiringSoon: 0,
			expired: 0,
			now: NOW,
		});
		expect(t.lead).toBe("This video expires on 23 December.");
		expect(t.others).toBeNull();
		expect(t.urgent).toBe(false);
	});

	it("turns urgent within a day, and today once due", () => {
		expect(
			ownerExpiryCardText({
				videoCreatedAt: recorded(13.5),
				retentionDays: 14,
				othersExpiringSoon: 0,
				expired: 0,
				now: NOW,
			}),
		).toMatchObject({ lead: "This video expires within a day.", urgent: true });
		expect(
			ownerExpiryCardText({
				videoCreatedAt: recorded(14.2),
				retentionDays: 14,
				othersExpiringSoon: 0,
				expired: 0,
				now: NOW,
			}).lead,
		).toBe("This video expires today.");
	});

	it("counts other videos expiring soon and those already expired, with correct grammar", () => {
		const base = { videoCreatedAt: recorded(3), retentionDays: 14, now: NOW };
		expect(
			ownerExpiryCardText({ ...base, othersExpiringSoon: 3, expired: 2 })
				.others,
		).toBe("3 of your other videos expire within a day, and 2 have expired.");
		expect(
			ownerExpiryCardText({ ...base, othersExpiringSoon: 1, expired: 0 })
				.others,
		).toBe("1 of your other videos expires within a day.");
		expect(
			ownerExpiryCardText({ ...base, othersExpiringSoon: 0, expired: 1 })
				.others,
		).toBe("1 of your videos has expired.");
		expect(
			ownerExpiryCardText({ ...base, othersExpiringSoon: 0, expired: 4 })
				.others,
		).toBe("4 of your videos have expired.");
	});

	it("never says deleted or hints that expired videos come back", () => {
		const t = ownerExpiryCardText({
			videoCreatedAt: recorded(13.5),
			retentionDays: 14,
			othersExpiringSoon: 2,
			expired: 5,
			now: NOW,
		});
		const text = `${t.lead} ${t.others}`;
		for (const re of [
			/delet/i,
			/restor/i,
			/come[s]? back/i,
			/works? again/i,
			/archiv/i,
			/—/,
		])
			expect(text).not.toMatch(re);
	});
});

describe("getOwnerExpiryCard", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.dbCalls = 0;
		mocks.soon = [{ n: 0 }];
		mocks.archived = new Map();
	});

	const input = {
		ownerId: "owner_1",
		videoId: "vid_1",
		videoCreatedAt: new Date(Date.now() - 7 * DAY),
	};

	it("shows nothing, and asks nothing, for a viewer who is not the owner", async () => {
		expect(
			await getOwnerExpiryCard({ ...input, viewerId: "someone_else" }),
		).toBeNull();
		expect(await getOwnerExpiryCard({ ...input, viewerId: null })).toBeNull();
		expect(mocks.plan).not.toHaveBeenCalled();
		expect(mocks.dbCalls).toBe(0);
	});

	it("shows nothing to an owner on any kind of Pro, or before launch", async () => {
		for (const plan of [
			{ plan: "pro", reason: "subscribed" },
			{ plan: "pro", reason: "early_member" },
			{ plan: "pro", reason: "comp" },
			{ plan: "pro", reason: "not_launched" },
		]) {
			mocks.plan.mockResolvedValueOnce({ ...plan, retentionDays: 14 });
			expect(
				await getOwnerExpiryCard({ ...input, viewerId: "owner_1" }),
			).toBeNull();
		}
		expect(mocks.dbCalls).toBe(0);
	});

	it("builds the card for an owner on Free", async () => {
		mocks.plan.mockResolvedValue({
			plan: "free",
			reason: "free",
			retentionDays: 14,
		});
		mocks.soon = [{ n: 3 }];
		mocks.archived = new Map([["owner_1", 2]]);
		const card = await getOwnerExpiryCard({ ...input, viewerId: "owner_1" });
		expect(card?.others).toBe(
			"3 of your other videos expire within a day, and 2 have expired.",
		);
		expect(card?.lead).toMatch(/^This video expires on \d+ \w+\.$/);
	});

	it("never breaks the page: a failed lookup shows nothing", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		mocks.plan.mockRejectedValue(new Error("db down"));
		expect(
			await getOwnerExpiryCard({ ...input, viewerId: "owner_1" }),
		).toBeNull();
	});
});
