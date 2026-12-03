"use client";

import { buildEnv } from "@cap/env";
import { faApple, faWindows } from "@fortawesome/free-brands-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useCapChromeExtension } from "hooks/useCapChromeExtension";
import { useDetectPlatform } from "hooks/useDetectPlatform";
import { Monitor } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useState } from "react";
import { toast } from "sonner";
import { CAP_CHROME_EXTENSION_URL } from "@/lib/chrome-extension";
import { useEffectMutation, useRpcClient } from "@/lib/EffectRuntime";
import { consumeOnboardingNextPath } from "../../onboarding-next";
import { type DownloadVariant, getDownloadVariant } from "../steps";

const recordingModes = [
	{
		badge: "Instant",
		tilt: "-rotate-3",
		image: "/onboarding/mode-instant",
		alt: "A lightning bolt above a laptop with a share link",
		title: "Share the moment you stop",
		description:
			"Your link is ready as soon as you stop recording. Great for quick feedback and bug reports.",
	},
	{
		badge: "Studio",
		tilt: "rotate-2",
		image: "/onboarding/mode-studio",
		alt: "An editing desk with a clapperboard and a timeline",
		title: "Record, then polish",
		description:
			"Record locally, then edit with backgrounds, zooms and trims. Export it or share it.",
	},
];

const macs = [
	{
		key: "silicon",
		name: "Apple Silicon",
		sub: "M1 and later",
		href: "/download/apple-silicon",
	},
	{
		key: "intel",
		name: "Intel",
		sub: "Older Macs",
		href: "/download/apple-intel",
	},
];

// What each kind of device is offered. Only Macs and Windows PCs have an app to download.
const copy: Record<DownloadVariant, { title: string; lead: string }> = {
	mac: {
		title: "Download the Mac app",
		lead: "Pick how you want to record. You can use both.",
	},
	windows: {
		title: "Download the Windows app",
		lead: "Pick how you want to record. You can use both.",
	},
	browser: {
		title: "Record in your browser",
		lead: "Nothing to install. Record your screen right here and get a link the moment you stop.",
	},
	mobile: {
		title: "Record from your computer",
		lead: "Screencap records on a Mac, on Windows or in a desktop browser. Open screencap.co on your computer to make your first recording.",
	},
};

const cardClass =
	"bg-white rounded-[26px] border border-[#0b2440]/10 shadow-[0_6px_0_rgba(11,36,64,0.08),0_26px_60px_rgba(11,36,64,0.11)]";

