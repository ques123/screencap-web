"use client";
import Top from "./Navbar/Top";

export default function DashboardInner({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<div className="flex overflow-hidden w-full flex-col flex-1 md:mt-0 mt-[108px]">
			<Top />
			<main className={"flex relative flex-col flex-1 h-full [grid-area:main]"}>
				{/* Scrolling content panel: white sticker-look panel with a rounded top-left corner */}
				<div className="sc-panel flex overflow-hidden overflow-y-auto overscroll-contain flex-col flex-1 p-4 h-full relative lg:px-[26px] lg:py-[22px]">
					<div className="flex flex-col flex-1 gap-4 min-h-fit">{children}</div>
				</div>
			</main>
		</div>
	);
}
