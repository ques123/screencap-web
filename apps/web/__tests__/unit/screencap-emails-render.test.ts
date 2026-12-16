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
) =>
	render(
		createElement(ScreencapExpiryWarning, {
			email: "a@b.co",
			videos,
			retentionDays,
			webUrl: WEB,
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

	it("says in full what expiry means, that nothing is deleted, and that Pro brings videos back", async () => {
		const one = textOf(await warn([{ ...vid(1), name: "Client walkthrough" }]));
		expect(one).toContain(
			"After that, its share link stops working and it leaves your library. You will not be able to watch, edit or download it.",
		);
		expect(one).toContain(
			"An expired video is not deleted. If you upgrade later, it comes back to your library and its link works again.",
		);
		expect(one).toContain(
			"Or keep a copy yourself: download it from your library before 16 December.",
		);
		const many = textOf(await warn([vid(1), vid(2), vid(3)]));
		expect(many).toContain(
			"After that, their share links stop working and they leave your library. You will not be able to watch, edit or download them.",
		);
		expect(many).toContain(
			"Expired videos are not deleted. If you upgrade later, they come back to your library and their links work again.",
		);
		expect(many).toContain(
			"Or keep copies yourself: download them from your library before 16 December.",
		);
		expect(many).not.toContain("encrypted");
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
			// The warning says outright that expired videos are NOT deleted; that is the only
			// allowed use of the word.
			const text = textOf(html).replace(/\bnot deleted\b/g, "kept");
			for (const re of FORBIDDEN) expect(text).not.toMatch(re);
			expect(screencapExpiryWarningSubject(n, "x")).not.toMatch(/—/);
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
		for (const re of FORBIDDEN) expect(text).not.toMatch(re);
	});
});
