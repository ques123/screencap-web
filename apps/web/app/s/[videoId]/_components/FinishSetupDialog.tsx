"use client";

import {
	Button,
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Input,
} from "@cap/ui";
import { faUser } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { Effect } from "effect";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { useEffectMutation, useRpcClient } from "@/lib/EffectRuntime";

/**
 * Account setup for someone who signed up from the desktop app. They never saw
 * web onboarding, so the first page they reach is their own recording; asking
 * for a name and organisation here replaces the full-page onboarding the
 * dashboard would otherwise send them to, which reads like signing up again.
 */
export default function FinishSetupDialog({
	open,
	onClose,
}: {
	open: boolean;
	onClose: () => void;
}) {
	const router = useRouter();
	const rpc = useRpcClient();
	const [firstName, setFirstName] = useState("");
	const [lastName, setLastName] = useState("");
	const [organizationName, setOrganizationName] = useState("");
	// Until they type their own, the organisation follows the first name.
	const [organizationEdited, setOrganizationEdited] = useState(false);
	const suggestedOrganization = firstName.trim()
		? `${firstName.trim()}'s organization`
		: "";
	const organization = organizationEdited
		? organizationName
		: suggestedOrganization;

	const save = useEffectMutation({
		mutationFn: (data: {
			firstName: string;
			lastName?: string;
			organizationName: string;
		}) =>
			Effect.gen(function* () {
				yield* rpc.UserCompleteOnboardingStep({
					step: "welcome",
					data: { firstName: data.firstName, lastName: data.lastName },
				});
				yield* rpc.UserCompleteOnboardingStep({
					step: "organizationSetup",
					data: {
						organizationName: data.organizationName,
						organizationIcon: undefined,
					},
				});
				// "inviteTeam" also marks the download step done: they have the app.
				yield* rpc.UserCompleteOnboardingStep({
					step: "inviteTeam",
					data: undefined,
				});
			}),
		onSuccess: () => {
			toast.success("You're all set");
			onClose();
			router.refresh();
		},
		onError: () => {
			toast.error("An error occurred, please try again");
		},
	});

	const canSave =
		firstName.trim().length > 0 &&
		organization.trim().length > 0 &&
		!save.isPending;

	return (
		<Dialog open={open} onOpenChange={(next) => !next && onClose()}>
			<DialogContent className="p-0 w-[calc(100%-20px)] max-w-md rounded-xl border bg-gray-2 border-gray-4">
				<DialogHeader
					icon={<FontAwesomeIcon icon={faUser} />}
					description="Your recording is saved. Add your name so people know who shared it."
				>
					<DialogTitle className="text-lg text-gray-12">
						Finish setting up your account
					</DialogTitle>
				</DialogHeader>
				<form
					onSubmit={(e) => {
						e.preventDefault();
						if (!canSave) return;
						save.mutate({
							firstName: firstName.trim(),
							lastName: lastName.trim() || undefined,
							organizationName: organization.trim(),
						});
					}}
				>
					<div className="p-5 space-y-3">
						<div className="grid gap-3 sm:grid-cols-2">
							<Input
								value={firstName}
								disabled={save.isPending}
								onChange={(e) => setFirstName(e.target.value)}
								type="text"
								placeholder="First name"
								name="firstName"
								autoComplete="given-name"
								required
							/>
							<Input
								value={lastName}
								disabled={save.isPending}
								onChange={(e) => setLastName(e.target.value)}
								type="text"
								placeholder="Last name (optional)"
								name="lastName"
								autoComplete="family-name"
							/>
						</div>
						<Input
							value={organization}
							disabled={save.isPending}
							onChange={(e) => {
								setOrganizationEdited(true);
								setOrganizationName(e.target.value);
							}}
							type="text"
							placeholder="Organization name"
							name="organizationName"
							autoComplete="organization"
							required
						/>
					</div>
					<DialogFooter>
						<Button
							type="button"
							onClick={onClose}
							variant="gray"
							size="sm"
							disabled={save.isPending}
						>
							Not now
						</Button>
						<Button
							type="submit"
							variant="dark"
							size="sm"
							spinner={save.isPending}
							disabled={!canSave}
						>
							Save
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
