// The Ground mark: a round four-petal bloom with a leaf-shaped centre. One colour, taken from the text colour.
// Source file: docs/assets/logo/ground-mark.svg
const MARK =
	"M146 146A110 110 0 0 1 366 146A110 110 0 0 1 366 366A110 110 0 0 1 146 366A110 110 0 0 1 146 146ZM288 170A118 118 0 0 0 170 288L170 328A14 14 0 0 0 184 342L224 342A118 118 0 0 0 342 224L342 184A14 14 0 0 0 328 170L288 170Z";

export function GroundMark({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={className}
			fill="currentColor"
			viewBox="24 24 464 464"
			xmlns="http://www.w3.org/2000/svg"
		>
			<path d={MARK} />
		</svg>
	);
}
