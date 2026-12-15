import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
	selects: [] as unknown[][],
	log: [] as string[],
	failInsert: false,
	deleteAffected: 1,
	updateAffected: 1,
	inserted: [] as { table: string; values: Record<string, unknown> }[],
}));

const tableName = (t: unknown) => (t as { __name: string }).__name;

function makeBuilder() {
	const tx = {
		insert: (t: unknown) => ({
			values: (v: Record<string, unknown>) => {
				if (state.failInsert && tableName(t) === "videos")
					throw new Error("dup");
				state.inserted.push({ table: tableName(t), values: v });
				state.log.push(`insert:${tableName(t)}`);
				return { onDuplicateKeyUpdate: async () => {} };
			},
		}),
		delete: (t: unknown) => ({
			where: async () => {
				state.log.push(`delete:${tableName(t)}`);
				return [{ affectedRows: state.deleteAffected }];
			},
		}),
		update: (t: unknown) => ({
			set: (v: Record<string, unknown>) => ({
				where: async () => {
					state.log.push(`update:${tableName(t)}:${Object.keys(v).join(",")}`);
					return [{ affectedRows: state.updateAffected }];
				},
			}),
		}),
	};
	return {
		select: () => ({
			from: () => {
				const rows = state.selects.shift() ?? [];
				const make = () =>
					Object.assign(Promise.resolve(rows), {
						where: make,
						limit: async () => rows,
						groupBy: async () => rows,
					});
				return make();
			},
		}),
		transaction: async (fn: (t: typeof tx) => Promise<void>) => {
			state.log.push("tx:begin");
			await fn(tx);
			state.log.push("tx:commit");
		},
		...tx,
	};
}

vi.mock("@cap/database", () => ({ db: () => makeBuilder() }));
vi.mock("@cap/database/schema", () => {
	const t = (name: string, cols: string[]) =>
		Object.fromEntries([["__name", name], ...cols.map((c) => [c, { c }])]);
	return {
		screencapArchivedVideos: t("archived", [
			"videoId",
			"ownerId",
			"state",
			"attemptCount",
			"lastAttemptNoticeAt",
			"title",
			"archivedAt",
		]),
		screencapExpiryWarnings: t("warnings", ["videoId"]),
		users: t("users", ["id"]),
		videos: t("videos", ["id"]),
		videoUploads: t("uploads", ["videoId", "phase"]),
		videoProcessingJobs: t("jobs", ["videoId", "state", "updatedAt"]),
	};
});
vi.mock("drizzle-orm", () => ({
	and: (...a: unknown[]) => a,
	eq: (...a: unknown[]) => a,
	inArray: (...a: unknown[]) => a,
	isNull: (...a: unknown[]) => a,
	lt: (...a: unknown[]) => a,
	or: (...a: unknown[]) => a,
	sql: Object.assign((..._a: unknown[]) => ({}), {}),
}));
vi.mock("@/lib/screencap-admin/recordings", () => ({
	snapshotToRow: (s: Record<string, unknown>) => ({
		...s,
		createdAt: new Date(s.createdAt as string),
	}),
}));
vi.mock("@/lib/screencap-admin/users", () => ({
	isUserBlocked: async () => false,
}));

import {
	archiveVideo,
	claimExpiredViewNotice,
	restoreArchivedVideo,
	restoreArchivedVideosForUser,
} from "@/lib/screencap-archive";

const video = {
	id: "v1",
	ownerId: "u1",
	name: "Demo",
	createdAt: new Date("2026-12-01T00:00:00Z"),
};

