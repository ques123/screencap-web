import { useEffect, useState } from "react";

export type DesktopPlatform = "mac" | "windows";

function detect(): DesktopPlatform | null {
	const ua = navigator.userAgent;
	if (/iPhone|iPad|iPod|Android|Mobile/.test(ua)) return null;
	if (/Windows/.test(ua)) return "windows";
	if (/Macintosh|Mac OS X/.test(ua) && (navigator.maxTouchPoints ?? 0) < 2)
		return "mac";
	return null;
}

/** `undefined` until mounted, then the platform, or `null` when there is no desktop app for it. */
export function useDesktopPlatform(): DesktopPlatform | null | undefined {
	const [platform, setPlatform] = useState<DesktopPlatform | null | undefined>(
		undefined,
	);
	useEffect(() => setPlatform(detect()), []);
	return platform;
}