export function DownloadPage({
	initialVariant = "mac",
}: {
	/** Worked out on the server from the user agent, so the right page shows at once. */
	initialVariant?: DownloadVariant;
}) {
	const { platform, isIntel } = useDetectPlatform();
	const router = useRouter();
	const rpc = useRpcClient();
	const [detected, setDetected] = useState(initialVariant);
	const extension = useCapChromeExtension();
	// The extension installs from the Chrome Web Store, which Edge, Brave and other
	// Chromium browsers can use too; Firefox and Safari cannot.
	const [canUseExtension, setCanUseExtension] = useState(false);
	// An iPad sends a Mac user agent; only the browser can tell them apart.
	useEffect(() => {
		setDetected(
			getDownloadVariant(navigator.userAgent, navigator.maxTouchPoints),
		);
		setCanUseExtension(/Chrome\/|Chromium\//.test(navigator.userAgent));
	}, []);
	// Cap builds ship an app for every desktop, so they always get the download page.
	const variant: DownloadVariant =
		buildEnv.NEXT_PUBLIC_IS_CAP === "true" ? "mac" : detected;
	const recommended =
		platform === "macos" ? (isIntel ? "intel" : "silicon") : null;
	// Studio recording needs the desktop app, so a browser-only visitor is shown Instant alone.
	const modes =
		variant === "browser"
			? recordingModes.filter((mode) => mode.badge === "Instant")
			: recordingModes;

	// "inviteTeam" marks both inviteTeam and download as done, so the onboarding
	// layout does not send the user back here.
	const finish = useEffectMutation({
		mutationFn: (_target: "dashboard" | "record") =>
			rpc.UserCompleteOnboardingStep({ step: "inviteTeam", data: undefined }),
		onSuccess: (_data, target) => {
			startTransition(() => {
				router.push(
					target === "record"
						? "/dashboard/caps/record"
						: consumeOnboardingNextPath("/dashboard/caps"),
				);
				router.refresh();
			});
		},
		onError: () => {
			toast.error("An error occurred, please try again");
		},
	});

	return (
		<>
			<div
				aria-hidden="true"
				className="sc-sky -z-10 inset-0"
				style={{ position: "fixed" }}
			/>
			<div className="flex flex-col gap-10 items-center pt-24 pb-10 md:pt-28 w-full max-w-[1000px] mx-auto">
				<div className="space-y-3 text-center">
					<h1 className="sc-display text-4xl sm:text-5xl lg:text-6xl">
						{(variant === "mac" || variant === "windows") && (
							<FontAwesomeIcon
								icon={variant === "windows" ? faWindows : faApple}
								aria-hidden="true"
								className="mr-[0.25em] -translate-y-[0.06em] !h-[0.85em] !w-auto align-middle"
							/>
						)}
						{copy[variant].title}
					</h1>
					<p className="mx-auto max-w-[620px] text-lg text-[#1b3a5c] text-pretty">
						{copy[variant].lead}
					</p>
				</div>

				<div
					className={
						modes.length === 1
							? "w-full max-w-[520px]"
							: "grid gap-6 w-full sm:grid-cols-2"
					}
				>
					{modes.map((mode) => (
						<div
							key={mode.badge}
							className={`${cardClass} relative flex flex-col gap-4 p-4 pb-6`}
						>
							<div className="overflow-hidden rounded-[18px] bg-[#eaf3fc]">
								<img
									src={`${mode.image}-640.webp`}
									srcSet={`${mode.image}-640.webp 640w, ${mode.image}-1100.webp 1100w`}
									sizes="(min-width: 640px) 480px, 90vw"
									width={640}
									height={480}
									alt={mode.alt}
									loading="lazy"
									className="block w-full h-auto aspect-[4/3] object-cover"
								/>
							</div>
							<span
								className={`sc-display absolute top-6 left-6 px-4 py-2 text-lg rounded-xl border-[3px] border-[#0b2440] bg-[#ffd84d] shadow-[0_4px_0_#0b2440] ${mode.tilt}`}
							>
								{mode.badge}
							</span>
							<div className="px-2 space-y-1">
								<h2 className="sc-display text-2xl">{mode.title}</h2>
								<p className="text-base text-[#1b3a5c] text-pretty">
									{mode.description}
								</p>
							</div>
						</div>
					))}
				</div>

				<div className="flex flex-col gap-5 items-center w-full">
					{variant === "browser" ? (
						<>
							<div className="flex flex-col gap-5 w-full sm:flex-row sm:justify-center">
								<button
									type="button"
									className="sc-btn sc-btn-dark sm:min-w-[260px]"
									disabled={finish.isPending || finish.isSuccess}
									onClick={() => finish.mutate("record")}
								>
									<Monitor aria-hidden="true" className="size-6 shrink-0" />
									Record in your browser
								</button>
								{extension.isInstalled ? (
									<button
										type="button"
										className="sc-btn sc-btn-light sm:min-w-[260px]"
										onClick={extension.openRecorder}
									>
										<Image
											src="/logos/browsers/google-chrome.svg"
											width={24}
											height={24}
											alt=""
											className="size-6 shrink-0"
										/>
										Record with extension
									</button>
								) : canUseExtension ? (
									<a
										href={CAP_CHROME_EXTENSION_URL}
										target="_blank"
										rel="noreferrer"
										className="sc-btn sc-btn-light sm:min-w-[260px]"
									>
										<Image
											src="/logos/browsers/google-chrome.svg"
											width={24}
											height={24}
											alt=""
											className="size-6 shrink-0"
										/>
										Add to Chrome
									</a>
								) : null}
							</div>
							<p className="max-w-[460px] text-sm text-center text-[#45627f] text-pretty">
								Prefer an app? Screencap has{" "}
								<a
									href="/download"
									className="font-semibold underline text-[#1e66b8]"
								>
									desktop apps for Mac and Windows
								</a>
								.
							</p>
						</>
					) : variant === "mobile" ? null : variant === "windows" ? (
						<>
							<a
								href="/windows#start"
								target="_blank"
								rel="noopener"
								data-umami-event="download-windows"
								className="sc-btn sc-btn-dark w-full sm:min-w-[260px] sm:w-auto !gap-3"
							>
								<FontAwesomeIcon
									icon={faWindows}
									aria-hidden="true"
									className="-translate-y-0.5 !h-6 !w-auto shrink-0"
								/>
								Download for Windows
							</a>
							<p className="max-w-[460px] text-sm text-center text-[#45627f] text-pretty">
								For Windows 10 or 11, 64-bit. Windows asks you to confirm the
								first time. The download page shows what to click.
							</p>
							<button
								type="button"
								className="sc-btn sc-btn-light sc-btn-sm"
								disabled={finish.isPending || finish.isSuccess}
								onClick={() => finish.mutate("record")}
							>
								Record in your browser
							</button>
						</>
					) : (
						<>
							<div className="flex flex-col gap-5 w-full sm:flex-row sm:justify-center">
								{macs.map((mac) => {
									const isRecommended = recommended === mac.key;
									return (
										<div
											key={mac.key}
											className="flex flex-col gap-2 items-center"
										>
											<a
												href={mac.href}
												className={`sc-btn w-full sm:min-w-[240px] !gap-3 ${isRecommended ? "sc-btn-dark" : "sc-btn-light"}`}
											>
												<FontAwesomeIcon
													icon={faApple}
													aria-hidden="true"
													className="-translate-y-0.5 !h-8 !w-auto shrink-0"
												/>
												<span className="flex flex-col gap-1 items-start text-left">
													<span>{mac.name}</span>
													<span className="text-sm font-semibold opacity-75">
														{mac.sub}
													</span>
												</span>
											</a>
											<span className="text-sm font-semibold text-[#1e66b8] min-h-5">
												{isRecommended ? "Recommended for your Mac" : ""}
											</span>
										</div>
									);
								})}
							</div>
							<p className="max-w-[460px] text-sm text-center text-[#45627f] text-pretty">
								Which Mac do I have? Open the Apple menu, choose About This Mac.
								If it says Chip, pick Apple Silicon. If it says Processor, pick
								Intel. Needs macOS 13.1 or later.
							</p>
						</>
					)}
					<button
						type="button"
						className="sc-btn sc-btn-light sc-btn-sm"
						disabled={finish.isPending || finish.isSuccess}
						onClick={() => finish.mutate("dashboard")}
					>
						{finish.isPending
							? "One moment..."
							: variant === "mac" || variant === "windows"
								? "Continue"
								: "Go to dashboard"}
					</button>
				</div>
			</div>
		</>
	);
}
