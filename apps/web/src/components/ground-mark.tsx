// The Ground mark: two leaves over a ground line. One colour, taken from the text colour.
// Source file: docs/assets/logo/ground-mark.svg
const MARK =
	"M88 400H424A48 48 0 0 1 472 448A48 48 0 0 1 424 496H88A48 48 0 0 1 40 448A48 48 0 0 1 88 400ZM245 374L312 374A160 160 0 0 0 472 214L472 153A22 22 0 0 0 450 131L389 131A160 160 0 0 0 229 291L229 358A16 16 0 0 0 245 374ZM187 374L148 374A108 108 0 0 1 40 266L40 227A16 16 0 0 1 56 211L95 211A108 108 0 0 1 203 319L203 358A16 16 0 0 1 187 374Z";

export function GroundMark({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={className}
			fill="currentColor"
			viewBox="24 81.5 464 464"
			xmlns="http://www.w3.org/2000/svg"
		>
			<path d={MARK} />
		</svg>
	);
}
