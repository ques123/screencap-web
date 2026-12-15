"use client";

import type { Space } from "@cap/web-domain";
import {
	faLayerGroup,
	faLock,
	faPlus,
	faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import clsx from "clsx";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, ChevronUp } from "lucide-react";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { shareCap } from "@/actions/caps/share";
import { deleteSpace } from "@/actions/organization/delete-space";
import { SignedImageUrl } from "@/components/SignedImageUrl";
import { Tooltip } from "@/components/Tooltip";
import { useDashboardContext } from "../../Contexts";
import type { Spaces } from "../../dashboard-data";
import { LayersIcon } from "../AnimatedIcons";
import type { LayersIconHandle } from "../AnimatedIcons/Layers";
import { ConfirmationDialog } from "../ConfirmationDialog";
import SpaceDialog from "./SpaceDialog";

const SpacesList = ({ toggleMobileNav }: { toggleMobileNav?: () => void }) => {
	const { spacesData, sidebarCollapsed } = useDashboardContext();
	const [showSpaceDialog, setShowSpaceDialog] = useState(false);
	const [showAllSpaces, setShowAllSpaces] = useState(false);
	const [activeDropTarget, setActiveDropTarget] = useState<string | null>(null);
	const router = useRouter();
	const params = useParams();
	const pathname = usePathname();
	const layersIconRef = useRef<LayersIconHandle>(null);

	const [confirmOpen, setConfirmOpen] = useState(false);
	const [pendingDeleteSpace, setPendingDeleteSpace] = useState<Spaces | null>(
		null,
	);
	const [removing, setRemoving] = useState(false);

	const handleDeleteSpace = (e: React.MouseEvent, space: Spaces) => {
		e.preventDefault();
		e.stopPropagation();
		setPendingDeleteSpace(space);
		setConfirmOpen(true);
	};

	const confirmRemoveSpace = async () => {
		if (!pendingDeleteSpace) return;
		setRemoving(true);
		try {
			const result = await deleteSpace(pendingDeleteSpace.id);
			if (result.success) {
				toast.success("Space deleted successfully");
				router.refresh();
				if (params.spaceId === pendingDeleteSpace.id) {
					router.push("/dashboard");
				}
			} else {
				toast.error(result.error || "Failed to delete space");
			}
		} catch (error) {
			console.error("Error deleting space:", error);
			toast.error("Failed to delete space");
		} finally {
			setRemoving(false);
			setConfirmOpen(false);
			setPendingDeleteSpace(null);
		}
	};

	const { displayedSpaces, hasMoreSpaces, hiddenSpacesCount } = useMemo(() => {
		const spaces = spacesData ?? [];
		return {
			displayedSpaces: showAllSpaces ? spaces : spaces.slice(0, 3),
			hasMoreSpaces: spaces.length > 3,
			hiddenSpacesCount: Math.max(0, spaces.length - 3),
		};
	}, [spacesData, showAllSpaces]);

	if (!spacesData) return null;

	const handleDragOver = (e: React.DragEvent, spaceId: string) => {
		e.preventDefault();
		setActiveDropTarget(spaceId);
	};

	const handleDragLeave = () => {
		setActiveDropTarget(null);
	};

	const handleDrop = async (
		e: React.DragEvent,
		spaceId: Space.SpaceIdOrOrganisationId,
	) => {
		e.preventDefault();
		setActiveDropTarget(null);

		try {
			const capData = e.dataTransfer.getData("application/cap");
			if (!capData) return;

			const cap = JSON.parse(capData);

			const result = await shareCap({
				capId: cap.id,
				spaceIds: [spaceId],
			});

			if (result.success) {
				const space = spacesData.find((s) => s.id === spaceId);
				toast.success(`Shared "${cap.name}" to ${space?.name || "space"}`);
				router.refresh();
			} else {
				toast.error(result.error || "Failed to share cap");
			}
		} catch (error) {
			console.error("Error sharing cap:", error);
			toast.error("Failed to share cap");
		}
	};

	const activeSpaceParams = (spaceId: Space.SpaceIdOrOrganisationId) =>
		params.spaceId === spaceId;

	return (
		<div className="flex flex-col mt-1">
			<div
				className={clsx(
					sidebarCollapsed
						? "flex items-center justify-center mb-2 mt-2"
						: "sc-nav-sec",
				)}
			>
				<h2 className={clsx("truncate", sidebarCollapsed && "hidden")}>
					Spaces
				</h2>
				<Tooltip position="right" content="Create space">
					<button
						type="button"
						aria-label="Create space"
						className="sc-nav-plus"
						onClick={() => {
							setShowSpaceDialog(true);
						}}
					>
						<FontAwesomeIcon
							className={sidebarCollapsed ? "size-4" : "size-3"}
							icon={faPlus}
						/>
					</button>
				</Tooltip>
			</div>

			<Tooltip
				content="Browse spaces"
				disable={sidebarCollapsed === false}
				position="right"
			>
				<Link
					passHref
					onClick={() => toggleMobileNav?.()}
					prefetch={true}
					onMouseEnter={() => layersIconRef.current?.startAnimation()}
					onMouseLeave={() => layersIconRef.current?.stopAnimation()}
					href="/dashboard/spaces/browse"
					aria-current={
						pathname.includes("/dashboard/spaces/browse") ? "page" : undefined
					}
					className={clsx(
						"sc-nav-item my-px",
						sidebarCollapsed && "sc-nav-item--collapsed",
						pathname.includes("/dashboard/spaces/browse") && "sc-nav-item--on",
					)}
				>
					{sidebarCollapsed ? (
						<LayersIcon ref={layersIconRef} className="mx-auto" size={18} />
					) : (
						<span className="truncate">Browse spaces</span>
					)}
				</Link>
			</Tooltip>

			<div>
				{displayedSpaces.map((space: Spaces) => {
					return (
						<Tooltip
							position="right"
							disable={!sidebarCollapsed}
							content={space.name}
							key={space.id}
						>
							<li
								className={clsx(
									"relative transition-colors overflow-visible duration-150 rounded-xl my-px list-none",
									activeSpaceParams(space.id)
										? "cursor-default"
										: "cursor-pointer",
								)}
								onDragOver={(e) => handleDragOver(e, space.id)}
								onDragLeave={handleDragLeave}
								onDrop={(e) => handleDrop(e, space.id)}
							>
								<AnimatePresence>
									{activeDropTarget === space.id && (
										<motion.div
											className="absolute inset-0 z-10 rounded-xl border transition-all duration-200 pointer-events-none border-blue-10 bg-gray-4"
											initial={{ opacity: 0 }}
											animate={{ opacity: 1 }}
											exit={{ opacity: 0 }}
											transition={{ duration: 0.2 }}
										/>
									)}
								</AnimatePresence>
								<Link
									href={`/dashboard/spaces/${space.id}`}
									aria-current={
										activeSpaceParams(space.id) ? "page" : undefined
									}
									className={clsx(
										"sc-nav-item relative z-10 group",
										sidebarCollapsed && "sc-nav-item--collapsed",
										activeSpaceParams(space.id) && "sc-nav-item--on",
									)}
								>
									{sidebarCollapsed && (
										<SignedImageUrl
											image={space.iconUrl}
											name={space.name}
											letterClass="text-sm"
											className="relative flex-shrink-0 size-6"
										/>
									)}
									{!sidebarCollapsed && (
										<>
											<span className="truncate">{space.name}</span>
											{space.hasPassword && (
												<FontAwesomeIcon
													icon={faLock}
													className="ml-1.5 size-2.5 text-amber-600"
												/>
											)}
											{!space.primary && space.currentUserCanManage && (
												<button
													type="button"
													onClick={(e) => handleDeleteSpace(e, space)}
													className={
														"flex justify-center items-center ml-auto rounded-full opacity-0 transition-all group size-6 group-hover:opacity-100 hover:bg-gray-4"
													}
													aria-label={`Delete ${space.name} space`}
												>
													<FontAwesomeIcon
														icon={faXmark}
														className="size-3.5 text-gray-12"
													/>
												</button>
											)}
										</>
									)}
								</Link>
							</li>
						</Tooltip>
					);
				})}
			</div>

			<SpaceToggleControl
				showAllSpaces={showAllSpaces}
				hasMoreSpaces={hasMoreSpaces}
				sidebarCollapsed={sidebarCollapsed}
				hiddenSpacesCount={hiddenSpacesCount}
				setShowAllSpaces={setShowAllSpaces}
			/>

			<ConfirmationDialog
				open={confirmOpen}
				icon={<FontAwesomeIcon icon={faLayerGroup} />}
				title="Delete space"
				description={
					pendingDeleteSpace
						? `Are you sure you want to delete the space "${pendingDeleteSpace.name}"? This action cannot be undone.`
						: ""
				}
				confirmLabel={removing ? "Deleting..." : "Delete"}
				cancelLabel="Cancel"
				loading={removing}
				onConfirm={confirmRemoveSpace}
				onCancel={() => {
					setConfirmOpen(false);
					setPendingDeleteSpace(null);
				}}
			/>
			<SpaceDialog
				open={showSpaceDialog}
				onClose={() => setShowSpaceDialog(false)}
				onSpaceUpdated={() => {
					router.refresh();
					setShowSpaceDialog(false);
				}}
			/>
		</div>
	);
};

