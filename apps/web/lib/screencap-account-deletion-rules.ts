/** Same list as PRO_SUBSCRIPTION_STATUSES in screencap-plan.ts (that module is server-only). */
export const LIVE_SUBSCRIPTION_STATUSES: readonly string[] = [
	"active",
	"trialing",
	"past_due",
];

export type SubscriptionRow = {
	stripeSubscriptionId: string | null;
	status: string | null;
	cancelAtPeriodEnd: boolean | null;
	currentPeriodEnd?: Date | null;
} | null;

/**
 * Why the account cannot be deleted right now, or null when it can.
 * - "paying": a Pro subscription is live and will renew. The owner cancels it first (billing portal).
 * - "admin": admin accounts are protected; they are removed by hand.
 */
export type DeletionBlock = "paying" | "admin" | null;

/** Pure: a subscription that is live and not already set to end blocks deletion. */
export function isRenewingSubscription(row: SubscriptionRow): boolean {
	return Boolean(
		row?.stripeSubscriptionId &&
			row.status &&
			LIVE_SUBSCRIPTION_STATUSES.includes(row.status) &&
			!row.cancelAtPeriodEnd,
	);
}

/** Pure: case and surrounding spaces do not matter when the owner types their email to confirm. */
export function emailConfirmed(typed: string, email: string): boolean {
	const a = typed.trim().toLowerCase();
	return a.length > 0 && a === email.trim().toLowerCase();
}

function joinedAgo(createdAt: Date, now: number): string {
	const days = Math.floor((now - createdAt.getTime()) / 86400000);
	if (days >= 1) return `joined ${days} day${days === 1 ? "" : "s"} ago`;
	const hours = Math.floor((now - createdAt.getTime()) / 3600000);
	return hours >= 1
		? `joined ${hours} hour${hours === 1 ? "" : "s"} ago`
		: "joined just now";
}

/** Pure: the message for the founder alert bot (TELEGRAM_ALERT_*), plain text. */
export function deletionAlertText(p: {
	name: string | null;
	email: string;
	createdAt: Date;
	recordings: number;
	plan: string;
	now: number;
}): string {
	const ident = [p.name?.split(/\s+/).join(" ").trim() || null, p.email]
		.filter(Boolean)
		.join(" · ");
	return [
		"🗑️ Account deleted",
		"",
		`${ident} deleted their Screencap account.`,
		"",
		`${joinedAgo(p.createdAt, p.now)} · ${p.recordings} recording${p.recordings === 1 ? "" : "s"} · ${p.plan}`,
	].join("\n");
}
