import { headers } from "next/headers";
import type { ReactElement } from "react";
import { PlanStrip, ProBar } from "@/components/screencap/PlanMarks";
import "@/app/screencap-plan-pages.css";

export const EXPIRED_VIDEO_TITLE = "Video expired";

const DAY_MS = 24 * 3600 * 1000;
const MONTHS = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
];

const dayNumber = (d: Date) => Math.floor(d.getTime() / DAY_MS);
const longDate = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
const shortDate = (d: Date) =>
	`${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]?.slice(0, 3)}`;

/** "today", "yesterday" or "on 14 December" (UTC days). */
export function describeExpiredWhen(expiredAt: Date, now = new Date()) {
	const ago = dayNumber(now) - dayNumber(expiredAt);
	if (ago <= 0) return "today";
	if (ago === 1) return "yesterday";
	return `on ${longDate(expiredAt)}`;
}

function Logo() {
	return (
		// biome-ignore lint/performance/noImgElement: decorative brand sticker, static svg
		<img
			src="/screencap/sticker-logo.svg"
			alt="Screencap"
			className="sc-xp-logo"
		/>
	);
}

export function ExpiredVideoView({
	isOwner,
	retentionDays,
	compact = false,
	title = null,
	recordedAt = null,
	expiredAt = null,
}: {
	isOwner: boolean;
	retentionDays: number;
	compact?: boolean;
	title?: string | null;
	recordedAt?: Date | null;
	expiredAt?: Date | null;
}) {
	const when = expiredAt ? describeExpiredWhen(expiredAt) : null;
	if (compact) {
		return (
			<div className="sc-xp-scene sc-xp-scene--embed">
				<Logo />
				<div className="sc-sticker sc-xp-card sc-xp-card--embed">
					<span className="sc-tag">Expired</span>
					<h1 className="sc-xp-title">This video has expired</h1>
					{isOwner ? (
						<p>
							On the free plan, videos are available for {retentionDays} days.{" "}
							<a
								href="/dashboard/settings/plan?from=expired"
								target="_blank"
								rel="noreferrer"
								style={{
									color: "var(--sc-accent)",
									fontWeight: 700,
									textDecoration: "underline",
								}}
							>
								Upgrade to Pro
							</a>
						</p>
					) : (
						<p>Ask the person who shared it to send a new link.</p>
					)}
				</div>
			</div>
		);
	}
	if (isOwner) {
		return (
			<div className="sc-xp-scene">
				<Logo />
				<div className="sc-sticker sc-xp-card">
					<span className="sc-tag">Expired</span>
					<h1 className="sc-xp-title">This video has expired</h1>
					<p>
						<b>{title || "Your video"}</b>
						{when ? ` expired ${when}. ` : " has expired. "}
						On the free plan, videos are available for {retentionDays} days.
					</p>
					<div className="sc-xp-cmp">
						<span className="sc-xp-cmp-lab">Free</span>
						<div>
							<PlanStrip days={retentionDays} big />
							{recordedAt && expiredAt && (
								<div className="sc-xp-cmp-dates">
									<b>Recorded {shortDate(recordedAt)}</b>
									<b>Expired {shortDate(expiredAt)}</b>
								</div>
							)}
						</div>
						<span className="sc-xp-cmp-lab">Pro</span>
						<div>
							<ProBar days={retentionDays} big />
							<div className="sc-xp-cmp-pro">On Pro, videos do not expire.</div>
						</div>
					</div>
					<a
						href="/dashboard/settings/plan?from=expired"
						className="sc-btn sc-btn--dark sc-btn--lg"
					>
						<span className="sc-rd" />
						Upgrade to Pro, $5 a month
					</a>
				</div>
			</div>
		);
	}
	return (
		<div className="sc-xp-scene">
			<Logo />
			<div className="sc-sticker sc-xp-card sc-xp-card--sm">
				<span className="sc-tag">Expired</span>
				<h1 className="sc-xp-title">This video has expired</h1>
				<p>
					It is no longer available. Ask the person who shared it to send you a
					new link.
				</p>
				{expiredAt && (
					<div className="sc-xp-small">Expired on {longDate(expiredAt)}.</div>
				)}
			</div>
		</div>
	);
}

/**
 * If the id belongs to an expired (archived) video, returns the expired view and queues the owner
 * email; otherwise null. Never throws. Dynamic imports keep the archive code out of the normal
 * render path.
 */
export async function renderExpiredVideoIfArchived(
	videoId: string,
	opts?: { compact?: boolean },
): Promise<ReactElement | null> {
	try {
		const { getArchivedVideo } = await import("@/lib/screencap-archive");
		const archived = await getArchivedVideo(videoId);
		if (!archived) return null;
		const [{ getCurrentUser }, { getSettings }, { notifyOwnerOfExpiredView }] =
			await Promise.all([
				import("@cap/database/auth/session"),
				import("@cap/database/screencap-settings"),
				import("@/lib/screencap-expired-view"),
			]);
		const [user, settings, requestHeaders] = await Promise.all([
			getCurrentUser().catch(() => null),
			getSettings(),
			headers(),
		]);
		notifyOwnerOfExpiredView({
			videoId,
			viewerUserId: user?.id ?? null,
			headers: requestHeaders,
		});
		// Expiry day: the recording date plus the retention, but never later than the archive time.
		const expiredAt = archived.recordedAt
			? new Date(
					Math.min(
						archived.recordedAt.getTime() + settings.freeRetentionDays * DAY_MS,
						archived.archivedAt.getTime(),
					),
				)
			: archived.archivedAt;
		return (
			<ExpiredVideoView
				key={videoId}
				title={archived.title}
				recordedAt={archived.recordedAt}
				expiredAt={expiredAt}
				isOwner={Boolean(user && String(user.id) === archived.ownerId)}
				retentionDays={settings.freeRetentionDays}
				compact={opts?.compact}
			/>
		);
	} catch (error) {
		console.error("[expired-video] could not check archive", error);
		return null;
	}
}

export async function isArchivedVideoId(videoId: string): Promise<boolean> {
	try {
		const { getArchivedVideo } = await import("@/lib/screencap-archive");
		return (await getArchivedVideo(videoId)) !== null;
	} catch {
		return false;
	}
}