const SpaceToggleControl = ({
	showAllSpaces,
	hasMoreSpaces,
	sidebarCollapsed,
	hiddenSpacesCount,
	setShowAllSpaces,
}: {
	showAllSpaces: boolean;
	hasMoreSpaces: boolean;
	sidebarCollapsed: boolean;
	hiddenSpacesCount: number;
	setShowAllSpaces: (show: boolean) => void;
}) => {
	if (sidebarCollapsed) return null;
	if (!showAllSpaces && hasMoreSpaces) {
		return (
			<button
				type="button"
				onClick={() => setShowAllSpaces(true)}
				className="flex justify-between items-center p-2 w-full truncate rounded-xl transition-colors cursor-pointer text-gray-10 hover:text-gray-12 hover:bg-gray-3"
			>
				<span className="text-sm text-gray-10">+ {hiddenSpacesCount} more</span>
				<ChevronDown size={16} className="ml-2" />
			</button>
		);
	}
	if (showAllSpaces) {
		return (
			<button
				type="button"
				onClick={() => setShowAllSpaces(false)}
				className="flex justify-between items-center p-2 w-full truncate rounded-xl transition-colors cursor-pointer text-gray-10 hover:text-gray-12 hover:bg-gray-3"
			>
				<span className="text-sm text-gray-10">Show less</span>
				<ChevronUp size={16} className="ml-2" />
			</button>
		);
	}
	return null;
};

export default SpacesList;
