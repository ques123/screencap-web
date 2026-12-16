import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	plan: vi.fn(),
}));

vi.mock("@cap/database/auth/session", () => ({
	getCurrentUser: async () => ({
		id: "u1",
		name: "A",
		lastName: null,
		defaultOrgId: "o1",
		email: "a@b.co",
		image: null,
	}),
}));
vi.mock("@cap/utils", () => ({ userIsPro: () => false }));
vi.mock("@cap/web-backend", async () => {
	const { Context } = await import("effect");
	class ImageUploads extends Context.Tag("ImageUploads")<
		ImageUploads,
		{ resolveImageUrl: (v: string) => Effect.Effect<string> }
	>() {}
	return { ImageUploads };
});
vi.mock("@/lib/screencap-plan", () => ({ getScreencapPlan: mocks.plan }));

import { ImageUploads } from "@cap/web-backend";
import { resolveCurrentUser } from "@/app/Layout/current-user";

const run = () =>
	Effect.runPromise(
		resolveCurrentUser.pipe(
			Effect.provideService(ImageUploads, {
				resolveImageUrl: () => Effect.succeed("x"),
			} as never),
		),
	);

describe("resolveCurrentUser plan lookup", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.spyOn(console, "error").mockImplementation(() => {});
	});

	it("fails open as Pro (not launched) when the plan lookup throws", async () => {
		mocks.plan.mockRejectedValue(new Error("db down"));
		const u = await run();
		expect(u?.screencapPlan).toEqual({
			plan: "pro",
			reason: "not_launched",
			retentionDays: 14,
			subscription: null,
		});
		expect(console.error).toHaveBeenCalledTimes(1);
	});

	it("passes a real plan through", async () => {
		mocks.plan.mockResolvedValue({
			plan: "free",
			reason: "free",
			retentionDays: 14,
			subscription: null,
		});
		const u = await run();
		expect(u?.screencapPlan.plan).toBe("free");
	});
});
