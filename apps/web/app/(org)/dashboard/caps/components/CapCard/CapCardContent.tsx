import { faChevronDown } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import clsx from "clsx";
import moment from "moment";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { editDate } from "@/actions/videos/edit-date";
import { editTitle } from "@/actions/videos/edit-title";
import { useDashboardContext } from "@/app/(org)/dashboard/Contexts";
import { Tooltip } from "@/components/Tooltip";
import { expiryMark, formatShortDay } from "@/lib/screencap-library-expiry";
import type { CapCardProps } from "./CapCard";

interface CapContentProps {
	cap: CapCardProps["cap"];
	userId?: string;
	sharedCapCard?: boolean;
	isOwner: boolean;
}

export const CapCardContent: React.FC<CapContentProps> = ({
	cap,
	userId,
	sharedCapCard = false,
	isOwner,
}) => {
	const router = useRouter();
	const { user: planUser } = useDashboardContext();
	// Free plan only, from createdAt (when it was recorded), never the editable display date.
	const expiry =
		isOwner &&
		!sharedCapCard &&
		planUser?.screencapPlan.plan === "free" &&
		planUser.screencapPlan.reason !== "not_launched"
			? expiryMark(cap.createdAt, planUser.screencapPlan.retentionDays)
			: null;
	const effectiveDate = cap.metadata?.customCreatedAt
		? new Date(cap.metadata.customCreatedAt)
		: cap.createdAt;

	const [dateValue, setDateValue] = useState(
		moment(effectiveDate).format("YYYY-MM-DD HH:mm:ss"),
	);
	const [isDateEditing, setIsDateEditing] = useState(false);
	const [showFullDate, setShowFullDate] = useState(false);
	const [title, setTitle] = useState(cap.name);
	const [isEditing, setIsEditing] = useState(false);

	const handleTitleBlur = async (capName: string) => {
		if (!title || capName === title) {
			setIsEditing(false);
			return;
		}

		try {
			await editTitle(cap.id, title);
			toast.success("Video title updated");
			setIsEditing(false);
			router.refresh();
		} catch (error) {
			if (error instanceof Error) {
				toast.error(error.message);
			} else {
				toast.error("Failed to update title - please try again.");
			}
		}
	};

	const handleDateClick = () => {
		if (userId === cap.ownerId) {
			if (!isDateEditing) {
				setIsDateEditing(true);
			}
		} else {
			setShowFullDate(!showFullDate);
		}
	};

	const handleTitleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
		if (e.key === "Enter") {
			e.preventDefault();
		}
	};

	const handleDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		setDateValue(e.target.value);
	};

	const handleDateBlur = async () => {
		const isValidDate = moment(dateValue).isValid();

		if (!isValidDate) {
			toast.error("Invalid date format. Please use YYYY-MM-DD HH:mm:ss");
			setDateValue(moment(effectiveDate).format("YYYY-MM-DD HH:mm:ss"));
			setIsDateEditing(false);
			return;
		}

		const selectedDate = moment(dateValue);
		const currentDate = moment();

		if (selectedDate.isAfter(currentDate)) {
			toast.error("Cannot set a date in the future");
			setDateValue(moment(effectiveDate).format("YYYY-MM-DD HH:mm:ss"));
			setIsDateEditing(false);
			return;
		}

		if (selectedDate.isSame(effectiveDate)) {
			setIsDateEditing(false);
			return;
		}

		try {
			await editDate(cap.id, selectedDate.toISOString());
			toast.success("Video date updated");
			setIsDateEditing(false);
			router.refresh();
		} catch (error) {
			if (error instanceof Error) {
				toast.error(error.message);
			} else {
				toast.error("Failed to update date - please try again.");
			}
		}
	};

	const canEditTitle = !sharedCapCard && userId === cap.ownerId;

	const handleDateKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
		if (e.key === "Enter") {
			e.preventDefault();
			handleDateBlur();
		} else if (e.key === "Escape") {
			setDateValue(moment(effectiveDate).format("YYYY-MM-DD HH:mm:ss"));
			setIsDateEditing(false);
		}
	};

	return (
		<div>
			<div className="h-[1.2rem] mb-0.5">
				{isEditing && !sharedCapCard ? (
					<textarea
						rows={1}
						value={title}
						onChange={(e) => setTitle(e.target.value)}
						onBlur={() => handleTitleBlur(cap.name)}
						onKeyDown={(e) => handleTitleKeyDown(e)}
						aria-label="Recording title"
						className="sc-cap-title block resize-none bg-transparent w-full border-0 outline-0 p-0 m-0 h-[1.2rem] overflow-hidden"
					/>
				) : canEditTitle ? (
					<button
						type="button"
						className="sc-cap-title block w-full p-0 text-left bg-transparent border-0 cursor-text"
						title={title}
						onClick={() => setIsEditing(true)}
					>
						{title}
					</button>
				) : (
					<p className="sc-cap-title" title={title}>
						{title}
					</p>
				)}
			</div>

			<div className="h-[19px]">
				{isDateEditing && !sharedCapCard ? (
					<div className="flex items-center h-full">
						<input
							type="text"
							value={dateValue}
							onChange={handleDateChange}
							onBlur={handleDateBlur}
							onKeyDown={handleDateKeyDown}
							aria-label="Recording date"
							className="sc-cap-date w-full truncate bg-transparent focus:outline-none h-full"
							placeholder="YYYY-MM-DD HH:mm:ss"
						/>
					</div>
				) : (
					<Tooltip content={`Recording created at ${effectiveDate}`}>
						<button
							type="button"
							className="sc-cap-date truncate cursor-pointer flex items-center w-full h-full p-0 text-left bg-transparent border-0"
							onClick={handleDateClick}
							suppressHydrationWarning
						>
							{showFullDate
								? moment(effectiveDate).format("YYYY-MM-DD HH:mm:ss")
								: `Recorded ${formatShortDay(effectiveDate)}`}
						</button>
					</Tooltip>
				)}
			</div>
			{expiry && (
				<div className="sc-cap-exp" suppressHydrationWarning>
					{expiry.kind === "later" ? (
						expiry.label
					) : (
						<span
							className={clsx(
								"sc-pill",
								expiry.kind === "today" && "sc-pill--tilt",
							)}
						>
							<i aria-hidden />
							{expiry.label}
						</span>
					)}
				</div>
			)}
		</div>
	);
};

/** The "Shared / Not shared" control (opens the sharing dialog). Lives in the card's meta row. */
export const CapCardSharedStatus = ({
	cap,
	isOwner,
	hideSharedStatus,
	onOpen,
}: {
	cap: CapCardProps["cap"];
	isOwner: boolean;
	hideSharedStatus?: boolean;
	onOpen: () => void;
}) => {
	const className = clsx(
		"inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--scs-muted)] transition-colors",
		"hover:text-[var(--scs-ink)]",
	);
	if (isOwner && !hideSharedStatus) {
		const hasSpaceSharing =
			(cap.sharedOrganizations?.length ?? 0) > 0 ||
			(cap.sharedSpaces?.length ?? 0) > 0;
		const shared = hasSpaceSharing || Boolean(cap.public);
		return (
			<button
				type="button"
				className={clsx(className, "cursor-pointer")}
				onClick={onOpen}
			>
				{shared ? "Shared" : "Not shared"}
				<FontAwesomeIcon className="size-2.5" icon={faChevronDown} />
			</button>
		);
	}
	return <span className={className}>Shared with you</span>;
};
