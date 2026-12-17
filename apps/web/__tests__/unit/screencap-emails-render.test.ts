import { render } from "@react-email/render";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import {
	ScreencapExpiredView,
	screencapExpiredViewSubject,
} from "../../../../packages/database/emails/screencap-expired-view";
import {
	EXPIRY_WARNING_MAX_LISTED,
	ScreencapExpiryWarning,
	screencapExpiryWarningSubject,
} from "../../../../packages/database/emails/screencap-expiry-warning";

const WEB = "https://screencap.co";
const FORBIDDEN = [/deleted/i, /restore/i, /recover/i, /—/, /–/];
// Nothing may say or hint that an expired video returns if the owner upgrades.
const NO_COMING_BACK = [
	/come[s]? back/i,
	/works? again/i,
	/not deleted/i,
	/upgrade later/i,
	/bring/i,
	/archiv/i,
];

const textOf = (html: string) =>
	html
		.replace(/<style[\s\S]*?<\/style>/g, "")
		.replace(/<[^>]+>/g, " ")
		.replace(/&nbsp;|&#160;/g, " ")
		.replace(/\s+/g, " ");

const warn = async (
	videos: {
		id: string;
		name: string;
		createdAt: Date;
		encrypted?: boolean;
	}[],
	retentionDays = 14,
	sentAt?: Date,
) =>
	render(
		createElement(ScreencapExpiryWarning, {
			email: "a@b.co",
			videos,
			retentionDays,
			webUrl: WEB,
			sentAt,
		}),
	);

const vid = (i: number, createdAt = "2026-12-02T08:00:00Z") => ({
	id: `v${i}`,
	name: `Video ${i}`,
	createdAt: new Date(createdAt),
});

describe("expiry warning email", () => {
	it("one video: singular copy, dates, no list, no disable link", async () => {
		const html = await warn([{ ...vid(1), name: "Client walkthrough" }]);
		const text = textOf(html);
		expect(screencapExpiryWarningSubject(1, "Client walkthrough")).toBe(
			'Your video "Client walkthrough" expires tomorrow',
		);
		expect(text).toContain("Client walkthrough expires tomorrow");
		expect(text).toContain(
			"You recorded it on 2 December. On the free plan, videos expire 14 days after you record them, so it expires on 16 December.",
		);
		expect(text).toContain("Recorded 2 Dec");
		expect(text).toContain("Day 14: expires 16 Dec");
		expect(text).toContain("Upgrade to Pro, $5 a month");
		expect(text).toContain("Cancel any time.");
		expect(text).toContain("On Pro, videos do not expire.");
		expect(text).toContain("because you own this video.");
		expect(text).not.toContain("Expires tomorrow");
		expect(text).not.toMatch(/disable|turn off/i);
		expect(html).not.toContain("/dashboard/settings/notifications");
		expect(html).toContain(`src="${WEB}/screencap/email-header.jpg"`);
		expect(html).toMatch(/<img[^>]*alt="Screencap"/);
		expect(html).toContain("BricolageGrotesque-Variable.woff2");
		expect(html.match(/<td[^>]*height="16"/g)).toHaveLength(14);
		expect((html.match(/background-color:#FF4A2E/g) ?? []).length).toBe(1);
	});

	it("several videos: plural copy, one tag per video", async () => {
		const html = await warn([vid(1), vid(2), vid(3)]);
		const text = textOf(html);
		expect(screencapExpiryWarningSubject(3)).toBe(
			"3 of your videos expire tomorrow",
		);
		expect(text).toContain("3 of your videos expire tomorrow");
		expect(text).toContain("These expire on 16 December.");
		expect(text.match(/Expires tomorrow/g)).toHaveLength(3);
		expect(text).toContain("because you own these videos.");
		expect(html).toContain(`href="${WEB}/s/v2"`);
	});

	it("videos recorded on different days show a true range", async () => {
		const html = await warn([
			vid(1, "2026-12-02T08:00:00Z"),
			vid(2, "2026-12-04T08:00:00Z"),
		]);
		const text = textOf(html);
		expect(text).toContain("These expire from 16 to 18 December.");
		expect(text).toContain("Recorded 2 to 4 Dec");
		expect(text).toContain("Day 14: expires 16 to 18 Dec");
	});

	it("caps the list at 10 names and says how many more", async () => {
		const html = await warn(Array.from({ length: 13 }, (_, i) => vid(i + 1)));
		const text = textOf(html);
		expect(EXPIRY_WARNING_MAX_LISTED).toBe(10);
		expect(text.match(/Expires tomorrow/g)).toHaveLength(10);
		expect(text).toContain("and 3 more");
		expect(text).toContain("Video 10");
		expect(text).not.toContain("Video 11");
	});

	it("says in full what expiry means and offers a download, without saying videos can come back", async () => {
		const one = textOf(await warn([{ ...vid(1), name: "Client walkthrough" }]));
		expect(one).toContain(
			"After that, its share link stops working and it leaves your library. You will not be able to watch, edit or download it.",
		);
		expect(one).toContain(
			"Or keep a copy yourself: download it from your library before 16 December.",
		);
		const many = textOf(await warn([vid(1), vid(2), vid(3)]));
		expect(many).toContain(
			"After that, their share links stop working and they leave your library. You will not be able to watch, edit or download them.",
		);
		expect(many).toContain(
			"Or keep copies yourself: download them from your library before 16 December.",
		);
		expect(many).not.toContain("encrypted");
		for (const text of [one, many])
			for (const re of NO_COMING_BACK) expect(text).not.toMatch(re);
	});

	it("only offers a download for videos that can be downloaded", async () => {
		const allEncrypted = textOf(
			await warn([
				{ ...vid(1), encrypted: true },
				{ ...vid(2), encrypted: true },
			]),
		);
		expect(allEncrypted).not.toMatch(/download them from your library/);
		// the consequence line still says they cannot download after expiry
		expect(allEncrypted).toContain("watch, edit or download them");
		const mixed = textOf(await warn([{ ...vid(1), encrypted: true }, vid(2)]));
		expect(mixed).toContain(
			"download them from your library before 16 December. End-to-end encrypted recordings cannot be downloaded.",
		);
		const oneEncrypted = textOf(await warn([{ ...vid(1), encrypted: true }]));
		expect(oneEncrypted).not.toMatch(/download it from your library/);
	});

	it("has no forbidden words or dashes", async () => {
		for (const n of [1, 2, 13]) {
			const html = await warn(Array.from({ length: n }, (_, i) => vid(i + 1)));
			const text = textOf(html);
			for (const re of [...FORBIDDEN, ...NO_COMING_BACK])
				expect(text).not.toMatch(re);
			expect(screencapExpiryWarningSubject(n, "x")).not.toMatch(/—/);
		}
	});
});

describe("expiry warning email after Pro ends", () => {
	// The daily job runs at 02:00 UTC and expires a warned video at its next run.
	const SENT = new Date("2026-12-17T02:00:00Z");

	it("a video still inside its 14 days keeps its normal date", async () => {
		const text = textOf(
			await warn(
				[{ ...vid(1, "2026-12-04T08:00:00Z"), name: "Client walkthrough" }],
				14,
				SENT,
			),
		);
		expect(text).toContain(
			"You recorded it on 4 December. On the free plan, videos expire 14 days after you record them, so it expires on 18 December.",
		);
		expect(text).toContain("Day 14: expires 18 Dec");
		expect(text).not.toContain("free plan now");
	});

	it("one older video: says it expires tomorrow, never a date that has passed", async () => {
		const text = textOf(
			await warn(
				[{ ...vid(1, "2026-10-02T08:00:00Z"), name: "Client walkthrough" }],
				14,
				SENT,
			),
		);
		expect(text).toContain("Client walkthrough expires tomorrow");
		expect(text).toContain(
			"You recorded it on 2 October. On the free plan, videos expire 14 days after you record them. Your account is on the free plan now and this video is older than that, so it expires on 18 December.",
		);
		expect(text).toContain("Recorded 2 Oct");
		expect(text).toContain("Expires 18 Dec");
		expect(text).toContain(
			"Or keep a copy yourself: download it from your library before 18 December.",
		);
		// recorded + 14 days = 16 October, which had already gone
		expect(text).not.toContain("16 October");
		expect(text).not.toContain("16 Oct");
		expect(text).not.toContain("Day 14");
	});

	it("several older videos: one date, tomorrow", async () => {
		const text = textOf(
			await warn(
				[
					vid(1, "2026-09-10T08:00:00Z"),
					vid(2, "2026-10-02T08:00:00Z"),
					vid(3, "2026-11-20T08:00:00Z"),
				],
				14,
				SENT,
			),
		);
		expect(text).toContain(
			"On the free plan, videos expire 14 days after you record them. Your account is on the free plan now and these videos are older than that, so they expire on 18 December.",
		);
		expect(text).toContain("Recorded 10 Sep to 20 Nov");
		expect(text).toContain("Expires 18 Dec");
		expect(text).toContain(
			"Or keep copies yourself: download them from your library before 18 December.",
		);
		expect(text).not.toMatch(/24 September|16 October|4 December/);
	});

	it("older and newer videos together: the range starts tomorrow", async () => {
		const text = textOf(
			await warn(
				[vid(1, "2026-10-02T08:00:00Z"), vid(2, "2026-12-05T08:00:00Z")],
				14,
				SENT,
			),
		);
		expect(text).toContain(
			"Your account is on the free plan now and some of these videos are older than that. These expire from 18 to 19 December.",
		);
		expect(text).toContain("Expires 18 to 19 Dec");
		expect(text).not.toContain("16 October");
	});

	it("has no forbidden words or dashes", async () => {
		const old = (i: number) => vid(i, "2026-10-02T08:00:00Z");
		for (const videos of [
			[old(1)],
			[old(1), old(2)],
			[old(1), vid(2, "2026-12-05T08:00:00Z")],
		]) {
			const text = textOf(await warn(videos, 14, SENT));
			for (const re of [...FORBIDDEN, ...NO_COMING_BACK])
				expect(text).not.toMatch(re);
		}
	});
});

describe("someone tried to watch email", () => {
	const view = (extra: Record<string, unknown> = {}) =>
		render(
			createElement(ScreencapExpiredView, {
				email: "a@b.co",
				videoName: "Client walkthrough",
				recordedAt: new Date("2026-12-01T09:00:00Z"),
				expiredAt: new Date("2026-12-15T10:00:00Z"),
				retentionDays: 14,
				webUrl: WEB,
				manageNotificationsUrl: `${WEB}/dashboard/settings/notifications`,
				...extra,
			}),
		);

	it("shows the name, both dates and the settings link", async () => {
		const html = await view();
		const text = textOf(html);
		expect(screencapExpiredViewSubject("Client walkthrough")).toBe(
			"Someone tried to watch Client walkthrough",
		);
		expect(text).toContain("Someone tried to watch Client walkthrough");
		expect(text).toContain(
			"They opened its link and saw a page saying the video has expired. It was recorded on 1 December and expired on 15 December.",
		);
		expect(text).toContain("Recorded 1 Dec");
		expect(text).toContain("Expired 15 Dec");
		expect(text).toContain(
			"On the free plan, videos are available for 14 days. On Pro, videos do not expire.",
		);
		expect(text).toContain("Disable this notification");
		expect(html).toContain(`href="${WEB}/dashboard/settings/notifications"`);
		expect(html.match(/<td[^>]*height="16"/g)).toHaveLength(14);
	});

	it("leaves the dates out when it does not have them", async () => {
		const text = textOf(await view({ recordedAt: null, expiredAt: null }));
		expect(text).toContain("saying the video has expired.");
		expect(text).not.toContain("recorded on");
		expect(text).not.toContain("Recorded ");
	});

	it("has no forbidden words or dashes", async () => {
		const text = textOf(await view());
		for (const re of [...FORBIDDEN, ...NO_COMING_BACK])
			expect(text).not.toMatch(re);
	});
});
