"use client";

import { Button, type ButtonProps } from "@cap/ui";

import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useDashboardContext } from "@/app/(org)/dashboard/Contexts";
import { UpgradeModal } from "@/components/UpgradeModal";
import {
	loomImportDestinationFromPathname,
	loomImportPageHref,
} from "@/lib/loom-import-destination";

export const UploadCapButton = ({
	size = "md",
	variant = "dark",
	className,
}: {
	size?: "sm" | "lg" | "md";
	grey?: boolean;
	variant?: ButtonProps["variant"];
	className?: string;
}) => {
	const { user } = useDashboardContext();
	const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
	const router = useRouter();
	const pathname = usePathname();

	const handleClick = () => {
		if (!user) return;

		if (!user.isPro) {
			setUpgradeModalOpen(true);
			return;
		}

		router.push(
			loomImportPageHref(loomImportDestinationFromPathname(pathname)),
		);
	};

	return (
		<>
			<Button
				onClick={handleClick}
				variant={variant}
				className={`flex gap-2 items-center ${className ?? ""}`}
				size={size}
			>
				Import Media
			</Button>
			<UpgradeModal
				open={upgradeModalOpen}
				onOpenChange={setUpgradeModalOpen}
			/>
		</>
	);
};
