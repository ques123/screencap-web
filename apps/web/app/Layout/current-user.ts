import { getCurrentUser } from "@cap/database/auth/session";
import { userIsPro } from "@cap/utils";
import { ImageUploads } from "@cap/web-backend";
import { Effect } from "effect";
import { getScreencapPlan } from "@/lib/screencap-plan";

const FAIL_OPEN_PLAN = {
	plan: "pro" as const,
	reason: "not_launched" as const,
	retentionDays: 14,
	subscription: null,
};

export const resolveCurrentUser = Effect.gen(function* () {
	const imageUploads = yield* ImageUploads;

	return yield* Effect.promise(() => getCurrentUser()).pipe(
		Effect.flatMap(
			Effect.fn(function* (u) {
				if (!u) return null;
				const plan = yield* Effect.promise(() =>
					getScreencapPlan(u.id).catch((error) => {
						// Fail open: nobody is shown as free and no plan UI appears.
						console.error("[screencap-plan] plan lookup failed", error);
						return FAIL_OPEN_PLAN;
					}),
				);
				return {
					id: u.id,
					name: u.name,
					lastName: u.lastName,
					defaultOrgId: u.defaultOrgId,
					email: u.email,
					imageUrl: u.image
						? yield* imageUploads.resolveImageUrl(u.image)
						: null,
					isPro: userIsPro(u),
					screencapPlan: {
						plan: plan.plan,
						reason: plan.reason,
						retentionDays: plan.retentionDays,
						subscription: plan.subscription
							? {
									status: plan.subscription.status,
									cancelAtPeriodEnd: plan.subscription.cancelAtPeriodEnd,
									currentPeriodEnd:
										plan.subscription.currentPeriodEnd?.toISOString() ?? null,
								}
							: null,
					},
				};
			}),
		),
	);
});
