import "server-only";
import { db } from "@cap/database";
import {
	screencapArchivedVideos,
	screencapExpiryWarnings,
	users,
	videoProcessingJobs,
	videos,
	videoUploads,
} from "@cap/database/schema";
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { snapshotToRow } from "@/lib/screencap-admin/recordings";

/**
 * Free-plan expiry. Archiving copies the moderation removal pattern: snapshot the videos row and its
 * video_uploads rows into screencap_archived_videos, then delete them, so every serving path 404s.
 * No stored file is ever touched (no S3/R2 calls), and screencap_removed_videos (which has a purge
 * job that deletes files) is deliberately not used. Comments, views, shares, spaces and edits stay
 * in place and reattach when the video row comes back.
 */

const HOUR_MS = 3600 * 1000;
/** An upload or processing job that has not moved for this long is treated as abandoned. */
const STALE_ACTIVITY_MS = 24 * HOUR_MS;

type VideoId = typeof videos.$inferSelect.id;
type UserId = typeof users.$inferSelect.id;
type Result = { ok: boolean; reason?: string };

const ACTIVE_UPLOAD_PHASES = [
	"uploading",
	"processing",
	"generating_thumbnail",
];
const ACTIVE_JOB_STATES = ["committing", "queued", "processing", "retry"];

function asDate(value: Date | string | null | undefined): Date | null {
	if (!value) return null;
	const d = value instanceof Date ? value : new Date(value);
	return Number.isNaN(d.getTime()) ? null : d;
}

export async function archiveVideo(videoId: string): Promise<Result> {
	try {
		const [video] = await db()
			.select()
			.from(videos)
			.where(eq(videos.id, videoId as VideoId))
			.limit(1);
		if (!video) return { ok: false, reason: "not_found" };
		const uploads = await db()
			.select()
			.from(videoUploads)
			.where(eq(videoUploads.videoId, video.id));

		// Moderation removal does not look at uploads. Archiving is automatic and runs from a job, so
		// it skips a video that is still being uploaded or processed (the worker would write to rows
		// that no longer exist) and tries again on the next run. Abandoned work (no change for 24h)
		// does not block it.
		const cutoff = Date.now() - STALE_ACTIVITY_MS;
		const uploading = uploads.some(
			(u) =>
				ACTIVE_UPLOAD_PHASES.includes(String(u.phase)) &&
				(asDate(u.updatedAt)?.getTime() ?? 0) > cutoff,
		);
		if (uploading) return { ok: false, reason: "upload_in_progress" };
		const [job] = await db()
			.select({
				state: videoProcessingJobs.state,
				updatedAt: videoProcessingJobs.updatedAt,
			})
			.from(videoProcessingJobs)
			.where(eq(videoProcessingJobs.videoId, video.id))
			.limit(1);
		if (
			job &&
			ACTIVE_JOB_STATES.includes(String(job.state)) &&
			(asDate(job.updatedAt)?.getTime() ?? 0) > cutoff
		)
			return { ok: false, reason: "processing" };

		const snapshot = JSON.parse(JSON.stringify({ video, uploads })) as {
			video: Record<string, unknown>;
			uploads: Record<string, unknown>[];
		};
		const now = new Date();
		const values = {
			videoId: video.id,
			ownerId: video.ownerId,
			title: video.name.slice(0, 255),
			recordedAt: video.createdAt,
			snapshot,
			state: "archived" as const,
			archivedAt: now,
			restoredAt: null,
			lastAttemptNoticeAt: null,
			attemptCount: 0,
		};
		await db().transaction(async (tx) => {
			await tx
				.insert(screencapArchivedVideos)
				.values(values)
				.onDuplicateKeyUpdate({ set: values });
			await tx.delete(videoUploads).where(eq(videoUploads.videoId, video.id));
			const [res] = await tx.delete(videos).where(eq(videos.id, video.id));
			if ((res as { affectedRows?: number }).affectedRows === 0)
				throw new Error("already removed");
		});
		return { ok: true };
	} catch (error) {
		console.error("[screencap-archive] archiveVideo failed", error);
		return { ok: false, reason: "error" };
	}
}

