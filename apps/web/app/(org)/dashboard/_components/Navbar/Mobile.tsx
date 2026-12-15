"use client";

import { LogoBadge } from "@cap/ui";
import { useClickAway } from "@uidotdev/usehooks";
import { AnimatePresence, motion } from "framer-motion";
import { Menu, X } from "lucide-react";
import Link from "next/link";
import { type MutableRefObject, useState } from "react";

import { DashboardSearch } from "./DashboardSearch";
import NavItems from "./Items";

export const AdminMobileNav = () => {
	const [sidebarOpen, setSidebarOpen] = useState(false);
	const sidebarRef: MutableRefObject<HTMLDivElement> = useClickAway(() =>
		setSidebarOpen(false),
	);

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
							<div className="flex justify-end items-center mb-6 w-full rounded-full">
								<button
									type="button"
									aria-label="Close navigation menu"
									onClick={() => setSidebarOpen(false)}
									className="flex justify-center items-center rounded-full"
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
			<div className="flex fixed z-[51] w-full h-14 bg-transparent lg:hidden">
				<div className="flex gap-3 items-center px-4 w-full h-full">
					<button
						type="button"
						aria-label="Open navigation menu"
						aria-expanded={sidebarOpen}
						onClick={() => setSidebarOpen(true)}
						className="sc-round shrink-0"
					>
						<Menu className="size-5" aria-hidden="true" />
					</button>
					<Link className="block flex-shrink-0" href="/dashboard">
						<LogoBadge className="block w-auto h-8" />
					</Link>
					<div className="flex-1 min-w-0">
						<DashboardSearch shortcutEnabled={false} />
					</div>
				</div>
			</div>
		</>
	);
};

export default AdminMobileNav;
