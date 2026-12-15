import { CAP_LOGO_URL } from "@cap/utils";
import {
	Body,
	Container,
	Head,
	Heading,
	Html,
	Img,
	Link,
	Preview,
	Section,
	Tailwind,
	Text,
} from "@react-email/components";
import Footer from "./components/Footer";

export const EXPIRY_WARNING_MAX_LISTED = 10;

export function screencapExpiryWarningSubject(count: number) {
	return count === 1
		? "1 of your videos expires in the next 24 hours"
		: `${count} of your videos expire in the next 24 hours`;
}

export type ExpiryWarningVideo = { id: string; name: string };

export function ScreencapExpiryWarning({
	email = "",
	videos = [],
	retentionDays = 14,
	webUrl = "https://screencap.co",
	manageNotificationsUrl,
}: {
	email: string;
	videos: ExpiryWarningVideo[];
	retentionDays: number;
	webUrl: string;
	manageNotificationsUrl?: string;
}) {
	const heading = screencapExpiryWarningSubject(videos.length);
	const listed = videos.slice(0, EXPIRY_WARNING_MAX_LISTED);
	const more = videos.length - listed.length;
	return (
		<Html>
			<Head />
			<Preview>{heading}</Preview>
			<Tailwind>
				<Body className="mx-auto my-auto bg-gray-1 font-sans">
					<Container className="mx-auto my-10 max-w-[500px] rounded border border-solid border-gray-200 px-10 py-5">
						<Section className="mt-8">
							<Img
								src={CAP_LOGO_URL}
								width="40"
								height="40"
								alt="Screencap"
								className="mx-auto my-0"
							/>
						</Section>
						<Heading className="mx-0 my-7 p-0 text-center text-xl font-semibold text-black">
							{heading}
						</Heading>
						<Text className="text-sm leading-6 text-black">
							On the free plan, videos stay available for {retentionDays} days
							after you record them. After that their links stop working and
							they leave your library.
						</Text>
						<Section className="my-4">
							{listed.map((v) => (
								<Text key={v.id} className="my-1 text-sm leading-6 text-black">
									{"- "}
									<Link
										href={`${webUrl}/s/${v.id}`}
										className="text-black underline"
									>
										{v.name.trim() || "Untitled video"}
									</Link>
								</Text>
							))}
							{more > 0 && (
								<Text className="my-1 text-sm leading-6 text-black">
									{`and ${more} more`}
								</Text>
							)}
						</Section>
						<Section className="my-8 text-center">
							<Link
								className="rounded-full bg-black px-6 py-3 text-center text-[12px] font-semibold text-white no-underline"
								href={`${webUrl}/dashboard/settings/plan`}
							>
								Keep my videos with Pro
							</Link>
						</Section>
						<Text className="text-center text-[12px] leading-6 text-gray-500">
							Pro is $5 a month. Cancel any time.
						</Text>
						<Footer
							email={email}
							manageNotificationsUrl={manageNotificationsUrl}
						/>
					</Container>
				</Body>
			</Tailwind>
		</Html>
	);
}

export default ScreencapExpiryWarning;
