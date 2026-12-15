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

const SUBJECT_NAME_MAX = 60;

function cleanName(name: string) {
	// Names are plain text. Drop control characters and line breaks so they can't bend the subject.
	// biome-ignore lint/suspicious/noControlCharactersInRegex: intentional
	return name.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
}

export function screencapExpiredViewSubject(videoName: string) {
	const name = cleanName(videoName) || "Untitled video";
	const short =
		name.length > SUBJECT_NAME_MAX
			? `${name.slice(0, SUBJECT_NAME_MAX - 3).trimEnd()}...`
			: name;
	return `Someone tried to watch "${short}"`;
}

export function ScreencapExpiredView({
	email = "",
	videoName = "",
	retentionDays = 14,
	webUrl = "https://screencap.co",
	manageNotificationsUrl,
}: {
	email: string;
	videoName: string;
	retentionDays: number;
	webUrl: string;
	manageNotificationsUrl?: string;
}) {
	const name = cleanName(videoName) || "Untitled video";
	return (
		<Html>
			<Head />
			<Preview>{screencapExpiredViewSubject(videoName)}</Preview>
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
							{screencapExpiredViewSubject(videoName)}
						</Heading>
						<Text className="text-sm leading-6 text-black">
							{`Someone opened the link to "${name}", but the video has expired, so they could not watch it.`}
						</Text>
						<Text className="text-sm leading-6 text-black">
							{`Your account is on the free plan, where videos stay available for ${retentionDays} days.`}
						</Text>
						<Section className="my-8 text-center">
							<Link
								className="rounded-full bg-black px-6 py-3 text-center text-[12px] font-semibold text-white no-underline"
								href={`${webUrl}/dashboard/settings/plan`}
							>
								Upgrade to Pro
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

export default ScreencapExpiredView;
