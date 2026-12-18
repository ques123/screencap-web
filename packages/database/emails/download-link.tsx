import type { ReactNode } from "react";
import {
	BODY_FONT,
	DEFAULT_WEB_URL,
	DISPLAY_FONT,
	EmailDocument,
	EmailFooter,
	EmailHeading,
	EmailParagraph,
	KIT,
} from "./components/screencap-email-kit";

function DownloadRow({
	href,
	label,
	note,
	dark,
}: {
	href: string;
	label: ReactNode;
	note: string;
	dark?: boolean;
}) {
	return (
		<tr>
			<td style={{ paddingBottom: "12px" }}>
				<a
					href={href}
					style={{
						display: "block",
						backgroundColor: dark ? KIT.navy : "#ffffff",
						backgroundImage: dark
							? `linear-gradient(${KIT.navy},${KIT.navy})`
							: undefined,
						color: dark ? "#ffffff" : KIT.navy,
						textDecoration: "none",
						border: `3px solid ${KIT.navy}`,
						borderBottom: `7px solid ${dark ? KIT.navyDeep : KIT.navy}`,
						borderRadius: "16px",
						padding: "12px 18px",
					}}
				>
					<span
						className={dark ? "sc-blend-screen" : undefined}
						style={{ display: "block" }}
					>
						<span
							className={dark ? "sc-blend-diff" : undefined}
							style={{ display: "block" }}
						>
							<span
								style={{
									display: "block",
									fontFamily: DISPLAY_FONT,
									fontWeight: 800,
									fontSize: "18px",
									lineHeight: "22px",
								}}
							>
								{label}
							</span>
							<span
								style={{
									display: "block",
									fontFamily: BODY_FONT,
									fontSize: "13px",
									lineHeight: "18px",
									opacity: 0.8,
								}}
							>
								{note}
							</span>
						</span>
					</span>
				</a>
			</td>
		</tr>
	);
}

export function DownloadLink({ email = "" }: { email: string }) {
	void email;
	const web = DEFAULT_WEB_URL;
	return (
		<EmailDocument preview="Your Screencap download links">
			<EmailHeading>Your download links</EmailHeading>
			<EmailParagraph margin="0 0 18px">
				Open this on the computer you want to record on and pick yours.
			</EmailParagraph>
			<table
				role="presentation"
				width="100%"
				cellPadding={0}
				cellSpacing={0}
				border={0}
				style={{ borderCollapse: "separate" }}
			>
				<tbody>
					<DownloadRow
						dark
						href={`${web}/download/apple-silicon`}
						label={
							<>
								<span style={{ color: KIT.rec }}>&#9679;</span>&nbsp; Mac with
								Apple Silicon
							</>
						}
						note="M1 or newer, macOS 13.1 or later"
					/>
					<DownloadRow
						href={`${web}/download/apple-intel`}
						label="Mac with Intel"
						note="macOS 13.1 or later"
					/>
					<DownloadRow
						href={`${web}/download/windows`}
						label="Windows"
						note="Windows 10 or 11"
					/>
				</tbody>
			</table>
			<EmailFooter
				text="You get this email because you asked for the download links on"
				linkText="screencap.co"
				linkHref={web}
			/>
		</EmailDocument>
	);
}
