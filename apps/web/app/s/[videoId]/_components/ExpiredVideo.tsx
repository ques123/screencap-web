import { Logo } from "@cap/ui";
import { headers } from "next/headers";
import type { ReactElement } from "react";

export const EXPIRED_VIDEO_TITLE = "Video expired";

export function ExpiredVideoView({
	isOwner,
	retentionDays,
	compact = false,
}: {
	isOwner: boolean;
	retentionDays: number;
	compact?: boolean;
}) {
	const text = isOwner
		? `On the free plan, videos stay available for ${retentionDays} days.`
		: "It is no longer available. Ask the person who shared it to send it again.";
	if (compact) {
		return (
			<div className="flex flex-col gap-3 justify-center items-center px-6 min-h-screen text-center bg-black">
				<Logo className="w-auto h-7" white />
				<h1 className="text-lg font-semibold text-white">
					This video has expired
				</h1>
				<p className="max-w-sm text-sm leading-relaxed text-white/60">{text}</p>
				{isOwner && (
					<a
						href="/dashboard/settings/plan"
						target="_blank"
						rel="noreferrer"
						className="mt-2 rounded-full border border-gray-5 bg-gray-3 px-5 py-2 text-sm font-medium text-gray-12 transition-colors hover:bg-gray-6"
					>
						Upgrade to Pro
					</a>
				)}
			</div>
		);
	}
	return (
		<div className="flex flex-col justify-center items-center p-4 min-h-screen text-center">
			<Logo className="size-32" />
			<h1 className="mb-2 text-2xl font-semibold">This video has expired</h1>
			<div className="max-w-md text-gray-400">{text}</div>
			{isOwner && (
				<a
					href="/dashboard/settings/plan"
					className="mt-5 rounded-full bg-black px-6 py-3 text-sm font-semibold text-white"
				>
					Upgrade to Pro
				</a>
			)}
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
		return (
			<ExpiredVideoView
				key={videoId}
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
