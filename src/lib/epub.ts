import JSZip from "jszip";
import { PdfLoadError, type OutlineNode, type SearchResult } from "../types";
import { buildSnippet } from "./pdf";

export interface EpubChapter {
  href: string;
  bodyHtml: string;
}

export interface EpubDocument {
  title: string;
  coverDataUrl: string | null;
  chapters: EpubChapter[];
  rawOutline: Array<{ title: string; href: string }>;
}

export interface PaginatedEpub {
  pagesHtml: string[];
  pagesText: string[];
  outline: OutlineNode[];
  fontSizePx: number;
}

function dirnamePosix(filePath: string): string {
  const idx = filePath.lastIndexOf("/");
  return idx === -1 ? "" : filePath.slice(0, idx + 1);
}

function resolvePosixPath(baseDir: string, relPath: string): string {
  const cleanRel = relPath.split("#")[0].split("?")[0];
  if (!cleanRel) return "";
  const combined = cleanRel.startsWith("/") ? cleanRel.slice(1) : baseDir + cleanRel;
  const parts = combined.split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      out.pop();
    } else {
      out.push(part);
    }
  }
  return out.join("/");
}

function guessMimeType(filePath: string, fallback = "application/octet-stream"): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  return fallback;
}

async function readZipEntryAsDataUrl(
  zip: JSZip,
  path: string,
  mimeHint?: string,
): Promise<string | null> {
  const entry = zip.file(path);
  if (!entry) return null;
  const base64 = await entry.async("base64");
  const mime = mimeHint || guessMimeType(path, "image/png");
  return `data:${mime};base64,${base64}`;
}

function sanitizeXmlHtmlElement(
  el: Element,
  chapterDir: string,
  imageDataMap: Map<string, string>,
): void {
  const forbiddenTags = new Set([
    "script",
    "style",
    "iframe",
    "object",
    "embed",
    "link",
    "meta",
    "base",
    "form",
  ]);

  const toRemove: Element[] = [];
  const walk = (node: Element) => {
    const tag = node.tagName.toLowerCase();
    if (forbiddenTags.has(tag)) {
      toRemove.push(node);
      return;
    }

    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on") || name === "style") {
        node.removeAttribute(attr.name);
        continue;
      }
      if ((name === "href" || name === "src" || name === "xlink:href") && /^\s*javascript:/i.test(attr.value)) {
        node.removeAttribute(attr.name);
      }
    }

    if (tag === "img" || tag === "image") {
      const srcAttr = node.getAttribute("src") || node.getAttribute("xlink:href") || "";
      if (srcAttr && !srcAttr.startsWith("data:") && !srcAttr.startsWith("http")) {
        const resolved = resolvePosixPath(chapterDir, srcAttr);
        const dataUrl = imageDataMap.get(resolved);
        if (dataUrl) {
          node.setAttribute("src", dataUrl);
          node.removeAttribute("xlink:href");
        }
      }
    }

    if (tag === "a") {
      const href = node.getAttribute("href") || "";
      if (/^https?:/i.test(href)) {
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noopener noreferrer");
      } else {
        node.removeAttribute("href");
      }
    }

    for (const child of Array.from(node.children)) {
      walk(child);
    }
  };

  walk(el);
  for (const r of toRemove) r.remove();
}

