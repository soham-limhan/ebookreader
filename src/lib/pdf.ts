import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PdfLoadError, type OutlineNode } from "../types";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

export type { PDFDocumentProxy };

function mapPdfError(err: unknown): PdfLoadError {
  if (err instanceof PdfLoadError) {
    return err;
  }
  const name = err instanceof Error ? err.name : "";
  const message = err instanceof Error ? err.message : String(err);

  if (name === "PasswordException" || /password/i.test(message)) {
    return new PdfLoadError(
      "password",
      "This PDF is password-protected. Unlock it before adding it to your library.",
    );
  }

  if (
    name === "InvalidPDFException" ||
    name === "MissingPDFException" ||
    /invalid pdf/i.test(message)
  ) {
    return new PdfLoadError(
      "corrupt",
      "This file could not be read as a valid PDF. It may be damaged or incomplete.",
    );
  }

  return new PdfLoadError(
    "unknown",
    "Something went wrong while opening this PDF. Try another file.",
  );
}

export async function loadPdfFromBlob(blob: Blob): Promise<PDFDocumentProxy> {
  try {
    const buffer = await blob.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
    return await loadingTask.promise;
  } catch (err) {
    throw mapPdfError(err);
  }
}

export async function getPageAspectRatio(
  doc: PDFDocumentProxy,
  pageNumber = 1,
): Promise<number> {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  return viewport.height > 0 ? viewport.width / viewport.height : 0.72;
}

export async function renderCoverThumbnail(
  doc: PDFDocumentProxy,
  targetCssWidth = 280,
): Promise<string | null> {
  try {
    const page = await doc.getPage(1);
    const baseViewport = page.getViewport({ scale: 1 });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = (targetCssWidth * dpr) / baseViewport.width;
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));

    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return null;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    return canvas.toDataURL("image/webp", 0.86);
  } catch {
    return null;
  }
}

export interface PageImageRenderHandle {
  promise: Promise<string | null>;
  cancel: () => void;
}

/**
 * Render a PDF page offscreen at devicePixelRatio and return an Object URL.
 * Using an Object URL in an <img> ensures StPageFlip's cloneNode(true) during
 * curl animations preserves the rendered bitmap instead of cloning a blank canvas.
 */
export function renderPageToObjectUrl(
  doc: PDFDocumentProxy,
  pageNumber: number,
  targetCssWidth: number,
  zoom = 1,
): PageImageRenderHandle {
  let activeTask: RenderTask | null = null;
  let cancelled = false;

  const promise = (async (): Promise<string | null> => {
    const page = await doc.getPage(pageNumber);
    if (cancelled) return null;

    const baseViewport = page.getViewport({ scale: 1 });
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const pixelScale = Math.min(
      ((targetCssWidth * zoom) / baseViewport.width) * dpr,
      4.5,
    );
    const viewport = page.getViewport({ scale: Math.max(0.25, pixelScale) });

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));

    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx || cancelled) return null;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    activeTask = page.render({ canvas, canvasContext: ctx, viewport });
    await activeTask.promise;
    if (cancelled) {
      canvas.width = 0;
      canvas.height = 0;
      return null;
    }

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), "image/webp", 0.92);
    });
    // Free offscreen backing store immediately after encoding.
    canvas.width = 0;
    canvas.height = 0;

    if (!blob || cancelled) return null;
    return URL.createObjectURL(blob);
  })();

  return {
    promise,
    cancel: () => {
      cancelled = true;
      if (activeTask) {
        try {
          activeTask.cancel();
        } catch {
          // pdf.js throws if cancel runs after completion.
        }
      }
    },
  };
}

type RawOutlineItem = Awaited<ReturnType<PDFDocumentProxy["getOutline"]>> extends
  | (infer T)[]
  | null
  ? T
  : never;

async function resolveDestPage(
  doc: PDFDocumentProxy,
  dest: RawOutlineItem["dest"],
): Promise<number | null> {
  if (!dest) return null;
  try {
    const resolved =
      typeof dest === "string" ? await doc.getDestination(dest) : dest;
    if (!Array.isArray(resolved) || resolved.length === 0) return null;
    const ref = resolved[0];
    if (ref && typeof ref === "object") {
      const index = await doc.getPageIndex(
        ref as Parameters<PDFDocumentProxy["getPageIndex"]>[0],
      );
      return index + 1;
    }
    if (typeof ref === "number") {
      return ref + 1;
    }
  } catch {
    return null;
  }
  return null;
}

async function mapOutlineItems(
  doc: PDFDocumentProxy,
  items: RawOutlineItem[],
): Promise<OutlineNode[]> {
  const nodes: OutlineNode[] = [];
  for (const item of items) {
    const pageNumber = await resolveDestPage(doc, item.dest);
    const children =
      item.items && item.items.length > 0
        ? await mapOutlineItems(doc, item.items)
        : [];
    nodes.push({
      title: item.title?.trim() || "Untitled section",
      pageNumber,
      items: children,
    });
  }
  return nodes;
}

export async function extractOutline(
  doc: PDFDocumentProxy,
): Promise<OutlineNode[]> {
  try {
    const raw = await doc.getOutline();
    if (!raw || raw.length === 0) return [];
    return await mapOutlineItems(doc, raw);
  } catch {
    return [];
  }
}

export function titleFromFileName(fileName: string): string {
  return (
    fileName
      .replace(/\.pdf$/i, "")
      .replace(/[_]+/g, " ")
      .trim() || "Untitled PDF"
  );
}
