"use client";

import { Button, type ButtonProps } from "@cap/ui";
import { faApple, faWindows } from "@fortawesome/free-brands-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useDesktopPlatform } from "hooks/useDesktopPlatform";

type DesktopAppButtonProps = {
	/** The Mac app has signed in to this account (server-side check). */
	hasMacApp: boolean;
	/** The Windows app has signed in to this account (server-side check). */
	hasWindowsApp: boolean;
	className?: string;
	size?: ButtonProps["size"];
	variant?: ButtonProps["variant"];
};

// Mac and Windows visitors only: "Open Mac app" or "Open Windows app" (deep link) when that
// platform's app is signed in to this account, otherwise "Get the ..." (download page).
export function DesktopAppButton({
	hasMacApp,
	hasWindowsApp,
	className,
	size = "sm",
	variant = "white",
}: DesktopAppButtonProps) {
	const platform = useDesktopPlatform();
	if (!platform) return null;

	const windows = platform === "windows";
	const hasApp = windows ? hasWindowsApp : hasMacApp;
	const name = windows ? "Windows" : "Mac";

	return (
		<Button
			href={
				hasApp ? "screencap-desktop://" : windows ? "/windows" : "/download"
			}
			size={size}
			variant={variant}
			className={`flex gap-2 items-center ${className ?? ""}`}
		>
			<FontAwesomeIcon
				className="size-3.5"
				icon={windows ? faWindows : faApple}
			/>
			{hasApp ? `Open ${name} app` : `Get the ${name} app`}
		</Button>
	);
}
