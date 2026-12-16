import "server-only";
import { db } from "@cap/database";
import { screencapSettings } from "@cap/database/schema";
import {
	getSettingRows,
	getSettings,
	getSettingsSync,
	mergeSettings,
	refreshSettings,
	type ScreencapSettingKey,
	type ScreencapSettings,
	settingSources,
} from "@cap/database/screencap-settings";
import { sql } from "drizzle-orm";
import { logAdminAction } from "./audit";

export type { ScreencapSettings };
export { getSettings, getSettingsSync };

const COUNTRY_RE = /^[A-Z]{2}$/;
const DOMAIN_RE = /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanList(
	label: string,
	values: unknown,
	normalize: (v: string) => string,
	valid: (v: string) => boolean,
): string[] {
	if (!Array.isArray(values)) throw new Error(`${label} must be a list`);
	const out: string[] = [];
	for (const raw of values) {
		if (typeof raw !== "string") throw new Error(`${label} must be text`);
		const v = normalize(raw.trim());
		if (!v) continue;
		if (!valid(v)) throw new Error(`${label}: "${raw}" is not valid`);
		if (!out.includes(v)) out.push(v);
	}
	return out;
}

function cleanLimit(label: string, v: unknown): number | null {
	if (v === null) return null;
	if (typeof v !== "number" || !Number.isFinite(v) || v <= 0)
		throw new Error(`${label} must be a number above 0, or empty for no limit`);
	return v;
}

/** Validates and normalises a settings patch. Throws an Error with a plain message. */
export function validateSettingsPatch(
	patch: Partial<ScreencapSettings>,
): Partial<ScreencapSettings> {
	const out: Partial<ScreencapSettings> = {};
	if (patch.signupMode !== undefined) {
		if (patch.signupMode !== "open" && patch.signupMode !== "allowlist")
			throw new Error("Sign-up mode must be open or allowlist");
		out.signupMode = patch.signupMode;
	}
	if (patch.allowedDomains !== undefined)
		out.allowedDomains = cleanList(
			"Allowed domains",
			patch.allowedDomains,
			(v) => v.toLowerCase(),
			(v) => DOMAIN_RE.test(v),
		);
	if (patch.blockedEmails !== undefined)
		out.blockedEmails = cleanList(
			"Blocked emails",
			patch.blockedEmails,
			(v) => v.toLowerCase(),
			(v) => (v.includes("@") ? EMAIL_RE.test(v) : DOMAIN_RE.test(v)),
		);
	if (patch.internalEmails !== undefined)
		out.internalEmails = cleanList(
			"Internal emails",
			patch.internalEmails,
			(v) => v.toLowerCase(),
			(v) => EMAIL_RE.test(v),
		);
	if (patch.blockedCountries !== undefined)
		out.blockedCountries = cleanList(
			"Blocked countries",
			patch.blockedCountries,
			(v) => v.toUpperCase(),
			(v) => COUNTRY_RE.test(v),
		);
	if (patch.maxRecordingMinutes !== undefined)
		out.maxRecordingMinutes = cleanLimit(
			"Max recording minutes",
			patch.maxRecordingMinutes,
		);
	if (patch.maxStorageHours !== undefined)
		out.maxStorageHours = cleanLimit(
			"Max storage hours",
			patch.maxStorageHours,
		);
	if (patch.proLaunchAt !== undefined) {
		if (patch.proLaunchAt === null) out.proLaunchAt = null;
		else {
			if (
				typeof patch.proLaunchAt !== "string" ||
				Number.isNaN(Date.parse(patch.proLaunchAt))
			)
				throw new Error("Launch date must be a valid date and time, or empty");
			out.proLaunchAt = new Date(patch.proLaunchAt).toISOString();
		}
	}
	if (patch.freeRetentionDays !== undefined) {
		if (
			typeof patch.freeRetentionDays !== "number" ||
			!Number.isInteger(patch.freeRetentionDays) ||
			patch.freeRetentionDays < 1
		)
			throw new Error(
				"Days a free video stays available must be a whole number, 1 or more",
			);
		out.freeRetentionDays = patch.freeRetentionDays;
	}
	return out;
}

