import { getCurrentUser } from "@cap/database/auth/session";
import { userDesktopApps } from "@cap/database/screencap-clients";
import type { Metadata } from "next";
import { RecordVideoPage } from "./RecordVideoPage";

export const metadata: Metadata = {
	title: "New recording",
};

export default async function RecordVideoRoute() {
	const user = await getCurrentUser();
	const apps = user ? await userDesktopApps(user.id).catch(() => null) : null;
	return <RecordVideoPage hasWindowsApp={apps?.windows ?? false} />;
}
