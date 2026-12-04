import { findAllQr } from "@/features/qr-phishing/decode-qr";

export const PDF_PAGE_LIMIT = 10;
const RENDER_EDGE = 1800;

export interface PdfQrCode {
  page: number;
  raw: string;
}

export interface PdfQrResult {
  codes: PdfQrCode[];
  pagesRead: number;
  totalPages: number;
}

/** Renders pages in the browser and looks for QR codes. The file is never uploaded. */
export async function decodeQrFromPdf(file: Blob, cancelled: () => boolean): Promise<PdfQrResult> {
  // Loaded on demand: the PDF engine is large and most scans are images.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const worker = new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url), {
    type: "module",
  });
  pdfjs.GlobalWorkerOptions.workerPort = worker;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  // Without this a password-protected file waits forever for input.
  task.onPassword = () => void task.destroy();

  try {
    const document_ = await task.promise;
    const pagesRead = Math.min(document_.numPages, PDF_PAGE_LIMIT);
    const codes: PdfQrCode[] = [];
    for (let number = 1; number <= pagesRead && !cancelled(); number += 1) {
      const page = await document_.getPage(number);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: RENDER_EDGE / Math.max(base.width, base.height) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas tidak tersedia di browser ini.");
      const image = context.getImageData(0, 0, canvas.width, canvas.height);
      for (const raw of findAllQr(image.data, image.width, image.height)) {
        if (!codes.some((code) => code.raw === raw)) codes.push({ page: number, raw });
      }
      page.cleanup();
    }
    return { codes, pagesRead, totalPages: document_.numPages };
  } finally {
    await task.destroy().catch(() => undefined);
    pdfjs.GlobalWorkerOptions.workerPort = null;
    worker.terminate();
  }
}
