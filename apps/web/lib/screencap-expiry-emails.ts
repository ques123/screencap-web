import "server-only";
import { db } from "@cap/database";
import { sendEmail } from "@cap/database/emails/config";
import {
	ScreencapExpiredView,
	screencapExpiredViewSubject,
} from "@cap/database/emails/screencap-expired-view";
import {
	ScreencapExpiryWarning,
	screencapExpiryWarningSubject,
} from "@cap/database/emails/screencap-expiry-warning";
import { screencapEmailLog } from "@cap/database/schema";
import { serverEnv } from "@cap/env";
import { and, desc, eq, gte } from "drizzle-orm";
import {
	createElement,
	type JSXElementConstructor,
	type ReactElement,
} from "react";

type Element = ReactElement<unknown, string | JSXElementConstructor<unknown>>;

const LOG_SETTLE_MS = 400;

/**
 * sendEmail returns void, so "no throw" counts as accepted unless the email log (written a moment
 * after the send) says the provider failed. Same approach as sendRemovalNotice.
 */
async function sendChecked(
	to: string,
	subject: string,
	react: Element,
): Promise<boolean> {
	const startedAt = new Date(Date.now() - 2000);
	try {
		await sendEmail({ email: to, subject, react });
	} catch (error) {
		console.error("[screencap-expiry] email failed", error);
		return false;
	}
	try {
		await new Promise((r) => setTimeout(r, LOG_SETTLE_MS));
		const [last] = await db()
			.select({ ok: screencapEmailLog.ok })
			.from(screencapEmailLog)
			.where(
				and(
					eq(screencapEmailLog.toEmail, to.slice(0, 255)),
					eq(screencapEmailLog.subject, subject.slice(0, 255)),
					gte(screencapEmailLog.at, startedAt),
				),
			)
			.orderBy(desc(screencapEmailLog.id))
			.limit(1);
		if (last && !last.ok) return false;
	} catch {
		// The log is advisory; no row means no evidence of failure.
	}
	return true;
}

const manageUrl = () =>
	`${serverEnv().WEB_URL}/dashboard/settings/notifications`;

export async function sendExpiryWarningEmail(input: {
	to: string;
	videos: {
		id: string;
		name: string;
		createdAt: Date;
		encrypted?: boolean;
	}[];
	retentionDays: number;
	/** The job's run time: no date in the email falls before the day after it. */
	sentAt?: Date;
}): Promise<boolean> {
	return sendChecked(
		input.to,
		screencapExpiryWarningSubject(input.videos.length, input.videos[0]?.name),
		createElement(ScreencapExpiryWarning, {
			email: input.to,
			videos: input.videos,
			retentionDays: input.retentionDays,
			webUrl: serverEnv().WEB_URL,
			sentAt: input.sentAt ?? new Date(),
			// No "disable this notification" link: there is no setting for this notice.
		}) as Element,
	);
}

export async function sendExpiredViewEmail(input: {
	to: string;
	videoName: string;
	/** When the video was recorded and when it expired, for the dates in the email. */
	recordedAt?: Date | null;
	expiredAt?: Date | null;
	retentionDays: number;
}): Promise<boolean> {
	return sendChecked(
		input.to,
		screencapExpiredViewSubject(input.videoName),
		createElement(ScreencapExpiredView, {
			email: input.to,
			videoName: input.videoName,
			recordedAt: input.recordedAt,
			expiredAt: input.expiredAt,
			retentionDays: input.retentionDays,
			webUrl: serverEnv().WEB_URL,
			manageNotificationsUrl: manageUrl(),
		}) as Element,
	);
}