beforeEach(() => {
	state.selects = [];
	state.log = [];
	state.failInsert = false;
	state.deleteAffected = 1;
	state.updateAffected = 1;
	state.inserted = [];
	vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("archiveVideo", () => {
	it("snapshots then deletes uploads and the video in one transaction", async () => {
		state.selects = [
			[video],
			[{ videoId: "v1", phase: "complete", updatedAt: new Date() }],
			[],
		];
		const r = await archiveVideo("v1");
		expect(r).toEqual({ ok: true });
		expect(state.log).toEqual([
			"tx:begin",
			"insert:archived",
			"delete:uploads",
			"delete:videos",
			"tx:commit",
		]);
		const snap = state.inserted[0]?.values;
		expect(snap?.state).toBe("archived");
		expect(snap?.recordedAt).toEqual(video.createdAt);
		expect((snap?.snapshot as { video: { id: string } }).video.id).toBe("v1");
	});

	it("reports not_found without touching anything", async () => {
		state.selects = [[]];
		expect(await archiveVideo("nope")).toEqual({
			ok: false,
			reason: "not_found",
		});
		expect(state.log).toEqual([]);
	});

	it("skips a video that is still uploading", async () => {
		state.selects = [[video], [{ phase: "uploading", updatedAt: new Date() }]];
		expect(await archiveVideo("v1")).toEqual({
			ok: false,
			reason: "upload_in_progress",
		});
		expect(state.log).toEqual([]);
	});

	it("does not let an abandoned upload block archiving", async () => {
		const old = new Date(Date.now() - 3 * 24 * 3600 * 1000);
		state.selects = [[video], [{ phase: "uploading", updatedAt: old }], []];
		expect((await archiveVideo("v1")).ok).toBe(true);
	});

	it("skips a video with an active processing job", async () => {
		state.selects = [
			[video],
			[],
			[{ state: "processing", updatedAt: new Date() }],
		];
		expect(await archiveVideo("v1")).toEqual({
			ok: false,
			reason: "processing",
		});
	});

	it("fails cleanly when the video vanished mid-way", async () => {
		state.selects = [[video], [], []];
		state.deleteAffected = 0;
		expect(await archiveVideo("v1")).toEqual({ ok: false, reason: "error" });
	});
});

describe("restoreArchivedVideo", () => {
	const row = {
		videoId: "v1",
		ownerId: "u1",
		state: "archived",
		snapshot: {
			video: { id: "v1", createdAt: "2026-12-01T00:00:00.000Z" },
			uploads: [{ videoId: "v1" }],
		},
	};

	it("re-inserts rows and marks the archive restored in one transaction", async () => {
		state.selects = [[row], [{ id: "u1" }], []];
		expect(await restoreArchivedVideo("v1")).toEqual({ ok: true });
		expect(state.log).toEqual([
			"tx:begin",
			"insert:videos",
			"insert:uploads",
			"update:archived:state,restoredAt",
			"delete:warnings",
			"tx:commit",
		]);
		const v = state.inserted[0]?.values as { createdAt: Date };
		expect(v.createdAt.toISOString()).toBe("2026-12-01T00:00:00.000Z");
	});

	it("refuses when nothing is archived", async () => {
		state.selects = [[]];
		expect(await restoreArchivedVideo("v1")).toEqual({
			ok: false,
			reason: "not_archived",
		});
	});

	it("refuses when the owner is gone", async () => {
		state.selects = [[row], []];
		expect(await restoreArchivedVideo("v1")).toEqual({
			ok: false,
			reason: "owner_missing",
		});
	});

	it("refuses when a video with that id exists", async () => {
		state.selects = [[row], [{ id: "u1" }], [{ id: "v1" }]];
		expect(await restoreArchivedVideo("v1")).toEqual({
			ok: false,
			reason: "video_exists",
		});
		expect(state.log).toEqual([]);
	});

	it("does not throw when the insert fails", async () => {
		state.selects = [[row], [{ id: "u1" }], []];
		state.failInsert = true;
		expect(await restoreArchivedVideo("v1")).toEqual({
			ok: false,
			reason: "error",
		});
	});
});

describe("restoreArchivedVideosForUser", () => {
	it("restores each and counts failures", async () => {
		const row = (id: string) => ({
			videoId: id,
			ownerId: "u1",
			state: "archived",
			snapshot: {
				video: { id, createdAt: "2026-12-01T00:00:00.000Z" },
				uploads: [],
			},
		});
		state.selects = [
			[{ videoId: "a" }, { videoId: "b" }],
			[row("a")],
			[{ id: "u1" }],
			[],
			[row("b")],
			[{ id: "u1" }],
			[{ id: "b" }],
		];
		expect(await restoreArchivedVideosForUser("u1")).toEqual({
			restored: 1,
			failed: 1,
		});
	});
});

describe("claimExpiredViewNotice", () => {
	it("always counts the attempt and claims only when the update changed one row", async () => {
		state.updateAffected = 1;
		expect(await claimExpiredViewNotice("v1")).toBe(true);
		expect(state.log).toEqual([
			"update:archived:attemptCount",
			"update:archived:lastAttemptNoticeAt",
		]);
		state.log = [];
		state.updateAffected = 0;
		expect(await claimExpiredViewNotice("v1", 12)).toBe(false);
		expect(state.log).toHaveLength(2);
	});
});
