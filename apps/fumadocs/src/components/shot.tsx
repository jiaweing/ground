import { shotPath } from "@/lib/shots";

interface ShotProps {
	/** What the picture shows, for people who do not see it. */
	alt: string;
	/** The picture's name in `public/shots`. A name on `-phone` is of a phone. */
	name: string;
	/** A narrow screen shows `<name>-phone`, the same place in the phone app. */
	phone?: boolean;
}

const THEMES = [
	{ show: "block dark:hidden", theme: "light" },
	{ show: "hidden dark:block", theme: "dark" },
] as const;

const DESKTOP = { height: 800, width: 1280 };
const PHONE = { height: 844, width: 390 };

/** A picture of the app in the reader's theme. The other one is not loaded. */
export function Shot({ alt, name, phone }: ShotProps) {
	const ofPhone = name.endsWith("-phone");
	const size = ofPhone ? PHONE : DESKTOP;
	// On a card, so a white page of the app has an edge on a white page here.
	let card = "";
	if (ofPhone) {
		card = "mx-auto max-w-72";
	} else if (phone) {
		card = "mx-auto max-w-72 sm:max-w-none";
	}
	return (
		<div className={`not-prose my-6 rounded-2xl bg-fd-muted p-2 ${card}`}>
			{THEMES.map(({ show, theme }) => (
				<picture className={show} key={theme}>
					{phone ? (
						<source
							height={PHONE.height}
							media="(max-width: 639px)"
							srcSet={shotPath(`${name}-phone`, theme)}
							width={PHONE.width}
						/>
					) : null}
					{/* biome-ignore lint/performance/noImgElement: a static export has no image server */}
					<img
						alt={alt}
						className="h-auto w-full rounded-lg"
						height={size.height}
						loading="lazy"
						src={shotPath(name, theme)}
						width={size.width}
					/>
				</picture>
			))}
		</div>
	);
}
