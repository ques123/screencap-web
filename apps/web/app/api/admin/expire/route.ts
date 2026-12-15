import { serverEnv } from "@cap/env";
import { runExpiry } from "@/lib/screencap-expiry";
import { isCronAuthorized, notFound } from "../_guard";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: Request) {
	if (!isCronAuthorized(request.headers.get("x-screencap-cron")))
		return notFound();
	try {
		const flag = serverEnv().SCREENCAP_EXPIRY_DRY_RUN;
		const dryRun = flag === "1" || flag === "true";
		return Response.json(await runExpiry({ dryRun }));
	} catch (e) {
		return Response.json(
			{ error: e instanceof Error ? e.message : "expire failed" },
			{ status: 500 },
		);
	}
}
