import moment from "moment";

const DAY_MS = 86_400_000;

export type ExpiryKind = "today" | "soon" | "later";

export type ExpiryMark = {
	/** "Expires today", "Expires 16 December". */
	label: string;
	/** today: already due (the daily job archives it soon). soon: due within 24 hours. later: more than a day away. */
	kind: ExpiryKind;
};

/** Free-plan expiry of a video: from when it was recorded (createdAt), never from the editable display date. */
export function expiryDate(createdAt: Date | string, retentionDays: number) {
	return new Date(new Date(createdAt).getTime() + retentionDays * DAY_MS);
}

/** "29 December". English month names, the viewer's own time zone. */
export function formatLongDay(date: Date | string) {
	return moment(date).locale("en").format("D MMMM");
}

/** "15 Dec". */
export function formatShortDay(date: Date | string) {
	return moment(date).locale("en").format("D MMM");
}

export function expiryMark(
	createdAt: Date | string,
	retentionDays: number,
	now: number = Date.now(),
): ExpiryMark {
	const expires = expiryDate(createdAt, retentionDays);
	const msLeft = expires.getTime() - now;
	if (msLeft <= 0) return { label: "Expires today", kind: "today" };
	return {
		label: `Expires ${formatLongDay(expires)}`,
		kind: msLeft <= DAY_MS ? "soon" : "later",
	};
}

/** Videos recorded before this moment expire within the next 24 hours (or are already due). */
export function expiringSoonCutoff(
	retentionDays: number,
	now: number = Date.now(),
) {
	return new Date(now - Math.max(retentionDays - 1, 0) * DAY_MS);
}

export type ExpiryNotice = {
	count: number;
	/** ISO date: the latest expiry among those videos, never earlier than now. */
	by: string;
};

export function buildExpiryNotice(
	count: number,
	latestCreatedAt: Date | string | null,
	retentionDays: number,
	now: number = Date.now(),
): ExpiryNotice | null {
	if (count <= 0 || !latestCreatedAt) return null;
	const latest = expiryDate(latestCreatedAt, retentionDays).getTime();
	return { count, by: new Date(Math.max(latest, now)).toISOString() };
}

export function expiryNoticeLead(count: number, byLabel: string) {
	return count === 1
		? `1 video expires by ${byLabel}.`
		: `${count} videos expire by ${byLabel}.`;
}
