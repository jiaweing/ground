/** PDF.js, then its page viewer, which takes the library from `globalThis`. */
export const loadPdfjs = async () => {
	const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
	Object.assign(globalThis, { pdfjsLib: pdfjs });
	const viewer = await import("pdfjs-dist/legacy/web/pdf_viewer.mjs");
	return { pdfjs, viewer };
};