export async function restoreArchivedVideo(videoId: string): Promise<Result> {
	try {
		const [row] = await db()
			.select()
			.from(screencapArchivedVideos)
			.where(
				and(
					eq(screencapArchivedVideos.videoId, videoId as VideoId),
					eq(screencapArchivedVideos.state, "archived"),
				),
			)
			.limit(1);
		if (!row) return { ok: false, reason: "not_archived" };
		const [owner] = await db()
			.select({ id: users.id })
			.from(users)
			.where(eq(users.id, row.ownerId as UserId))
			.limit(1);
		if (!owner) return { ok: false, reason: "owner_missing" };
		const [existing] = await db()
			.select({ id: videos.id })
			.from(videos)
			.where(eq(videos.id, row.videoId))
			.limit(1);
		if (existing) return { ok: false, reason: "video_exists" };

		// createdAt and updatedAt come back exactly as stored: an INSERT with explicit values does not
		// trigger ON UPDATE CURRENT_TIMESTAMP. Same as the moderation restore.
		const videoRow = snapshotToRow(row.snapshot.video, "videos");
		// Like the moderation restore: never bring a video back public for a blocked owner.
		const { isUserBlocked } = await import("@/lib/screencap-admin/users");
		if (await isUserBlocked({ id: String(row.ownerId) }))
			videoRow.public = false;
		const uploadRows = row.snapshot.uploads.map((u) =>
			snapshotToRow(u, "video_uploads"),
		);
		await db().transaction(async (tx) => {
			await tx.insert(videos).values(videoRow as typeof videos.$inferInsert);
			for (const u of uploadRows)
				await tx
					.insert(videoUploads)
					.values(u as typeof videoUploads.$inferInsert);
			await tx
				.update(screencapArchivedVideos)
				.set({ state: "restored", restoredAt: new Date() })
				.where(eq(screencapArchivedVideos.videoId, row.videoId));
			await tx
				.delete(screencapExpiryWarnings)
				.where(eq(screencapExpiryWarnings.videoId, row.videoId));
		});
		return { ok: true };
	} catch (error) {
		console.error("[screencap-archive] restoreArchivedVideo failed", error);
		return { ok: false, reason: "error" };
	}
}

export async function restoreArchivedVideosForUser(
	userId: string,
): Promise<{ restored: number; failed: number }> {
	let restored = 0;
	let failed = 0;
	try {
		const rows = await db()
			.select({ videoId: screencapArchivedVideos.videoId })
			.from(screencapArchivedVideos)
			.where(
				and(
					eq(screencapArchivedVideos.ownerId, userId as UserId),
					eq(screencapArchivedVideos.state, "archived"),
				),
			);
		for (const r of rows) {
			const res = await restoreArchivedVideo(String(r.videoId));
			if (res.ok) restored += 1;
			else failed += 1;
		}
	} catch (error) {
		console.error(
			"[screencap-archive] restoreArchivedVideosForUser failed",
			error,
		);
		failed += 1;
	}
	return { restored, failed };
}

export async function getArchivedVideo(videoId: string): Promise<{
	videoId: string;
	ownerId: string;
	title: string | null;
	archivedAt: Date;
	recordedAt: Date | null;
	state: string;
} | null> {
	const [row] = await db()
		.select({
			videoId: screencapArchivedVideos.videoId,
			ownerId: screencapArchivedVideos.ownerId,
			title: screencapArchivedVideos.title,
			archivedAt: screencapArchivedVideos.archivedAt,
			recordedAt: screencapArchivedVideos.recordedAt,
			state: screencapArchivedVideos.state,
		})
		.from(screencapArchivedVideos)
		.where(
			and(
				eq(screencapArchivedVideos.videoId, videoId as VideoId),
				eq(screencapArchivedVideos.state, "archived"),
			),
		)
		.limit(1);
	if (!row) return null;
	return {
		videoId: String(row.videoId),
		ownerId: String(row.ownerId),
		title: row.title,
		archivedAt: row.archivedAt,
		recordedAt: row.recordedAt ?? null,
		state: row.state,
	};
}

export async function countArchivedVideosForUsers(
	userIds: string[],
): Promise<Map<string, number>> {
	const out = new Map<string, number>();
	const ids = [...new Set(userIds)];
	if (ids.length === 0) return out;
	const rows = await db()
		.select({
			ownerId: screencapArchivedVideos.ownerId,
			n: sql<number>`COUNT(*)`.mapWith(Number),
		})
		.from(screencapArchivedVideos)
		.where(
			and(
				inArray(screencapArchivedVideos.ownerId, ids as UserId[]),
				eq(screencapArchivedVideos.state, "archived"),
			),
		)
		.groupBy(screencapArchivedVideos.ownerId);
	for (const r of rows) out.set(String(r.ownerId), r.n);
	return out;
}

/**
 * Counts one attempt to view an archived video and decides whether the owner should be told.
 * attemptCount always goes up; lastAttemptNoticeAt is set only if it was empty or older than
 * minHoursBetween. Returns true only for the call that set it (the UPDATE is atomic, so two
 * concurrent viewers cannot both claim it).
 */
export async function claimExpiredViewNotice(
	videoId: string,
	minHoursBetween = 24,
): Promise<boolean> {
	const id = videoId as VideoId;
	await db()
		.update(screencapArchivedVideos)
		.set({ attemptCount: sql`${screencapArchivedVideos.attemptCount} + 1` })
		.where(eq(screencapArchivedVideos.videoId, id));
	const now = new Date();
	const cutoff = new Date(now.getTime() - minHoursBetween * HOUR_MS);
	const [res] = await db()
		.update(screencapArchivedVideos)
		.set({ lastAttemptNoticeAt: now })
		.where(
			and(
				eq(screencapArchivedVideos.videoId, id),
				eq(screencapArchivedVideos.state, "archived"),
				or(
					isNull(screencapArchivedVideos.lastAttemptNoticeAt),
					lt(screencapArchivedVideos.lastAttemptNoticeAt, cutoff),
				),
			),
		);
	return (res as { affectedRows?: number }).affectedRows === 1;
}
