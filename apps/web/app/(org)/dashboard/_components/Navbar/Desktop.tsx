"use client";
import { Button, Logo } from "@cap/ui";
import clsx from "clsx";
import { motion } from "framer-motion";
import { useDetectPlatform } from "hooks/useDetectPlatform";
import { ArrowLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Tooltip } from "@/components/Tooltip";
import { useDashboardContext } from "../../Contexts";
import { DeveloperSidebarContent } from "../../developers/_components/DeveloperSidebarContent";
import AdminNavItems from "./Items";

export const DesktopNav = () => {
	const { toggleSidebarCollapsed, sidebarCollapsed, isDeveloperSection } =
		useDashboardContext();
	const { platform } = useDetectPlatform();
	const cmdSymbol = platform === "macos" ? "⌘" : "Ctrl";

	useEffect(() => {
		const handleKeyDown = (event: KeyboardEvent) => {
			if (
				event.key === "s" &&
				(event.metaKey || event.ctrlKey) &&
				event.shiftKey
			) {
				event.preventDefault();
				toggleSidebarCollapsed();
			}
		};
		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [toggleSidebarCollapsed]);

	return (
		<motion.aside
			initial={false}
			animate={{
				width: sidebarCollapsed ? 70 : 200,
				transition: {
					duration: 0.6,
					type: "spring",
					bounce: 0.25,
				},
			}}
			className={clsx(
				"hidden relative isolate z-50 flex-1 h-full [grid-area:sidebar] will-change-[width] lg:flex group bg-transparent",
			)}
		>
			<div aria-hidden className="sc-peaks" />
			<div className="flex flex-col mx-auto w-full h-full">
				<div className="flex justify-between items-center px-2.5 pt-3 mb-2 w-full shrink-0 min-h-[44px]">
					{isDeveloperSection ? (
						<Link
							href="/dashboard/caps"
							className={clsx(
								"flex items-center gap-2 text-gray-11 hover:text-gray-12 transition-colors",
								sidebarCollapsed ? "justify-center" : "",
							)}
						>
							<ArrowLeft size={sidebarCollapsed ? 18 : 16} />
							{!sidebarCollapsed && (
								<span className="text-sm font-medium">Dashboard</span>
							)}
						</Link>
					) : (
						<Link href="/dashboard" aria-label="Screencap home">
							{sidebarCollapsed ? (
								<Logo
									hideLogoName
									viewBoxDimensions="0 0 40 40"
									className="w-[120px] h-[40px] mx-auto"
								/>
							) : (
								// biome-ignore lint/performance/noImgElement: fixed small brand image
								<img
									src="/screencap/logo-sticker.png"
									alt="Screencap"
									width={136}
									height={42}
									className="sc-logo"
								/>
							)}
						</Link>
					)}
					<Tooltip
						kbd={[cmdSymbol, "Shift", "S"]}
						position="right"
						content="Toggle collapse"
					>
						<Button
							variant="white"
							onClick={toggleSidebarCollapsed}
							className={clsx(
								"p-0 min-w-[unset] rounded-full transition-all z-10 opacity-0 group-hover:opacity-100",
								sidebarCollapsed ? "size-5 absolute right-0.5 top-7" : "size-7",
							)}
						>
							<ChevronRight
								size={sidebarCollapsed ? 12 : 14}
								className={clsx(
									"transition-transform duration-200 text-gray-12",
									!sidebarCollapsed ? "rotate-180" : "",
								)}
							/>
						</Button>
					</Tooltip>
				</div>
				<div className="flex overflow-hidden flex-col flex-grow min-h-0">
					<div className="flex flex-col px-2.5 h-full min-h-0">
						{isDeveloperSection ? (
							<DeveloperSidebarContent />
						) : (
							<AdminNavItems />
						)}
					</div>
				</div>
			</div>
		</motion.aside>
	);
};

export default DesktopNav;