export async function loadEpubFromBlob(blob: Blob): Promise<EpubDocument> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(blob);
  } catch {
    throw new PdfLoadError(
      "corrupt",
      "This file could not be opened as a valid EPUB archive.",
    );
  }

  const containerEntry = zip.file("META-INF/container.xml");
  if (!containerEntry) {
    throw new PdfLoadError("corrupt", "Missing container.xml inside this EPUB.");
  }

  const containerXml = await containerEntry.async("text");
  const parser = new DOMParser();
  const containerDoc = parser.parseFromString(containerXml, "application/xml");
  const rootfile = containerDoc.querySelector("rootfile");
  const opfPath = rootfile?.getAttribute("full-path");
  if (!opfPath) {
    throw new PdfLoadError("corrupt", "Could not locate package OPF inside EPUB.");
  }

  const opfEntry = zip.file(opfPath);
  if (!opfEntry) {
    throw new PdfLoadError("corrupt", "Referenced EPUB package file is missing.");
  }

  const opfXml = await opfEntry.async("text");
  const opfDoc = parser.parseFromString(opfXml, "application/xml");
  const opfDir = dirnamePosix(opfPath);

  const titleEl = opfDoc.querySelector("metadata title, dc\\:title, title");
  const title = titleEl?.textContent?.trim() || "Untitled EPUB";

  const manifestMap = new Map<
    string,
    { href: string; mediaType: string; properties: string }
  >();
  let navHref: string | null = null;
  let ncxHref: string | null = null;
  let coverHref: string | null = null;

  const coverMeta = opfDoc.querySelector('metadata meta[name="cover"]');
  const coverId = coverMeta?.getAttribute("content") ?? null;

  for (const item of Array.from(opfDoc.querySelectorAll("manifest > item"))) {
    const id = item.getAttribute("id") ?? "";
    const href = item.getAttribute("href") ?? "";
    const mediaType = item.getAttribute("media-type") ?? "";
    const properties = item.getAttribute("properties") ?? "";
    if (!id || !href) continue;

    const fullPath = resolvePosixPath(opfDir, href);
    manifestMap.set(id, { href: fullPath, mediaType, properties });

    if (properties.split(/\s+/).includes("nav")) {
      navHref = fullPath;
    }
    if (mediaType === "application/x-dtbncx+xml") {
      ncxHref = fullPath;
    }
    if (
      properties.split(/\s+/).includes("cover-image") ||
      (coverId && id === coverId)
    ) {
      coverHref = fullPath;
    }
  }

  const imageDataMap = new Map<string, string>();
  for (const item of manifestMap.values()) {
    if (item.mediaType.startsWith("image/")) {
      const dataUrl = await readZipEntryAsDataUrl(zip, item.href, item.mediaType);
      if (dataUrl) {
        imageDataMap.set(item.href, dataUrl);
      }
    }
  }

  const coverDataUrl = coverHref ? imageDataMap.get(coverHref) ?? null : null;

  const spineIds = Array.from(opfDoc.querySelectorAll("spine > itemref"))
    .map((ref) => ref.getAttribute("idref"))
    .filter((id): id is string => Boolean(id));

  const chapters: EpubChapter[] = [];
  for (const idref of spineIds) {
    const item = manifestMap.get(idref);
    if (!item) continue;
    const entry = zip.file(item.href);
    if (!entry) continue;
    const rawHtml = await entry.async("text");
    const htmlDoc = parser.parseFromString(rawHtml, "text/html");
    const body = htmlDoc.body;
    if (!body) continue;
    sanitizeXmlHtmlElement(body, dirnamePosix(item.href), imageDataMap);
    if (body.innerHTML.trim()) {
      chapters.push({ href: item.href, bodyHtml: body.innerHTML });
    }
  }

  if (chapters.length === 0) {
    throw new PdfLoadError("corrupt", "No readable chapters were found in this EPUB.");
  }

  const rawOutline: Array<{ title: string; href: string }> = [];
  if (navHref && zip.file(navHref)) {
    const navText = await zip.file(navHref)!.async("text");
    const navDoc = parser.parseFromString(navText, "text/html");
    const tocLinks = navDoc.querySelectorAll('nav[epub\\:type="toc"] a, nav a');
    for (const a of Array.from(tocLinks)) {
      const label = a.textContent?.trim();
      const href = a.getAttribute("href");
      if (label && href) {
        rawOutline.push({
          title: label,
          href: resolvePosixPath(dirnamePosix(navHref), href),
        });
      }
    }
  } else if (ncxHref && zip.file(ncxHref)) {
    const ncxText = await zip.file(ncxHref)!.async("text");
    const ncxDoc = parser.parseFromString(ncxText, "application/xml");
    for (const np of Array.from(ncxDoc.querySelectorAll("navPoint"))) {
      const label = np.querySelector("navLabel > text")?.textContent?.trim();
      const src = np.querySelector("content")?.getAttribute("src");
      if (label && src) {
        rawOutline.push({
          title: label,
          href: resolvePosixPath(dirnamePosix(ncxHref), src),
        });
      }
    }
  }

  return { title, coverDataUrl, chapters, rawOutline };
}

/**
 * Paginate EPUB chapter HTML into discrete page fragments fitted to pageWidth x pageHeight.
 */
