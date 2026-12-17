import "server-only";
import { db } from "@cap/database";
import { videos } from "@cap/database/schema";
import { and, count, eq, lt, ne } from "drizzle-orm";
import { countArchivedVideosForUsers } from "@/lib/screencap-archive";
import {
	expiringSoonCutoff,
	expiryDate,
	formatLongDay,
} from "@/lib/screencap-library-expiry";
import { getScreencapPlan } from "@/lib/screencap-plan";

const DAY_MS = 86_400_000;

export type OwnerExpiryCard = {
	/** "This video expires on 23 December." */
	lead: string;
	/** "3 of your other videos expire within a day, and 2 have expired." or null. */
	others: string | null;
	/** The video itself expires within a day (or is already due). */
	urgent: boolean;
};

/** Text of the owner's Free-plan card on the video page. Pure: tested without a database. */
export function ownerExpiryCardText(input: {
	videoCreatedAt: Date;
	retentionDays: number;
	othersExpiringSoon: number;
	expired: number;
	now?: number;
}): OwnerExpiryCard {
	const now = input.now ?? Date.now();
	const expires = expiryDate(input.videoCreatedAt, input.retentionDays);
	const left = expires.getTime() - now;
	const lead =
		left <= 0
			? "This video expires today."
			: left <= DAY_MS
				? "This video expires within a day."
				: `This video expires on ${formatLongDay(expires)}.`;
	const soon = input.othersExpiringSoon;
	const gone = input.expired;
	const soonPart =
		soon > 0
			? `${soon} of your other ${soon === 1 ? "videos expires" : "videos expire"} within a day`
			: "";
	const gonePart =
		gone > 0 ? `${gone} ${gone === 1 ? "has" : "have"} expired` : "";
	let others: string | null = null;
	if (soonPart && gonePart) others = `${soonPart}, and ${gonePart}.`;
	else if (soonPart) others = `${soonPart}.`;
	else if (gonePart)
		others = `${gone} of your videos ${gone === 1 ? "has" : "have"} expired.`;
	return { lead, others, urgent: left <= DAY_MS };
}

/**
 * The Free-plan card for the owner of a video, or null when there is nothing to show (not the owner,
 * any kind of Pro, or the paid plan not launched). Never throws: the video page must not depend on it.
 */
export async function getOwnerExpiryCard(input: {
	ownerId: string;
	viewerId: string | null | undefined;
	videoId: string;
	videoCreatedAt: Date;
}): Promise<OwnerExpiryCard | null> {
	try {
		if (!input.viewerId || input.viewerId !== input.ownerId) return null;
		const plan = await getScreencapPlan(input.ownerId);
		if (plan.plan !== "free" || plan.reason === "not_launched") return null;
		const ownerId = input.ownerId as typeof videos.$inferSelect.ownerId;
		const [[soon], archived] = await Promise.all([
			db()
				.select({ n: count() })
				.from(videos)
				.where(
					and(
						eq(videos.ownerId, ownerId),
						ne(videos.id, input.videoId as typeof videos.$inferSelect.id),
						lt(videos.createdAt, expiringSoonCutoff(plan.retentionDays)),
					),
				),
			countArchivedVideosForUsers([input.ownerId]),
		]);
		return ownerExpiryCardText({
			videoCreatedAt: input.videoCreatedAt,
			retentionDays: plan.retentionDays,
			othersExpiringSoon: soon?.n ?? 0,
			expired: archived.get(input.ownerId) ?? 0,
		});
	} catch (error) {
		console.error("[screencap-video-expiry] card failed", error);
		return null;
	}
}
