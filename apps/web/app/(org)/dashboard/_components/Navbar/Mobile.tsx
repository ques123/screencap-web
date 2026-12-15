"use client";

import { useClickAway } from "@uidotdev/usehooks";
import { AnimatePresence, motion } from "framer-motion";
import { Menu, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { type MutableRefObject, useEffect, useState } from "react";

import { DashboardSearch } from "./DashboardSearch";
import NavItems from "./Items";

export const AdminMobileNav = () => {
	const [sidebarOpen, setSidebarOpen] = useState(false);
	const pathname = usePathname();
	// A search result or nav link navigates: close the drawer behind it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: close on every route change
	useEffect(() => {
		setSidebarOpen(false);
	}, [pathname]);
	const sidebarRef: MutableRefObject<HTMLDivElement> = useClickAway((e) => {
		// The search dialog is portalled outside the drawer: clicks in it must not close the drawer.
		if ((e.target as HTMLElement | null)?.closest?.("[role='dialog']")) return;
		setSidebarOpen(false);
	});

	return (
		<>
			<AnimatePresence>
				{sidebarOpen ? (
					<motion.div
						initial={{ opacity: 0 }}
						animate={{ opacity: 1 }}
						exit={{ opacity: 0, display: "none" }}
						className="flex fixed inset-0 z-[60] lg:hidden bg-gray-1/50"
					>
						<motion.div
							ref={sidebarRef}
							initial={{ x: "-100%" }}
							animate={{
								x: 0,
								transition: { duration: 0.3, bounce: 0.2, type: "spring" },
							}}
							exit={{ x: "-100%" }}
							className="sc-shell relative isolate overflow-hidden flex-1 flex flex-col mr-auto max-w-xs w-[275px] pt-4 pb-3 px-3"
						>
							<div aria-hidden className="sc-peaks" />
							<div className="flex gap-2 items-center mb-4 w-full">
								<div className="flex-1 min-w-0">
									<DashboardSearch shortcutEnabled={false} />
								</div>
								<button
									type="button"
									aria-label="Close navigation menu"
									onClick={() => setSidebarOpen(false)}
									className="flex flex-shrink-0 justify-center items-center rounded-full"
								>
									<X
										className="size-7 text-[var(--scs-ink)]"
										aria-hidden="true"
									/>
								</button>
							</div>
							<NavItems toggleMobileNav={() => setSidebarOpen(false)} />
						</motion.div>
					</motion.div>
				) : null}
			</AnimatePresence>
			<div className="flex fixed top-0 left-4 z-[51] items-center h-14 lg:hidden">
				<button
					type="button"
					aria-label="Open navigation menu"
					aria-expanded={sidebarOpen}
					onClick={() => setSidebarOpen(true)}
					className="sc-round shrink-0"
				>
					<Menu className="size-5" aria-hidden="true" />
				</button>
			</div>
		</>
	);
};

export default AdminMobileNav;
