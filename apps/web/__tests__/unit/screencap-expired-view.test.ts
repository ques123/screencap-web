import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: (fn: () => unknown) => fn() }));
vi.mock("@cap/database", () => ({ db: () => ({}) }));
vi.mock("@cap/database/schema", () => ({ users: {} }));
vi.mock("@cap/database/screencap-settings", () => ({ getSettings: vi.fn() }));
vi.mock("@/lib/screencap-archive", () => ({
	claimExpiredViewNotice: vi.fn(),
	getArchivedVideo: vi.fn(),
}));
vi.mock("@/lib/screencap-expiry-emails", () => ({
	sendExpiredViewEmail: vi.fn(),
}));
vi.mock("@/lib/screencap-plan", () => ({ getScreencapPlan: vi.fn() }));
vi.mock("@/lib/screencap-admin/access", () => ({
	isAdminEmail: (e: string | null | undefined) => e === "admin@example.com",
}));

import {
	type ExpiredViewDeps,
	notifyOwnerOfExpiredView,
} from "@/lib/screencap-expired-view";

const BROWSER =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15";

const headers = (h: Record<string, string>) => ({
	get: (name: string) => h[name.toLowerCase()] ?? null,
});

function setup(over?: Partial<ExpiredViewDeps>, owner = { pause: false }) {
	const sendEmail = vi.fn(async () => true);
	const claim = vi.fn(async () => true);
	const deps: Partial<ExpiredViewDeps> = {
		getArchivedVideo: async () => ({
			videoId: "v1",
			ownerId: "owner",
			title: "My demo",
			archivedAt: new Date("2026-12-15T10:00:00Z"),
			recordedAt: new Date("2026-12-01T09:00:00Z"),
			state: "archived",
		}),
		getUser: async (id) =>
			id === "owner"
				? {
						email: "owner@example.com",
						preferences: owner.pause
							? ({ notifications: { pauseViews: true } } as never)
							: null,
					}
				: id === "admin"
					? { email: "admin@example.com", preferences: null }
					: { email: "viewer@example.com", preferences: null },
		isOwnerPro: async () => false,
		getRetentionDays: async () => 14,
		claim,
		sendEmail,
		schedule: (work) => work(),
		...over,
	};
	return { deps, sendEmail, claim };
}

const run = (
	s: ReturnType<typeof setup>,
	h: Record<string, string> = { "user-agent": BROWSER },
	viewerUserId: string | null = null,
) =>
	notifyOwnerOfExpiredView(
		{ videoId: "v1", viewerUserId, headers: headers(h) },
		s.deps,
	);

describe("notifyOwnerOfExpiredView", () => {
	beforeEach(() => vi.clearAllMocks());

	it("emails the owner for a normal anonymous view", async () => {
		const s = setup();
		await run(s);
		expect(s.claim).toHaveBeenCalledWith("v1");
		expect(s.sendEmail).toHaveBeenCalledWith({
			to: "owner@example.com",
			videoName: "My demo",
			recordedAt: new Date("2026-12-01T09:00:00Z"),
			expiredAt: new Date("2026-12-15T10:00:00Z"),
			retentionDays: 14,
		});
	});

	it("skips the owner", async () => {
		const s = setup();
		await run(s, { "user-agent": BROWSER }, "owner");
		expect(s.claim).not.toHaveBeenCalled();
		expect(s.sendEmail).not.toHaveBeenCalled();
	});

	it("skips an admin", async () => {
		const s = setup();
		await run(s, { "user-agent": BROWSER }, "admin");
		expect(s.claim).not.toHaveBeenCalled();
		expect(s.sendEmail).not.toHaveBeenCalled();
	});

	it.each([
		"",
		"Slackbot-LinkExpanding 1.0",
		"Googlebot/2.1",
		"curl/8.4.0",
		"python-requests/2.31",
		"UptimeMonitoring",
		"HeadlessChrome/120",
	])("skips bot user agent %j", async (ua) => {
		const s = setup();
		await run(s, ua ? { "user-agent": ua } : {});
		expect(s.claim).not.toHaveBeenCalled();
		expect(s.sendEmail).not.toHaveBeenCalled();
	});

	it.each<Record<string, string>>([
		{ purpose: "prefetch" },
		{ "sec-purpose": "prefetch;prerender" },
		{ "next-router-prefetch": "1" },
		{ "x-middleware-prefetch": "1" },
	])("skips prefetch requests %j", async (extra) => {
		const s = setup();
		await run(s, { "user-agent": BROWSER, ...extra });
		expect(s.claim).not.toHaveBeenCalled();
		expect(s.sendEmail).not.toHaveBeenCalled();
	});

	it("respects the paused view-notification preference", async () => {
		const s = setup(undefined, { pause: true });
		await run(s);
		expect(s.claim).not.toHaveBeenCalled();
		expect(s.sendEmail).not.toHaveBeenCalled();
	});

	it("does not email when the 24 hour limit blocks the claim", async () => {
		const s = setup({ claim: vi.fn(async () => false) });
		await run(s);
		expect(s.sendEmail).not.toHaveBeenCalled();
	});

	it("does not email an owner who is on Pro", async () => {
		const s = setup({ isOwnerPro: async () => true });
		await run(s);
		expect(s.sendEmail).not.toHaveBeenCalled();
	});

	it("never throws", async () => {
		const s = setup({
			getArchivedVideo: async () => {
				throw new Error("db down");
			},
		});
		await expect(run(s)).resolves.toBeUndefined();
	});
});
