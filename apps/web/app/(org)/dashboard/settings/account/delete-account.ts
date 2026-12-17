"use server";

import { getCurrentUser } from "@cap/database/auth/session";
import {
	type DeleteResult,
	type DeletionState,
	deleteOwnAccount,
	getDeletionState,
} from "@/lib/screencap-account-deletion";

const inFlight = new Set<string>();

export async function loadDeletionState(): Promise<DeletionState | null> {
	const user = await getCurrentUser();
	if (!user) return null;
	return getDeletionState({ id: String(user.id), email: user.email });
}

export async function deleteMyAccount(
	typedEmail: string,
): Promise<DeleteResult> {
	const user = await getCurrentUser();
	if (!user) return { ok: false, error: "You are signed out. Sign in again." };
	const id = String(user.id);
	if (inFlight.has(id))
		return { ok: false, error: "Already deleting. Give it a moment." };
	inFlight.add(id);
	try {
		return await deleteOwnAccount(id, String(typedEmail ?? ""));
	} catch (error) {
		console.error("[screencap-delete] failed", error);
		return {
			ok: false,
			error: "Something went wrong. Your account was not deleted.",
		};
	} finally {
		inFlight.delete(id);
	}
}
