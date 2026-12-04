import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  PdfLoadError,
  type OutlineNode,
  type PageLinkAnnotation,
  type SearchResult,
} from "../types";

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

function isSafeExternalUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return (
      parsed.protocol === "https:" ||
      parsed.protocol === "http:" ||
      parsed.protocol === "mailto:"
    );
  } catch {
    return false;
  }
}

export async function getPageLinks(
  doc: PDFDocumentProxy,
  pageNumber: number,
): Promise<PageLinkAnnotation[]> {
  try {
    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const annotations = await page.getAnnotations();
    const links: PageLinkAnnotation[] = [];

    for (const ann of annotations) {
      if (ann.subtype !== "Link" || !Array.isArray(ann.rect) || ann.rect.length !== 4) {
        continue;
      }

      const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(
        ann.rect as [number, number, number, number],
      );
      const minX = Math.max(0, Math.min(x1, x2));
      const maxX = Math.min(viewport.width, Math.max(x1, x2));
      const minY = Math.max(0, Math.min(y1, y2));
      const maxY = Math.min(viewport.height, Math.max(y1, y2));

      const widthPct = ((maxX - minX) / viewport.width) * 100;
      const heightPct = ((maxY - minY) / viewport.height) * 100;
      if (widthPct <= 0.2 || heightPct <= 0.2) continue;

      let destPage: number | null = null;
      if (ann.dest) {
        destPage = await resolveDestPage(doc, ann.dest);
      }

      const url =
        typeof ann.url === "string" && isSafeExternalUrl(ann.url)
          ? ann.url
          : null;

      if (destPage === null && url === null) continue;

      links.push({
        leftPct: (minX / viewport.width) * 100,
        topPct: (minY / viewport.height) * 100,
        widthPct,
        heightPct,
        destPage,
        url,
      });
    }

    return links;
  } catch {
    return [];
  }
}

async function getPageSearchText(
  doc: PDFDocumentProxy,
  pageNumber: number,
  cache: Map<number, string>,
): Promise<string> {
  const cached = cache.get(pageNumber);
  if (cached !== undefined) return cached;

  const page = await doc.getPage(pageNumber);
  const content = await page.getTextContent();
  const parts: string[] = [];
  for (const item of content.items) {
    if ("str" in item && typeof item.str === "string") {
      parts.push(item.str);
      if ("hasEOL" in item && item.hasEOL) {
        parts.push("\n");
      }
    }
  }
  const joined = parts.join(" ").replace(/\s+/g, " ").trim();
  cache.set(pageNumber, joined);
  return joined;
}

function buildSnippet(text: string, matchIndex: number, queryLen: number): string {
  const start = Math.max(0, matchIndex - 38);
  const end = Math.min(text.length, matchIndex + queryLen + 52);
  let slice = text.slice(start, end).trim();
  if (start > 0) slice = "..." + slice;
  if (end < text.length) slice = slice + "...";
  return slice;
}

export async function searchPdfDocument(
  doc: PDFDocumentProxy,
  rawQuery: string,
  textCache: Map<number, string>,
  onProgress: (scanned: number, total: number, results: SearchResult[]) => void,
  signal: AbortSignal,
): Promise<SearchResult[]> {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];

  const results: SearchResult[] = [];
  const total = doc.numPages;

  for (let p = 1; p <= total; p++) {
    if (signal.aborted) break;
    const text = await getPageSearchText(doc, p, textCache);
    if (signal.aborted) break;

    const lower = text.toLowerCase();
    const firstIdx = lower.indexOf(query);
    if (firstIdx !== -1) {
      let matchCount = 0;
      let cursor = firstIdx;
      while (cursor !== -1) {
        matchCount += 1;
        cursor = lower.indexOf(query, cursor + query.length);
      }
      results.push({
        pageNumber: p,
        snippet: buildSnippet(text, firstIdx, query.length),
        matchCount,
      });
    }

    if (p % 8 === 0 || p === total) {
      onProgress(p, total, [...results]);
      await new Promise((r) => window.setTimeout(r, 0));
    }
  }

  return results;
}