export function paginateEpub(
  epub: EpubDocument,
  pageWidth: number,
  pageHeight: number,
): PaginatedEpub {
  const padX = Math.max(18, Math.round(pageWidth * 0.08));
  const padY = Math.max(18, Math.round(pageHeight * 0.07));
  const innerWidth = Math.max(120, pageWidth - padX * 2);
  const innerHeight = Math.max(140, pageHeight - padY * 2);
  const fontSizePx = Math.max(13, Math.min(18, Math.round(pageWidth / 26)));

  const probe = document.createElement("div");
  probe.className = "epub-measure-probe";
  probe.style.cssText = `
    position: fixed;
    left: -99999px;
    top: 0;
    width: ${innerWidth}px;
    height: auto;
    padding: 0;
    margin: 0;
    font-family: Georgia, "Times New Roman", serif;
    font-size: ${fontSizePx}px;
    line-height: 1.55;
    visibility: hidden;
    pointer-events: none;
  `;
  document.body.appendChild(probe);

  const pagesHtml: string[] = [];
  const pagesText: string[] = [];
  const chapterStartPage = new Map<string, number>();

  const flushPage = () => {
    const html = probe.innerHTML.trim();
    const text = (probe.textContent ?? "").replace(/\s+/g, " ").trim();
    if (html) {
      pagesHtml.push(html);
      pagesText.push(text);
    }
    probe.innerHTML = "";
  };

  if (epub.coverDataUrl) {
    pagesHtml.push(
      `<div class="epub-cover-wrap"><img src="${epub.coverDataUrl}" alt="Book cover" class="epub-cover-img" /></div>`,
    );
    pagesText.push(epub.title);
  }

  const splitTextNodeAcrossPages = (
    containerTag: string,
    text: string,
  ) => {
    const words = text.split(/(\s+)/);
    let currentEl = document.createElement(containerTag);
    probe.appendChild(currentEl);

    for (const token of words) {
      const before = currentEl.textContent ?? "";
      currentEl.textContent = before + token;
      if (probe.scrollHeight > innerHeight && before.trim().length > 0) {
        currentEl.textContent = before;
        flushPage();
        currentEl = document.createElement(containerTag);
        currentEl.textContent = token.trimStart();
        probe.appendChild(currentEl);
      }
    }
  };

  const parser = new DOMParser();

  try {
    for (const chapter of epub.chapters) {
      chapterStartPage.set(chapter.href, pagesHtml.length + 1);
      const parsed = parser.parseFromString(chapter.bodyHtml, "text/html");
      const blocks = Array.from(parsed.body.children);
      if (blocks.length === 0 && parsed.body.textContent?.trim()) {
        const p = document.createElement("p");
        p.textContent = parsed.body.textContent.trim();
        blocks.push(p);
      }

      for (const block of blocks) {
        const clone = block.cloneNode(true) as HTMLElement;
        probe.appendChild(clone);

        if (probe.scrollHeight > innerHeight) {
          probe.removeChild(clone);
          if (probe.children.length > 0) {
            flushPage();
          }
          probe.appendChild(clone);

          // If a single long paragraph exceeds an empty page, split by words.
          if (probe.scrollHeight > innerHeight) {
            probe.removeChild(clone);
            const txt = clone.textContent?.trim();
            if (txt) {
              splitTextNodeAcrossPages(
                clone.tagName.toLowerCase() === "p" ? "p" : "div",
                txt,
              );
            } else {
              probe.appendChild(clone);
              flushPage();
            }
          }
        }
      }

      if (probe.children.length > 0) {
        flushPage();
      }
    }
  } finally {
    probe.remove();
  }

  if (pagesHtml.length === 0) {
    pagesHtml.push(`<p>${epub.title}</p>`);
    pagesText.push(epub.title);
  }

  const outline: OutlineNode[] = epub.rawOutline.map((item) => ({
    title: item.title,
    pageNumber: chapterStartPage.get(item.href) ?? null,
    items: [],
  }));

  return { pagesHtml, pagesText, outline, fontSizePx };
}

export function searchEpubPages(
  pagesText: string[],
  rawQuery: string,
): SearchResult[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];

  const results: SearchResult[] = [];
  for (let i = 0; i < pagesText.length; i++) {
    const text = pagesText[i];
    const lower = text.toLowerCase();
    const firstIdx = lower.indexOf(query);
    if (firstIdx === -1) continue;

    let matchCount = 0;
    let cursor = firstIdx;
    while (cursor !== -1) {
      matchCount += 1;
      cursor = lower.indexOf(query, cursor + query.length);
    }

    results.push({
      pageNumber: i + 1,
      snippet: buildSnippet(text, firstIdx, query.length),
      matchCount,
    });
  }
  return results;
}
