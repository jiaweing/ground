/// <reference lib="webworker" />
// PDF.js starts itself in a worker: this file gives the bundler one to build.
import "pdfjs-dist/legacy/build/pdf.worker.min.mjs";
