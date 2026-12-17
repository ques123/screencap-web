import Link from "next/link";
import type { OwnerExpiryCard as CardData } from "@/lib/screencap-video-expiry";

/**
 * Owner-only card above the comments panel on the video page, shown on the Free plan (option C of
 * the approved mockups). Plain dashboard styling, not the brand sticker look.
 */
export function OwnerExpiryCard({ card }: { card: CardData }) {
	return (
		<div
			data-sc-owner-expiry
			className={`m-3 rounded-xl border p-3.5 text-[13px] ${
				card.urgent
					? "border-[#f5d36b] bg-[#fff8db]"
					: "border-gray-4 bg-gray-2"
			}`}
		>
			<div className="mb-1 text-sm font-semibold text-gray-12">Free plan</div>
			<p className="mb-2.5 text-gray-11">
				<span className="font-medium text-gray-12">{card.lead}</span>
				{card.others ? ` ${card.others}` : ""}
			</p>
			<div className="flex flex-wrap gap-2">
				<Link
					href="/dashboard/settings/plan"
					className="inline-flex h-8 items-center whitespace-nowrap rounded-full bg-gray-12 px-3.5 text-[13px] font-semibold text-gray-1 hover:opacity-90"
				>
					Upgrade to Pro, $5 a month
				</Link>
				<Link
					href="/dashboard/caps"
					className="inline-flex h-8 items-center whitespace-nowrap rounded-full border border-gray-5 bg-gray-1 px-3.5 text-[13px] font-semibold text-gray-12 hover:bg-gray-3"
				>
					See my videos
				</Link>
			</div>
		</div>
	);
}
