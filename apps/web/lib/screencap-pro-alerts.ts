import "server-only";
import { db } from "@cap/database";
import { screencapSubscriptions, users, videos } from "@cap/database/schema";
import { serverEnv } from "@cap/env";
import { and, count, eq, isNull, notInArray, or } from "drizzle-orm";
import { telegramAlert } from "@/lib/screencap-admin/audit";

/**
 * Founder Telegram alerts for the Pro funnel (same ops chat and bot as the sign-up alerts: the
 * TELEGRAM_ALERT_* pair, @ScreencapCoBot). Modelled on BulkUnfollow's events-api/alerts.py:
 *
 *   👀 a free-plan user opened the upgrade screen (/dashboard/settings/plan), once per user per hour
 *   💰 a new paying customer (their subscription became live), once per transition
 *
 * Nothing here ever throws into the request that triggered it. Plain text, no parse_mode.
 */

type UserId = typeof users.$inferSelect.id;

const LIVE_STATUSES = ["active", "trialing", "past_due"];
const VIEW_WINDOW_MS = 3600 * 1000;

/** Where the upgrade screen was opened from: `?from=` on the links into the plan page. */
export const UPGRADE_SOURCES: Record<string, string> = {
	sidebar: "the plan box in the sidebar",
	library: "the expiry notice in the library",
	settings: "Account settings",
	expired: "an expired video page",
	"warning-email": "the expiry warning email",
	"expired-email": "the someone-tried-to-watch email",
};

// One process serves the app, so an in-memory window is enough; a restart can repeat one alert.
const lastView = new Map<string, number>();

/** True if this user's upgrade-view alert has not fired in the last hour; records it. */
export function claimUpgradeView(userId: string, now = Date.now()): boolean {
	const last = lastView.get(userId);
	if (last !== undefined && now - last < VIEW_WINDOW_MS) return false;
	if (lastView.size > 5000)
		for (const [k, t] of lastView)
			if (now - t >= VIEW_WINDOW_MS) lastView.delete(k);
	lastView.set(userId, now);
	return true;
}

export type AlertPerson = {
	id: string;
	name: string | null;
	email: string | null;
	createdAt: Date | null;
	videoCount: number | null;
};

function joinedAgo(createdAt: Date | null, now: number): string | null {
	if (!createdAt) return null;
	const s = Math.max(0, Math.floor((now - createdAt.getTime()) / 1000));
	for (const [unit, n] of [
		["day", 86400],
		["hour", 3600],
		["min", 60],
	] as const) {
		if (s >= n) {
			const k = Math.floor(s / n);
			return `joined ${k} ${unit}${k === 1 ? "" : "s"} ago`;
		}
	}
	return "joined just now";
}

function oneLine(v: string | null | undefined, max = 80): string | null {
	if (!v) return null;
	const s = v.split(/\s+/).join(" ").trim().slice(0, max);
	return s || null;
}

function who(p: AlertPerson): string {
	return oneLine(p.name) ?? oneLine(p.email) ?? "A user";
}

/** The lines under the headline: name and email, account age and videos, admin link. */
function card(p: AlertPerson, now: number, webUrl: string): string[] {
	const lines: string[] = [];
	const ident = [oneLine(p.name), oneLine(p.email, 120)].filter(Boolean);
	if (ident.length) lines.push(ident.join(" · "));
	const ctx = [
		joinedAgo(p.createdAt, now),
		p.videoCount === null
			? null
			: `${p.videoCount} video${p.videoCount === 1 ? "" : "s"}`,
	].filter(Boolean);
	if (ctx.length) lines.push(ctx.join(" · "));
	lines.push(`${webUrl}/dashboard/admin/users/${p.id}`);
	return lines;
}

export function upgradeViewText(
	p: AlertPerson,
	from: string | null | undefined,
	now: number,
	webUrl: string,
): string {
	const where = from ? UPGRADE_SOURCES[from] : undefined;
	const via = where ? ` from ${where}` : "";
	return [
		"👀 Opened the upgrade screen",
		"",
		`${who(p)} (free plan) opened the Pro page${via}.`,
		"",
		...card(p, now, webUrl),
	].join("\n");
}

