import type { Metadata } from "next";
import { CliApiKeys } from "./components/CliApiKeys";
import { DeleteAccount } from "./components/DeleteAccount";
import { loadDeletionState } from "./delete-account";
import { Settings } from "./Settings";
import { listCliApiKeys } from "./server";

export const metadata: Metadata = {
	title: "Settings — Screencap",
};

export default async function SettingsPage() {
	// A failed key query must not 500 the whole settings page, but it also must not render as
	// an empty list, which would hide still-active keys the user may need to revoke.
	const [cliApiKeys, deletion] = await Promise.all([
		listCliApiKeys().catch(() => null),
		loadDeletionState().catch((error) => {
			console.error("[screencap-delete] state failed", error);
			return null;
		}),
	]);
	return (
		<>
			<Settings />
			<CliApiKeys
				initialKeys={cliApiKeys ?? []}
				loadFailed={cliApiKeys === null}
			/>
			<DeleteAccount state={deletion} />
		</>
	);
}
