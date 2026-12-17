import "server-only";
import { db } from "@cap/database";
import {
	screencapArchivedVideos,
	screencapExpiryWarnings,
	users,
	videos,
} from "@cap/database/schema";
import { getSettings } from "@cap/database/screencap-settings";
import { and, eq, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import {
	archiveVideo,
	restoreArchivedVideosForUser,
} from "@/lib/screencap-archive";
import { sendExpiryWarningEmail } from "@/lib/screencap-expiry-emails";
import { getScreencapPlansForUsers } from "@/lib/screencap-plan";

/**
 * Daily free-plan expiry job (POST /api/admin/expire).
 *
 * A free owner's video expires `retentionDays` after videos.createdAt. The owner is emailed once per
 * run about every video that will expire within the next 24 hours; a video is archived only on a
 * later run, once its warning is at least 20 hours old. Screenshots are treated like videos: a
 * screenshot is a videos row with isScreenshot = true, archiveVideo handles it (it has no upload
 * rows), and its share link would otherwise outlive the plan rules.
 */

const DAY_MS = 24 * 3600 * 1000;
const MIN_WARNING_AGE_MS = 20 * 3600 * 1000;
const DEFAULT_MAX_VIDEOS = 2000;
const IN_CHUNK = 500;

export type ExpiryResult = {
	launched: boolean;
	dryRun: boolean;
	restored: number;
	archived: number;
	archiveSkipped: number;
	warnedVideos: number;
	emailsSent: number;
	emailFailures: number;
	clearedWarnings: number;
	errors: string[];
};

export type ExpiryVideoRow = {
	videoId: string;
	ownerId: string;
	name: string;
	createdAt: Date;
	warnedAt: Date | null;
	/** End-to-end encrypted: the warning email must not offer a download for it. */
	encrypted?: boolean;
};

export type ExpiryDeps = {
	getSettings: () => Promise<{
		proLaunchAt: string | null;
		freeRetentionDays: number;
	}>;
	getPlans: (
		ids: string[],
	) => Promise<Map<string, { plan: "pro" | "free"; retentionDays?: number }>>;
	archiveVideo: (id: string) => Promise<{ ok: boolean; reason?: string }>;
	sendWarningEmail: (input: {
		to: string;
		videos: {
			id: string;
			name: string;
			createdAt: Date;
			encrypted?: boolean;
		}[];
		retentionDays: number;
		sentAt: Date;
	}) => Promise<boolean>;
	/** Distinct owners with at least one video created before `before`. */
	listOwnersWithVideosBefore: (before: Date) => Promise<string[]>;
	/** Count (dry run) or delete warning rows for these users. */
	clearWarnings: (userIds: string[], dryRun: boolean) => Promise<number>;
	/** Owners that have at least one archived (hidden) video. */
	listArchivedOwners: () => Promise<string[]>;
	/** Restores every archived video of one owner. */
	restoreForUser: (
		userId: string,
	) => Promise<{ restored: number; failed: number }>;
	/** Videos created before `createdBefore` with a warning row at least as old as `warnedBefore`, oldest first. */
	listArchivable: (
		ownerIds: string[],
		createdBefore: Date,
		warnedBefore: Date,
		limit: number,
	) => Promise<ExpiryVideoRow[]>;
	/** Videos created before `createdBefore` that have no warning row, oldest first. */
	listWarnable: (
		ownerIds: string[],
		createdBefore: Date,
		limit: number,
	) => Promise<ExpiryVideoRow[]>;
	getOwnerEmails: (ownerIds: string[]) => Promise<Map<string, string | null>>;
	insertWarnings: (
		rows: { videoId: string; userId: string; emailed: boolean }[],
	) => Promise<void>;
};

const chunk = <T>(items: T[], size = IN_CHUNK): T[][] => {
	const out: T[][] = [];
	for (let i = 0; i < items.length; i += size)
		out.push(items.slice(i, i + size));
	return out;
};

type VideoId = typeof videos.$inferSelect.id;
type UserId = typeof users.$inferSelect.id;

export const defaultExpiryDeps: ExpiryDeps = {
	getSettings: async () => {
		const s = await getSettings();
		return {
			proLaunchAt: s.proLaunchAt,
			freeRetentionDays: s.freeRetentionDays,
		};
	},
	getPlans: (ids) => getScreencapPlansForUsers(ids),
	archiveVideo,
	sendWarningEmail: sendExpiryWarningEmail,
	listOwnersWithVideosBefore: async (before) => {
		const rows = await db()
			.selectDistinct({ ownerId: videos.ownerId })
			.from(videos)
			.where(lt(videos.createdAt, before));
		return rows.map((r) => String(r.ownerId));
	},
	clearWarnings: async (userIds, dryRun) => {
		let n = 0;
		for (const ids of chunk(userIds)) {
			const where = inArray(screencapExpiryWarnings.userId, ids as UserId[]);
			if (dryRun) {
				const [row] = await db()
					.select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
					.from(screencapExpiryWarnings)
					.where(where);
				n += row?.n ?? 0;
			} else {
				const [res] = await db().delete(screencapExpiryWarnings).where(where);
				n += (res as { affectedRows?: number }).affectedRows ?? 0;
			}
		}
		return n;
	},
	listArchivedOwners: async () => {
		const rows = await db()
			.selectDistinct({ ownerId: screencapArchivedVideos.ownerId })
			.from(screencapArchivedVideos)
			.where(eq(screencapArchivedVideos.state, "archived"));
		return rows.map((r) => String(r.ownerId));
	},
	restoreForUser: (userId) => restoreArchivedVideosForUser(userId),
	listArchivable: async (ownerIds, createdBefore, warnedBefore, limit) => {
		const out: ExpiryVideoRow[] = [];
		for (const ids of chunk(ownerIds)) {
			if (out.length >= limit) break;
			const rows = await db()
				.select({
					videoId: videos.id,
					ownerId: videos.ownerId,
					name: videos.name,
					createdAt: videos.createdAt,
					warnedAt: screencapExpiryWarnings.warnedAt,
				})
				.from(videos)
				.innerJoin(
					screencapExpiryWarnings,
					eq(screencapExpiryWarnings.videoId, videos.id),
				)
				.where(
					and(
						inArray(videos.ownerId, ids as UserId[]),
						lt(videos.createdAt, createdBefore),
						lte(screencapExpiryWarnings.warnedAt, warnedBefore),
					),
				)
				.orderBy(videos.createdAt)
				.limit(limit - out.length);
			for (const r of rows)
				out.push({
					videoId: String(r.videoId),
					ownerId: String(r.ownerId),
					name: r.name,
					createdAt: r.createdAt,
					warnedAt: r.warnedAt,
				});
		}
		return out;
	},
	listWarnable: async (ownerIds, createdBefore, limit) => {
		const out: ExpiryVideoRow[] = [];
		for (const ids of chunk(ownerIds)) {
			if (out.length >= limit) break;
			const rows = await db()
				.select({
					videoId: videos.id,
					ownerId: videos.ownerId,
					name: videos.name,
					createdAt: videos.createdAt,
					e2ee: videos.e2ee,
				})
				.from(videos)
				.leftJoin(
					screencapExpiryWarnings,
					eq(screencapExpiryWarnings.videoId, videos.id),
				)
				.where(
					and(
						inArray(videos.ownerId, ids as UserId[]),
						lt(videos.createdAt, createdBefore),
						isNull(screencapExpiryWarnings.videoId),
					),
				)
				.orderBy(videos.createdAt)
				.limit(limit - out.length);
			for (const r of rows)
				out.push({
					videoId: String(r.videoId),
					ownerId: String(r.ownerId),
					name: r.name,
					createdAt: r.createdAt,
					warnedAt: null,
					encrypted: Boolean(r.e2ee),
				});
		}
		return out;
	},
	getOwnerEmails: async (ownerIds) => {
		const map = new Map<string, string | null>();
		for (const ids of chunk(ownerIds)) {
			const rows = await db()
				.select({ id: users.id, email: users.email })
				.from(users)
				.where(inArray(users.id, ids as UserId[]));
			for (const r of rows) map.set(String(r.id), r.email ?? null);
		}
		return map;
	},
	insertWarnings: async (rows) => {
		for (const part of chunk(rows)) {
			await db()
				.insert(screencapExpiryWarnings)
				.values(
					part.map((r) => ({
						videoId: r.videoId as VideoId,
						userId: r.userId as UserId,
						emailed: r.emailed,
					})),
				)
				.onDuplicateKeyUpdate({
					set: { videoId: sql`${screencapExpiryWarnings.videoId}` },
				});
		}
	},
};

const hasUsableEmail = (email: string | null | undefined): email is string =>
	typeof email === "string" && /^[^\s@]+@[^\s@]+$/.test(email.trim());

export async function runExpiry(
	opts?: { dryRun?: boolean; now?: Date; maxVideos?: number },
	overrides?: Partial<ExpiryDeps>,
): Promise<ExpiryResult> {
	const deps: ExpiryDeps = { ...defaultExpiryDeps, ...overrides };
	const dryRun = opts?.dryRun === true;
	const now = opts?.now ?? new Date();
	const maxVideos = Math.max(1, opts?.maxVideos ?? DEFAULT_MAX_VIDEOS);
	const result: ExpiryResult = {
		launched: false,
		dryRun,
		restored: 0,
		archived: 0,
		archiveSkipped: 0,
		warnedVideos: 0,
		emailsSent: 0,
		emailFailures: 0,
		clearedWarnings: 0,
		errors: [],
	};

	const settings = await deps.getSettings();

	// Heal first, even when the plan system is off: an owner who is Pro for any reason (including
	// "not launched") must not have hidden videos. Covers a missed webhook, an admin switching the
	// system off, or any other path that left a Pro account with archived videos.
	try {
		const archivedOwners = await deps.listArchivedOwners();
		for (const ids of chunk(archivedOwners)) {
			const part = await deps.getPlans(ids);
			for (const id of ids) {
				if (part.get(id)?.plan !== "pro") continue;
				if (dryRun) {
					result.restored += 1;
					continue;
				}
				try {
					const r = await deps.restoreForUser(id);
					result.restored += r.restored;
					if (r.failed > 0)
						result.errors.push(`restore ${id}: ${r.failed} failed`);
				} catch (e) {
					result.errors.push(`restore ${id}: ${errText(e)}`);
				}
			}
		}
	} catch (e) {
		result.errors.push(`restore step: ${errText(e)}`);
	}

	if (!settings.proLaunchAt) return result;
	result.launched = true;
	const retentionDays = settings.freeRetentionDays;
	const expireBefore = new Date(now.getTime() - retentionDays * DAY_MS);
	const warnBefore = new Date(now.getTime() - (retentionDays - 1) * DAY_MS);

	// Owners with anything old enough to be warned about, split into free and Pro.
	const allOwners = await deps.listOwnersWithVideosBefore(warnBefore);
	if (allOwners.length === 0) return result;
	// An owner with no users row counts as free elsewhere but could never be restored: skip entirely.
	const known = new Set<string>();
	for (const ids of chunk(allOwners))
		for (const k of (await deps.getOwnerEmails(ids)).keys()) known.add(k);
	const owners = allOwners.filter((id) => known.has(id));
	if (owners.length === 0) return result;
	const plans = new Map<
		string,
		{ plan: "pro" | "free"; retentionDays?: number }
	>();
	for (const ids of chunk(owners)) {
		const part = await deps.getPlans(ids);
		for (const [k, v] of part) plans.set(k, v);
	}
	const freeOwners = owners.filter((id) => plans.get(id)?.plan === "free");
	const proOwners = owners.filter((id) => plans.get(id)?.plan !== "free");
	if (proOwners.length > 0) {
		try {
			result.clearedWarnings = await deps.clearWarnings(proOwners, dryRun);
		} catch (e) {
			result.errors.push(`clear warnings: ${errText(e)}`);
		}
	}
	if (freeOwners.length === 0) return result;

	// Two separately capped queries, so videos that can never be archived cannot starve the warnings
	// (or the other way round).
	const archivable = (
		await deps.listArchivable(
			freeOwners,
			expireBefore,
			new Date(now.getTime() - MIN_WARNING_AGE_MS),
			maxVideos,
		)
	).slice(0, maxVideos);
	const warnable = (await deps.listWarnable(freeOwners, warnBefore, maxVideos))
		.filter((r) => r.createdAt.getTime() < warnBefore.getTime())
		.slice(0, maxVideos);

	// ARCHIVE: past retention and warned at least 20 hours ago.
	for (const row of archivable) {
		if (row.createdAt.getTime() >= expireBefore.getTime()) continue;
		if (!row.warnedAt) continue;
		if (now.getTime() - row.warnedAt.getTime() < MIN_WARNING_AGE_MS) continue;
		if (dryRun) {
			result.archived += 1;
			continue;
		}
		try {
			const res = await deps.archiveVideo(row.videoId);
			if (res.ok) result.archived += 1;
			else result.archiveSkipped += 1;
		} catch (e) {
			result.archiveSkipped += 1;
			result.errors.push(`archive ${row.videoId}: ${errText(e)}`);
		}
	}

	// d. WARN: old enough to expire within 24 hours and never warned about.
	const toWarn = new Map<string, ExpiryVideoRow[]>();
	for (const row of warnable) {
		if (row.warnedAt) continue;
		const list = toWarn.get(row.ownerId) ?? [];
		list.push(row);
		toWarn.set(row.ownerId, list);
	}
	if (toWarn.size === 0) return result;
	const emails = await deps.getOwnerEmails([...toWarn.keys()]);
	for (const [ownerId, list] of toWarn) {
		const to = emails.get(ownerId) ?? null;
		const usable = hasUsableEmail(to);
		result.warnedVideos += list.length;
		if (dryRun) {
			if (usable) result.emailsSent += 1;
			continue;
		}
		try {
			let emailed = false;
			if (usable) {
				const ok = await deps.sendWarningEmail({
					to: to.trim(),
					videos: list.map((r) => ({
						id: r.videoId,
						name: r.name,
						createdAt: r.createdAt,
						encrypted: r.encrypted === true,
					})),
					retentionDays,
					sentAt: now,
				});
				if (!ok) {
					result.emailFailures += 1;
					result.warnedVideos -= list.length;
					continue;
				}
				result.emailsSent += 1;
				emailed = true;
			}
			await deps.insertWarnings(
				list.map((r) => ({ videoId: r.videoId, userId: ownerId, emailed })),
			);
		} catch (e) {
			result.emailFailures += 1;
			result.warnedVideos -= list.length;
			result.errors.push(`warn ${ownerId}: ${errText(e)}`);
		}
	}
	return result;
}

function errText(e: unknown) {
	return e instanceof Error ? e.message : String(e);
}
