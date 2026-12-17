"use client";

import {
	Button,
	Card,
	CardDescription,
	CardTitle,
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Input,
} from "@cap/ui";
import { AlertTriangle, Check, Copy, CreditCard, Trash2 } from "lucide-react";
import { signOut } from "next-auth/react";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { resetUser } from "@/app/utils/analytics";
import type { DeletionState } from "@/lib/screencap-account-deletion";
import { emailConfirmed } from "@/lib/screencap-account-deletion-rules";
import { deleteMyAccount } from "../delete-account";
import {
	AccountGoodbye,
	type GoodbyeOutcome,
	preloadGoodbyeArt,
} from "./AccountGoodbye";

function longDate(iso: string) {
	return new Date(iso).toLocaleDateString(undefined, {
		day: "numeric",
		month: "long",
		year: "numeric",
	});
}

export function DeleteAccount({ state }: { state: DeletionState | null }) {
	const [open, setOpen] = useState(false);
	const [understood, setUnderstood] = useState(false);
	const [typed, setTyped] = useState("");
	const [copied, setCopied] = useState(false);
	const [show, setShow] = useState<null | {
		outcome: GoodbyeOutcome;
		focus: { x: number; y: number } | null;
	}>(null);
	const [portalBusy, setPortalBusy] = useState(false);
	const cardRef = useRef<HTMLDivElement>(null);
	const checkId = useId();
	const inputId = useId();

	if (!state) return null;
	const email = state.email;
	const confirmed = understood && emailConfirmed(typed, email);
	const paying = state.block === "paying";
	const admin = state.block === "admin";

	const focusPoint = () => {
		const r = cardRef.current?.getBoundingClientRect();
		return r ? { x: r.right - 90, y: r.top + r.height / 2 } : null;
	};

	const reset = () => {
		setUnderstood(false);
		setTyped("");
	};

	const launch = async (drill: boolean) => {
		const focus = focusPoint();
		setOpen(false);
		setShow({ outcome: drill ? "drill" : "pending", focus });
		if (drill) return;
		const res = await deleteMyAccount(typed).catch(() => ({
			ok: false as const,
			error: "Could not reach Screencap. Your account was not deleted.",
		}));
		if (res.ok) {
			resetUser();
			await signOut({ redirect: false }).catch(() => undefined);
			setShow({ outcome: "deleted", focus });
		} else {
			setShow(null);
			toast.error(res.error);
			setOpen(true);
		}
	};

	const leave = (outcome: "deleted" | "drill") => {
		if (outcome === "deleted") {
			window.location.assign("/");
			return;
		}
		setShow(null);
		reset();
	};

	const openPortal = async () => {
		setPortalBusy(true);
		try {
			const res = await fetch("/api/screencap/billing/portal", {
				method: "POST",
			});
			const data = (await res.json().catch(() => null)) as {
				url?: string;
				error?: string;
			} | null;
			if (data?.url) window.location.assign(data.url);
			else toast.error(data?.error ?? "Could not open billing.");
		} finally {
			setPortalBusy(false);
		}
	};

	const copyEmail = async () => {
		await navigator.clipboard.writeText(email).catch(() => undefined);
		setCopied(true);
		setTimeout(() => setCopied(false), 1500);
	};

	return (
		<>
			<Card
				ref={cardRef}
				className="flex flex-col gap-4 mt-6 border-red-200 md:flex-row md:items-center md:justify-between"
			>
				<div className="space-y-1">
					<CardTitle className="text-red-600">Delete account</CardTitle>
					<CardDescription>
						{paying
							? "You're paying for Pro. Cancel your subscription first, then come back here to delete your account."
							: admin
								? "Admin accounts can't be deleted from Settings."
								: "Permanently delete your account and all of your recordings."}
					</CardDescription>
				</div>
				{paying ? (
					<Button
						type="button"
						size="sm"
						variant="gray"
						icon={<CreditCard className="size-4" />}
						onClick={openPortal}
						spinner={portalBusy}
						disabled={portalBusy}
					>
						Cancel subscription
					</Button>
				) : (
					<Button
						type="button"
						size="sm"
						variant="destructive"
						icon={<Trash2 className="size-4" />}
						onClick={() => {
							preloadGoodbyeArt();
							setOpen(true);
						}}
						disabled={admin}
					>
						Delete account
					</Button>
				)}
			</Card>

			<Dialog
				open={open}
				onOpenChange={(next) => {
					setOpen(next);
					if (!next) reset();
				}}
			>
				<DialogContent>
					<DialogHeader icon={<Trash2 className="size-4" />}>
						<DialogTitle>Delete account</DialogTitle>
					</DialogHeader>
					<div className="p-5 space-y-4 text-sm text-gray-11">
						<div className="space-y-2">
							<p className="font-medium text-gray-12">What will be deleted</p>
							<ul className="space-y-1.5">
								{[
									state.recordings === 1
										? "Your 1 recording. Its share link stops working at once."
										: `Your ${state.recordings} recordings. Their share links stop working at once.`,
									"Your profile, sign-ins and settings, including your AI key",
									"Desktop app sign-ins, API keys and CLI keys are revoked",
									...(state.paidUntil
										? [
												`Your Pro time left (paid until ${longDate(state.paidUntil)}) ends now`,
											]
										: []),
								].map((line) => (
									<li key={line} className="flex gap-2 items-start">
										<Trash2 className="size-3.5 mt-0.5 shrink-0 text-red-500" />
										<span>{line}</span>
									</li>
								))}
							</ul>
							<p>
								Want to keep a recording? Download it from your library first.
							</p>
						</div>
						<div className="flex gap-2 items-center px-3 py-2 rounded-lg border border-red-200 bg-red-50 text-red-600">
							<AlertTriangle className="size-4 shrink-0" />
							This can't be undone.
						</div>
						<label
							htmlFor={checkId}
							className="flex gap-2.5 items-center cursor-pointer text-gray-12"
						>
							<input
								id={checkId}
								type="checkbox"
								checked={understood}
								onChange={(e) => setUnderstood(e.target.checked)}
								className="size-4 accent-red-600"
							/>
							I understand this permanently deletes my account and recordings
						</label>
						<div className="space-y-2">
							<label
								htmlFor={inputId}
								className="flex flex-wrap gap-1 items-center"
							>
								Type
								<button
									type="button"
									onClick={copyEmail}
									className="inline-flex gap-1 items-center px-1.5 py-0.5 font-mono text-xs rounded border border-gray-5 bg-gray-3 text-gray-12 hover:bg-gray-4"
									aria-label="Copy your email address"
								>
									{email}
									{copied ? (
										<Check className="size-3" />
									) : (
										<Copy className="size-3" />
									)}
								</button>
								to confirm
							</label>
							<Input
								id={inputId}
								value={typed}
								onChange={(e) => setTyped(e.target.value)}
								placeholder={email}
								autoComplete="off"
								spellCheck={false}
								onKeyDown={(e) => {
									if (e.key === "Enter" && confirmed) launch(false);
								}}
							/>
						</div>
						<button
							type="button"
							onClick={() => launch(true)}
							className="block mx-auto text-sm text-center text-blue-11 hover:underline"
						>
							No, I don't want to delete my account. I just want to see the
							rockets.
						</button>
					</div>
					<DialogFooter>
						<Button
							type="button"
							size="sm"
							variant="gray"
							onClick={() => {
								setOpen(false);
								reset();
							}}
						>
							Cancel
						</Button>
						<Button
							type="button"
							size="sm"
							variant="destructive"
							disabled={!confirmed}
							onClick={() => launch(false)}
						>
							Delete my account
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{show && (
				<AccountGoodbye
					outcome={show.outcome}
					focus={show.focus}
					onLeave={leave}
				/>
			)}
		</>
	);
}