const MINUTE_MS = 60 * 1000;
/** A launch time typed "now" is a little in the past by the time it is saved. */
const LAUNCH_GRACE_MS = 15 * MINUTE_MS;

export const LAUNCH_IN_PAST_MESSAGE =
	"The launch date cannot be in the past. Accounts created after it would move to the free plan and their older videos would start to expire. Use the current time or a later one.";

/**
 * Guards the paid-plan launch moment. Accounts created before it keep Pro at no charge, so moving
 * it back in time would put existing accounts on the free plan and expire their older videos.
 *
 * - null (switch the plan off) is always allowed.
 * - the same minute as the saved value means "unchanged": "keep" (the form re-sends the field on
 *   every save, at minute precision).
 * - a time up to 15 minutes ago is read as "now" and moved to the start of the next minute, so every
 *   account that exists at the moment of saving is still before it.
 * - anything older is refused.
 */
export function guardLaunchDate(
	nextIso: string | null,
	currentIso: string | null,
	nowMs: number = Date.now(),
): { action: "set"; value: string | null } | { action: "keep" } {
	if (nextIso === null) return { action: "set", value: null };
	const next = new Date(nextIso).getTime();
	const minute = (ms: number) => Math.floor(ms / MINUTE_MS);
	if (currentIso !== null) {
		const current = new Date(currentIso).getTime();
		if (!Number.isNaN(current) && minute(current) === minute(next))
			return { action: "keep" };
	}
	if (next >= nowMs)
		return { action: "set", value: new Date(next).toISOString() };
	if (next < nowMs - LAUNCH_GRACE_MS) throw new Error(LAUNCH_IN_PAST_MESSAGE);
	const nextMinute = (minute(nowMs) + 1) * MINUTE_MS;
	return { action: "set", value: new Date(nextMinute).toISOString() };
}

export async function updateSettings(
	patch: Partial<ScreencapSettings>,
	adminEmail: string,
): Promise<ScreencapSettings> {
	const clean = validateSettingsPatch(patch);
	// "Only these domains" with no domains would silently leave sign-up open.
	const current = await getSettings();
	if (clean.proLaunchAt !== undefined) {
		const guarded = guardLaunchDate(clean.proLaunchAt, current.proLaunchAt);
		if (guarded.action === "keep") delete clean.proLaunchAt;
		else clean.proLaunchAt = guarded.value;
	}
	const mode = clean.signupMode ?? current.signupMode;
	const domains = clean.allowedDomains ?? current.allowedDomains;
	if (mode === "allowlist" && domains.length === 0)
		throw new Error(
			"Add at least one allowed domain, or set sign-up to open to everyone.",
		);
	const keys = Object.keys(clean) as ScreencapSettingKey[];
	for (const key of keys) {
		const raw = clean[key];
		// A JSON null must be written as the JSON literal, not SQL NULL (the column is NOT NULL).
		const value = raw === null ? sql`CAST('null' AS JSON)` : raw;
		await db()
			.insert(screencapSettings)
			.values({ key, value, updatedBy: adminEmail })
			.onDuplicateKeyUpdate({ set: { value, updatedBy: adminEmail } });
	}
	const fresh = await refreshSettings();
	await logAdminAction({
		adminEmail,
		action: "settings.update",
		targetType: "settings",
		targetLabel: keys.join(", ") || null,
		details: { patch: clean },
	});
	return fresh;
}

/** For the settings page: which values come from the panel (DB row) and which from env. */
export async function getSettingSourcesForPanel(): Promise<
	Record<ScreencapSettingKey, "panel" | "env">
> {
	return settingSources(await getSettingRows());
}

export { mergeSettings };
