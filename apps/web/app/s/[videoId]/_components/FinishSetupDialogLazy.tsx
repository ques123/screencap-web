"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

const FinishSetupDialogInner = dynamic(() => import("./FinishSetupDialog"), {
	ssr: false,
});

const DISMISSED_KEY = "screencap-finish-setup-dismissed";

/**
 * Opens the account setup dialog on the owner's own recording when they have not
 * given a name yet (see FinishSetupDialog). "Not now" hides it for the rest of
 * the browser session. Its chunk only loads for people who need it.
 */
export function FinishSetupDialog() {
	const [open, setOpen] = useState(false);
	const [mounted, setMounted] = useState(false);

	useEffect(() => {
		let dismissed = false;
		try {
			dismissed = sessionStorage.getItem(DISMISSED_KEY) === "1";
		} catch {}
		if (dismissed) return;
		setMounted(true);
		setOpen(true);
	}, []);

	if (!mounted) return null;
	return (
		<FinishSetupDialogInner
			open={open}
			onClose={() => {
				try {
					sessionStorage.setItem(DISMISSED_KEY, "1");
				} catch {}
				setOpen(false);
			}}
		/>
	);
}
