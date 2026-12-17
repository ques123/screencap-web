import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@cap/database", () => ({ db: () => ({}) }));
vi.mock("@cap/database/schema", () => ({
	screencapArchivedVideos: {},
	screencapExpiryWarnings: {},
	users: {},
	videos: {},
}));
vi.mock("@cap/database/screencap-settings", () => ({ getSettings: vi.fn() }));
vi.mock("@/lib/screencap-archive", () => ({
	archiveVideo: vi.fn(),
	restoreArchivedVideosForUser: vi.fn(),
}));
vi.mock("@/lib/screencap-expiry-emails", () => ({
	sendExpiryWarningEmail: vi.fn(),
}));
vi.mock("@/lib/screencap-plan", () => ({ getScreencapPlansForUsers: vi.fn() }));

import {
	type ExpiryDeps,
	type ExpiryVideoRow,
	runExpiry,
} from "@/lib/screencap-expiry";

const DAY = 24 * 3600 * 1000;
const HOUR = 3600 * 1000;
const NOW = new Date("2027-01-20T00:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);

type Warning = { videoId: string; userId: string; emailed: boolean };

function setup(opts: {
	videos: ExpiryVideoRow[];
	plans?: Record<string, "pro" | "free">;
	emails?: Record<string, string | null>;
	launched?: boolean;
	sendOk?: boolean;
	archiveResults?: Record<string, { ok: boolean; reason?: string } | "throw">;
	archivedOwners?: string[];
	orphans?: string[];
	listCalls?: { archivable: number[]; warnable: number[] };
}) {
	const restoredFor: string[] = [];
	const warnings: Warning[] = [];
	const archived: string[] = [];
	const sent: { to: string; ids: string[] }[] = [];
	const cleared: string[][] = [];
	const deps: ExpiryDeps = {
		getSettings: async () => ({
			proLaunchAt: opts.launched === false ? null : "2027-01-01T00:00:00Z",
			freeRetentionDays: 14,
		}),
		getPlans: async (ids) =>
			new Map(
				ids.map((id) => [
					id,
					{ plan: (opts.plans?.[id] ?? "free") as "pro" | "free" },
				]),
			),
		archiveVideo: vi.fn(async (id: string) => {
			const r = opts.archiveResults?.[id];
			if (r === "throw") throw new Error("boom");
			if (r) return r;
			archived.push(id);
			return { ok: true };
		}),
		sendWarningEmail: vi.fn(
			async (i: Parameters<ExpiryDeps["sendWarningEmail"]>[0]) => {
				sent.push({ to: i.to, ids: i.videos.map((v: { id: string }) => v.id) });
				return opts.sendOk !== false;
			},
		),
		listOwnersWithVideosBefore: async (before) => [
			...new Set(
				opts.videos
					.filter((v: ExpiryVideoRow) => v.createdAt < before)
					.map((v: ExpiryVideoRow) => v.ownerId),
			),
		],
		clearWarnings: vi.fn(async (ids, dry) => {
			if (!dry) cleared.push(ids);
			return ids.length;
		}),
		listArchivedOwners: async () => opts.archivedOwners ?? [],
		restoreForUser: vi.fn(async (id: string) => {
			restoredFor.push(id);
			return { restored: 2, failed: 0 };
		}),
		listArchivable: async (owners, createdBefore, warnedBefore, limit) => {
			opts.listCalls?.archivable.push(limit);
			return opts.videos
				.filter(
					(v) =>
						owners.includes(v.ownerId) &&
						v.createdAt < createdBefore &&
						v.warnedAt &&
						v.warnedAt <= warnedBefore,
				)
				.slice(0, limit);
		},
		listWarnable: async (owners, createdBefore, limit) => {
			opts.listCalls?.warnable.push(limit);
			return opts.videos
				.filter(
					(v) =>
						owners.includes(v.ownerId) &&
						v.createdAt < createdBefore &&
						!v.warnedAt,
				)
				.slice(0, limit);
		},
		getOwnerEmails: async (ids) =>
			new Map(
				ids
					.filter((id) => !opts.orphans?.includes(id))
					.map((id) => [
						id,
						opts.emails && id in opts.emails
							? (opts.emails[id] as string | null)
							: `${id}@example.com`,
					]),
			),
		insertWarnings: vi.fn(async (rows) => {
			warnings.push(...rows);
		}),
	};
	return { deps, warnings, archived, sent, cleared, restoredFor };
}

const vid = (
	id: string,
	ownerId: string,
	ageDays: number,
	warnedHoursAgo: number | null = null,
): ExpiryVideoRow => ({
	videoId: id,
	ownerId,
	name: `Video ${id}`,
	createdAt: ago(ageDays * DAY),
	warnedAt: warnedHoursAgo === null ? null : ago(warnedHoursAgo * HOUR),
});

describe("runExpiry", () => {
	beforeEach(() => vi.clearAllMocks());

	it("does nothing when the plan system is not launched", async () => {
		const s = setup({ launched: false, videos: [vid("a", "u1", 30)] });
		const r = await runExpiry({ now: NOW }, s.deps);
		expect(r.launched).toBe(false);
		expect(r).toMatchObject({ archived: 0, warnedVideos: 0, emailsSent: 0 });
		expect(s.sent).toEqual([]);
		expect(s.warnings).toEqual([]);
		expect(s.deps.archiveVideo).not.toHaveBeenCalled();
	});

	it("skips Pro owners and clears their warnings", async () => {
		const s = setup({
			plans: { pro1: "pro" },
			videos: [vid("a", "pro1", 30, 48)],
		});
		const r = await runExpiry({ now: NOW }, s.deps);
		expect(r.clearedWarnings).toBe(1);
		expect(s.cleared).toEqual([["pro1"]]);
		expect(r.archived).toBe(0);
		expect(s.sent).toEqual([]);
	});

	it("warns first and archives only on a later run once the warning is 20h old", async () => {
		const day1 = setup({ videos: [vid("a", "u1", 13.5)] });
		const r1 = await runExpiry({ now: NOW }, day1.deps);
		expect(r1).toMatchObject({ warnedVideos: 1, emailsSent: 1, archived: 0 });
		expect(day1.warnings).toEqual([
			{ videoId: "a", userId: "u1", emailed: true },
		]);

		const tooSoon = setup({ videos: [vid("a", "u1", 14.2, 19)] });
		expect((await runExpiry({ now: NOW }, tooSoon.deps)).archived).toBe(0);

		const next = setup({ videos: [vid("a", "u1", 14.5, 24)] });
		const r2 = await runExpiry({ now: NOW }, next.deps);
		expect(r2.archived).toBe(1);
		expect(next.archived).toEqual(["a"]);
		expect(next.sent).toEqual([]);
	});

	it("warns, not archives, a video past retention that was never warned", async () => {
		const s = setup({ videos: [vid("a", "u1", 40)] });
		const r = await runExpiry({ now: NOW }, s.deps);
		expect(r.archived).toBe(0);
		expect(r.warnedVideos).toBe(1);
		expect(s.archived).toEqual([]);
	});

	it("sends one email per owner listing all their videos", async () => {
		const s = setup({
			videos: [vid("a", "u1", 13.5), vid("b", "u1", 13.8), vid("c", "u2", 14)],
		});
		const r = await runExpiry({ now: NOW }, s.deps);
		expect(r.emailsSent).toBe(2);
		expect(s.sent.find((x) => x.to === "u1@example.com")?.ids).toEqual([
			"a",
			"b",
		]);
	});

	it("passes each video's createdAt and the retention days to the email", async () => {
		const s = setup({
			videos: [vid("a", "u1", 13.5), vid("b", "u1", 13.8)],
		});
		await runExpiry({ now: NOW }, s.deps);
		expect(s.deps.sendWarningEmail).toHaveBeenCalledWith({
			to: "u1@example.com",
			videos: [
				{
					id: "a",
					name: "Video a",
					createdAt: ago(13.5 * DAY),
					encrypted: false,
				},
				{
					id: "b",
					name: "Video b",
					createdAt: ago(13.8 * DAY),
					encrypted: false,
				},
			],
			retentionDays: 14,
			sentAt: NOW,
		});
	});

	it("records no warning when the email fails", async () => {
		const s = setup({ sendOk: false, videos: [vid("a", "u1", 13.5)] });
		const r = await runExpiry({ now: NOW }, s.deps);
		expect(r.emailFailures).toBe(1);
		expect(r.warnedVideos).toBe(0);
		expect(s.warnings).toEqual([]);
	});

	it("still records a warning when the owner has no usable email", async () => {
		const s = setup({
			emails: { u1: null },
			videos: [vid("a", "u1", 13.5)],
		});
		const r = await runExpiry({ now: NOW }, s.deps);
		expect(r.emailsSent).toBe(0);
		expect(s.sent).toEqual([]);
		expect(s.warnings).toEqual([
			{ videoId: "a", userId: "u1", emailed: false },
		]);
	});

	it("writes and sends nothing on a dry run", async () => {
		const s = setup({
			plans: { pro1: "pro" },
			videos: [
				vid("a", "u1", 13.5),
				vid("b", "u2", 15, 30),
				vid("c", "pro1", 30, 40),
			],
		});
		const r = await runExpiry({ now: NOW, dryRun: true }, s.deps);
		expect(r).toMatchObject({
			dryRun: true,
			archived: 1,
			warnedVideos: 1,
			emailsSent: 1,
			clearedWarnings: 1,
		});
		expect(s.sent).toEqual([]);
		expect(s.warnings).toEqual([]);
		expect(s.archived).toEqual([]);
		expect(s.cleared).toEqual([]);
		expect(s.deps.archiveVideo).not.toHaveBeenCalled();
	});

	it("keeps going when one archive fails or is skipped", async () => {
		const s = setup({
			archiveResults: {
				a: "throw",
				b: { ok: false, reason: "upload_in_progress" },
			},
			videos: [
				vid("a", "u1", 20, 30),
				vid("b", "u1", 19, 30),
				vid("c", "u1", 18, 30),
			],
		});
		const r = await runExpiry({ now: NOW }, s.deps);
		expect(r.archived).toBe(1);
		expect(r.archiveSkipped).toBe(2);
		expect(s.archived).toEqual(["c"]);
		expect(r.errors).toHaveLength(1);
	});

	it("measures from createdAt: a video younger than 13 days is left alone", async () => {
		const s = setup({ videos: [vid("a", "u1", 12.9)] });
		const r = await runExpiry({ now: NOW }, s.deps);
		expect(r).toMatchObject({ archived: 0, warnedVideos: 0, emailsSent: 0 });
	});

	it("bounds work with maxVideos", async () => {
		const s = setup({
			videos: [vid("a", "u1", 20), vid("b", "u1", 19), vid("c", "u1", 18)],
		});
		const r = await runExpiry({ now: NOW, maxVideos: 2 }, s.deps);
		expect(r.warnedVideos).toBe(2);
	});

	it("restores archived videos of Pro owners first, also when the plan system is off", async () => {
		const s = setup({
			launched: false,
			archivedOwners: ["p1", "f1"],
			plans: { p1: "pro", f1: "free" },
			videos: [],
		});
		const r = await runExpiry({ now: NOW }, s.deps);
		expect(r.launched).toBe(false);
		expect(r.restored).toBe(2);
		expect(s.restoredFor).toEqual(["p1"]);
	});

	it("counts but does not restore on a dry run", async () => {
		const s = setup({
			archivedOwners: ["p1"],
			plans: { p1: "pro" },
			videos: [],
		});
		const r = await runExpiry({ now: NOW, dryRun: true }, s.deps);
		expect(r.restored).toBe(1);
		expect(s.restoredFor).toEqual([]);
	});

	it("skips owners that have no users row", async () => {
		const s = setup({
			orphans: ["ghost"],
			videos: [vid("a", "ghost", 30, 48), vid("b", "ghost", 13.5)],
		});
		const r = await runExpiry({ now: NOW }, s.deps);
		expect(r).toMatchObject({ archived: 0, warnedVideos: 0 });
		expect(s.archived).toEqual([]);
		expect(s.sent).toEqual([]);
	});

	it("gives archiving and warning separate caps", async () => {
		const listCalls = { archivable: [] as number[], warnable: [] as number[] };
		const s = setup({
			listCalls,
			videos: [
				vid("old1", "u1", 30, 48),
				vid("old2", "u1", 29, 48),
				vid("new1", "u2", 13.5),
			],
		});
		const r = await runExpiry({ now: NOW, maxVideos: 2 }, s.deps);
		expect(listCalls).toEqual({ archivable: [2], warnable: [2] });
		expect(r.archived).toBe(2);
		expect(r.warnedVideos).toBe(1);
	});
});
