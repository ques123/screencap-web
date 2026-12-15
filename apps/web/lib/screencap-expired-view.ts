import "server-only";
import { db } from "@cap/database";
import { users } from "@cap/database/schema";
import { getSettings } from "@cap/database/screencap-settings";
import { eq } from "drizzle-orm";
import { after } from "next/server";
import type { UserPreferences } from "@/app/(org)/dashboard/dashboard-data";
import { isAdminEmail } from "@/lib/screencap-admin/access";
import {
	claimExpiredViewNotice,
	getArchivedVideo,
} from "@/lib/screencap-archive";
import { sendExpiredViewEmail } from "@/lib/screencap-expiry-emails";
import { getScreencapPlan } from "@/lib/screencap-plan";
import { isSocialCrawlerUserAgent } from "@/lib/social-crawlers";

type HeaderReader = { get(name: string): string | null };
type UserId = typeof users.$inferSelect.id;

const BOT_PATTERN =
	/bot|crawl|spider|preview|monitor|headless|curl|wget|python-requests|slurp|pingdom|uptime|scanner|fetch/i;
const PREFETCH_HEADERS = [
	"purpose",
	"sec-purpose",
	"x-purpose",
	"x-moz",
	"next-router-prefetch",
	"x-middleware-prefetch",
] as const;

export function isBotUserAgent(userAgent: string | null | undefined): boolean {
	const ua = (userAgent ?? "").trim();
	if (!ua) return true;
	return isSocialCrawlerUserAgent(ua) || BOT_PATTERN.test(ua);
}

export function isPrefetchRequest(headers: HeaderReader): boolean {
	return PREFETCH_HEADERS.some((name) => {
		const value = headers.get(name);
		if (value === null) return false;
		if (name === "next-router-prefetch" || name === "x-middleware-prefetch")
			return true;
		return /prefetch|prerender/i.test(value);
	});
}

export type ExpiredViewDeps = {
	getArchivedVideo: typeof getArchivedVideo;
	getUser: (id: string) => Promise<{
		email: string | null;
		preferences: UserPreferences | null;
	} | null>;
	isOwnerPro: (ownerId: string) => Promise<boolean>;
	getRetentionDays: () => Promise<number>;
	claim: (videoId: string) => Promise<boolean>;
	sendEmail: typeof sendExpiredViewEmail;
	/** Runs the work after the response. Tests pass a function that runs it at once. */
	schedule: (work: () => Promise<void>) => Promise<void> | void;
};

const defaultDeps: ExpiredViewDeps = {
	getArchivedVideo,
	getUser: async (id) => {
		const [row] = await db()
			.select({ email: users.email, preferences: users.preferences })
			.from(users)
			.where(eq(users.id, id as UserId))
			.limit(1);
		return row
			? {
					email: row.email ?? null,
					preferences: (row.preferences as UserPreferences | null) ?? null,
				}
			: null;
	},
	isOwnerPro: async (ownerId) =>
		(await getScreencapPlan(ownerId)).plan === "pro",
	getRetentionDays: async () => (await getSettings()).freeRetentionDays,
	claim: (videoId) => claimExpiredViewNotice(videoId),
	sendEmail: sendExpiredViewEmail,
	schedule: (work) => {
		try {
			after(work);
		} catch {
			// Outside a request scope: run it without holding anything up.
			void work();
		}
	},
};

/**
 * Tells the owner that someone opened the link of an expired (archived) video, at most once per
 * video per 24 hours. Called from the server render of the share and embed pages; the work runs
 * after the response is sent and never throws.
 */
export function notifyOwnerOfExpiredView(
	args: {
		videoId: string;
		viewerUserId?: string | null;
		headers: HeaderReader;
	},
	overrides?: Partial<ExpiredViewDeps>,
): Promise<void> | void {
	const deps = { ...defaultDeps, ...overrides };
	try {
		if (isBotUserAgent(args.headers.get("user-agent"))) return;
		if (isPrefetchRequest(args.headers)) return;
		return deps.schedule(() => run(args, deps));
	} catch (error) {
		console.error("[screencap-expired-view] could not schedule", error);
	}
}

async function run(
	args: { videoId: string; viewerUserId?: string | null },
	deps: ExpiredViewDeps,
): Promise<void> {
	try {
		const archived = await deps.getArchivedVideo(args.videoId);
		if (!archived) return;
		if (args.viewerUserId) {
			if (args.viewerUserId === archived.ownerId) return;
			const viewer = await deps.getUser(args.viewerUserId);
			if (isAdminEmail(viewer?.email)) return;
		}
		const owner = await deps.getUser(archived.ownerId);
		if (!owner?.email) return;
		if (owner.preferences?.notifications?.pauseViews) return;
		if (await deps.isOwnerPro(archived.ownerId)) return;
		if (!(await deps.claim(args.videoId))) return;
		await deps.sendEmail({
			to: owner.email,
			videoName: archived.title ?? "",
			recordedAt: archived.recordedAt,
			expiredAt: archived.archivedAt,
			retentionDays: await deps.getRetentionDays(),
		});
	} catch (error) {
		console.error("[screencap-expired-view] notice failed", error);
	}
}