export type SalePrice = {
	unitAmount: number | null;
	currency: string | null;
	interval: string | null;
};

export function saleText(
	p: AlertPerson,
	price: SalePrice,
	now: number,
	webUrl: string,
): string {
	const money =
		typeof price.unitAmount === "number"
			? `${(price.unitAmount / 100).toFixed(2)} ${(price.currency ?? "").toUpperCase()}`.trim()
			: "?";
	const per = price.interval ? ` a ${price.interval}` : "";
	return [`💰 New Pro sale: ${money}${per}`, "", ...card(p, now, webUrl)].join(
		"\n",
	);
}

async function loadPerson(userId: string): Promise<AlertPerson> {
	const p: AlertPerson = {
		id: userId,
		name: null,
		email: null,
		createdAt: null,
		videoCount: null,
	};
	try {
		const [u] = await db()
			.select({
				name: users.name,
				lastName: users.lastName,
				email: users.email,
				createdAt: users.created_at,
			})
			.from(users)
			.where(eq(users.id, userId as UserId))
			.limit(1);
		if (u) {
			p.name =
				[u.name, u.lastName].filter((x) => x && x.trim()).join(" ") || null;
			p.email = u.email ?? null;
			p.createdAt = u.createdAt ?? null;
		}
		const [v] = await db()
			.select({ n: count() })
			.from(videos)
			.where(eq(videos.ownerId, userId as UserId));
		p.videoCount = v ? Number(v.n) : null;
	} catch (error) {
		console.warn("[screencap-pro-alerts] person lookup failed", error);
	}
	return p;
}

type Deps = {
	loadPerson: (userId: string) => Promise<AlertPerson>;
	send: (text: string) => Promise<void>;
	now: () => number;
	webUrl: () => string;
};

const defaultDeps: Deps = {
	loadPerson,
	send: telegramAlert,
	now: () => Date.now(),
	webUrl: () => serverEnv().WEB_URL,
};

/** Free user opened the plan page. Never throws. */
export async function alertUpgradeView(
	userId: string,
	from: string | null | undefined,
	deps: Partial<Deps> = {},
): Promise<void> {
	const d = { ...defaultDeps, ...deps };
	try {
		if (!claimUpgradeView(userId, d.now())) return;
		const p = await d.loadPerson(userId);
		await d.send(upgradeViewText(p, from, d.now(), d.webUrl()));
	} catch (error) {
		console.warn("[screencap-pro-alerts] upgrade-view alert failed", error);
	}
}

/**
 * Atomically moves the stored status from "not live" (none, canceled, incomplete, ...) to `status`.
 * True only for the one caller that made the change, so the webhook and the plan page's own sync
 * cannot both alert for the same payment. Call only with a live status.
 */
export async function claimNewSale(
	userId: string,
	status: string,
): Promise<boolean> {
	if (!LIVE_STATUSES.includes(status)) return false;
	const [res] = await db()
		.update(screencapSubscriptions)
		.set({ status })
		.where(
			and(
				eq(screencapSubscriptions.userId, userId as UserId),
				or(
					isNull(screencapSubscriptions.status),
					notInArray(screencapSubscriptions.status, LIVE_STATUSES),
				),
			),
		);
	return (
		((res as { affectedRows?: number } | undefined)?.affectedRows ?? 0) > 0
	);
}

/** New paying customer. Never throws. */
export async function alertNewSale(
	userId: string,
	price: SalePrice,
	deps: Partial<Deps> = {},
): Promise<void> {
	const d = { ...defaultDeps, ...deps };
	try {
		const p = await d.loadPerson(userId);
		await d.send(saleText(p, price, d.now(), d.webUrl()));
	} catch (error) {
		console.warn("[screencap-pro-alerts] sale alert failed", error);
	}
}
