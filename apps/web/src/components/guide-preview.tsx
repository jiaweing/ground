import { GUIDE_INTRO, GUIDE_NOTE, GUIDE_TITLE } from "@/lib/first-visit";

/**
 * The first lines of the guide, as the page view and the editor draw them
 * (page-view.tsx, page-header.tsx, elements.tsx in @ground/editor), so nothing
 * moves when those take over. Only seen on a first visit (first-visit.ts).
 */
export function GuidePreview() {
	return (
		<div className="pointer-events-none fixed inset-0 hidden pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] [[data-first-visit]_&]:flex">
			<div className="hidden w-[248px] shrink-0 md:block" />
			<div className="flex min-w-0 flex-1 flex-col">
				<div className="h-11 pointer-coarse:h-12 shrink-0" />
				<div className="min-h-0 flex-1 overflow-hidden md:[scrollbar-gutter:stable_both-edges]">
					<div className="mx-auto w-full max-w-[912px] px-5 pt-8 md:px-24 md:pt-20">
						<div className="mb-2 h-7" />
						<p className="m-0 mb-2 font-medium text-[30px] leading-[1.2] tracking-[-0.02em] md:text-[40px]">
							{GUIDE_TITLE}
						</p>
						<div className="whitespace-pre-wrap text-base leading-[1.6]">
							<p className="m-0 mb-0.5 py-[3px]">{GUIDE_INTRO}</p>
							<div className="my-1 rounded-2xl bg-muted p-4">
								<p className="m-0 mb-0.5 py-[3px]">{GUIDE_NOTE}</p>
							</div>
						</div>
					</div>
				</div>
			</div>
		</div>
	);
}
