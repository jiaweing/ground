import { shotPath } from "@/lib/shots";

interface ShotProps {
	/** What the picture shows, for people who do not see it. */
	alt: string;
	/** The first picture of a page that is on screen at once loads right away. */
	first?: boolean;
	/** The picture's name in `public/shots`. */
	name: string;
	/** A phone shows `<name>-phone`, the same screen as it is on a phone. */
	phone?: boolean;
}

const THEMES = [
	{ show: "dark:hidden", theme: "light" },
	{ show: "hidden dark:block", theme: "dark" },
] as const;

/** A picture of the app in the reader's theme. The other theme's is not loaded. */
export function Shot({ alt, first, name, phone }: ShotProps) {
	return THEMES.map(({ show, theme }) => (
		<picture className={`not-prose my-6 ${show}`} key={theme}>
			{phone ? (
				<source
					height={844}
					media="(max-width: 639px)"
					srcSet={shotPath(`${name}-phone`, theme)}
					width={390}
				/>
			) : null}
			{/* biome-ignore lint/performance/noImgElement: a static export has no image server */}
			<img
				alt={alt}
				className={`h-auto rounded-xl bg-fd-muted ${
					phone ? "mx-auto w-full max-w-72 sm:max-w-none" : "w-full"
				}`}
				height={800}
				loading={first ? "eager" : "lazy"}
				src={shotPath(name, theme)}
				width={1280}
			/>
		</picture>
	));
}
