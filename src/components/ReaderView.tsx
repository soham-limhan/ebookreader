import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { PageFlip } from "page-flip";
import { useBookLayout } from "../hooks/useBookLayout";
import {
  addBookHighlight,
  addBookNote,
  deleteBookHighlight,
  deleteBookNote,
  getBook,
  recordReadingPace,
  toggleBookBookmark,
  updateBookProgress,
} from "../lib/db";
import { loadEpubFromBlob, paginateEpub, type EpubDocument } from "../lib/epub";
import {
  extractOutline,
  getPageAspectRatio,
  getPageLinks,
  loadPdfFromBlob,
  renderPageTextLayer,
  renderPageToObjectUrl,
  type PDFDocumentProxy,
  type PageImageRenderHandle,
} from "../lib/pdf";
import {
  clampZoom,
  getSessionPdfPassword,
  loadFlipSound,
  loadFlipSpeed,
  loadPageTint,
  loadShowCover,
  loadSpreadMode,
  loadTrimMargins,
  loadZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  saveFlipSound,
  saveFlipSpeed,
  savePageTint,
  saveShowCover,
  saveSpreadMode,
  saveTrimMargins,
  saveZoom,
  setSessionPdfPassword,
  ZOOM_STEP,
} from "../lib/preferences";
import { playPageFlipSound } from "../lib/sound";
import {
  PdfLoadError,
  type BookFormat,
  type BookHighlight,
  type BookNote,
  type FlipSpeed,
  type HighlightColor,
  type HighlightRect,
  type OutlineNode,
  type PageLinkAnnotation,
  type SpreadMode,
  type ThemeMode,
} from "../types";
import {
  IconBack,
  IconBookmark,
  IconContents,
  IconFullscreen,
  IconGrid,
  IconNext,
  IconPrev,
  IconSearch,
  IconSelectText,
  IconSliders,
  IconTheme,
  IconZoomIn,
  IconZoomOut,
} from "./Icons";
import { PageGridModal } from "./PageGridModal";
import { SearchPanel } from "./SearchPanel";
import { ShortcutsModal } from "./ShortcutsModal";
import { TocSidebar } from "./TocSidebar";

interface ReaderViewProps {
  bookId: string;
  theme: ThemeMode;
  onCycleTheme: () => void;
  onBackToLibrary: () => void;
}

interface CachedPageEntry {
  url: string;
  renderWidth: number;
  trimMargins: boolean;
}

interface PendingSelection {
  pageNumber: number;
  text: string;
  rects: HighlightRect[];
}

const THEME_LABELS: Record<ThemeMode, string> = {
  light: "Light",
  sepia: "Sepia",
  dark: "Dark",
};

const SPREAD_ORDER: readonly SpreadMode[] = ["auto", "spread", "single"];
const SPREAD_LABELS: Record<SpreadMode, string> = {
  auto: "Auto",
  spread: "Two-page",
  single: "Single",
};

const SPEED_ORDER: readonly FlipSpeed[] = ["classic", "crisp", "instant"];
const SPEED_LABELS: Record<FlipSpeed, string> = {
  classic: "Classic",
  crisp: "Crisp",
  instant: "Instant",
};
const SPEED_MS: Record<FlipSpeed, number> = {
  classic: 650,
  crisp: 320,
  instant: 60,
};

function createId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createPlaceholderNode(pageNumber: number): HTMLElement {
  const placeholder = document.createElement("div");
  placeholder.className = "book-page-placeholder";

  const num = document.createElement("span");
  num.className = "book-page-placeholder-number";
  num.textContent = `Page ${pageNumber}`;

  const status = document.createElement("span");
  status.className = "book-page-placeholder-status";
  status.textContent = "Rendering page...";

  placeholder.appendChild(num);
  placeholder.appendChild(status);
  return placeholder;
}

function setPageElementImage(
  pageEl: HTMLElement,
  pageNumber: number,
  objectUrl: string,
): void {
  const existingImg = pageEl.querySelector("img.book-page-img");
  if (existingImg instanceof HTMLImageElement) {
    existingImg.src = objectUrl;
    return;
  }
  const img = document.createElement("img");
  img.className = "book-page-img";
  img.alt = `Page ${pageNumber}`;
  img.src = objectUrl;
  img.draggable = false;

  const extras: Node[] = [img];
  const hl = pageEl.querySelector(".book-page-highlights");
  const links = pageEl.querySelector(".book-page-links");
  const textLayer = pageEl.querySelector(".book-page-text-layer");
  if (hl) extras.push(hl);
  if (links) extras.push(links);
  if (textLayer) extras.push(textLayer);
  pageEl.replaceChildren(...extras);
}

function setPageElementEpubHtml(pageEl: HTMLElement, html: string): void {
  const existing = pageEl.querySelector(".epub-page-content");
  if (existing) {
    if (existing.innerHTML !== html) {
      existing.innerHTML = html;
    }
    return;
  }
  const content = document.createElement("div");
  content.className = "epub-page-content";
  content.innerHTML = html;
  const hl = pageEl.querySelector(".book-page-highlights");
  if (hl) {
    pageEl.replaceChildren(content, hl);
  } else {
    pageEl.replaceChildren(content);
  }
}

function setPageElementPlaceholder(
  pageEl: HTMLElement,
  pageNumber: number,
): void {
  if (pageEl.querySelector(".book-page-placeholder")) return;
  pageEl.replaceChildren(createPlaceholderNode(pageNumber));
}

function setPageElementHighlights(
  pageEl: HTMLElement,
  highlights: BookHighlight[],
): void {
  const existing = pageEl.querySelector(".book-page-highlights");
  if (existing) existing.remove();
  if (highlights.length === 0) return;

  const layer = document.createElement("div");
  layer.className = "book-page-highlights";

  for (const h of highlights) {
    for (const r of h.rects) {
      const box = document.createElement("div");
      box.className = `book-highlight-rect book-highlight-rect--${h.color}`;
      box.style.cssText = `left:${r.leftPct}%;top:${r.topPct}%;width:${r.widthPct}%;height:${r.heightPct}%;`;
      layer.appendChild(box);
    }
  }
  pageEl.appendChild(layer);
}

function setPageElementLinks(
  pageEl: HTMLElement,
  links: PageLinkAnnotation[],
  onJumpPage: (targetPage: number) => void,
): void {
  const existing = pageEl.querySelector(".book-page-links");
  if (existing) existing.remove();
  if (links.length === 0) return;

  const layer = document.createElement("div");
  layer.className = "book-page-links";

  for (const link of links) {
    const posStyle = `left:${link.leftPct}%;top:${link.topPct}%;width:${link.widthPct}%;height:${link.heightPct}%;`;
    if (link.destPage !== null) {
      const target = link.destPage;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "book-page-link";
      btn.style.cssText = posStyle;
      btn.setAttribute("aria-label", `Go to page ${target}`);
      btn.title = `Go to page ${target}`;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        onJumpPage(target);
      });
      layer.appendChild(btn);
    } else if (link.url) {
      const anchor = document.createElement("a");
      anchor.className = "book-page-link";
      anchor.style.cssText = posStyle;
      anchor.href = link.url;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.setAttribute("aria-label", `Open external link: ${link.url}`);
      anchor.title = link.url;
      layer.appendChild(anchor);
    }
  }

  pageEl.appendChild(layer);
}

export function ReaderView({
  bookId,
  theme,
  onCycleTheme,
  onBackToLibrary,
}: ReaderViewProps) {
  const stageRef = useRef<HTMLElement>(null);
  const toolbarWrapRef = useRef<HTMLDivElement>(null);
  const mountHostRef = useRef<HTMLDivElement>(null);
  const pageFlipRef = useRef<PageFlip | null>(null);
  const pageElementsRef = useRef<HTMLElement[]>([]);
  const renderedCacheRef = useRef<Map<number, CachedPageEntry>>(new Map());
  const linksCacheRef = useRef<Map<number, PageLinkAnnotation[]>>(new Map());
  const textLayerRenderedRef = useRef<Map<number, number>>(new Map());
  const searchCacheRef = useRef<Map<number, string>>(new Map());
  const inFlightRef = useRef<Map<number, PageImageRenderHandle>>(new Map());
  const jumpInputRef = useRef<HTMLInputElement>(null);
  const viewMenuRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const swipeAccumRef = useRef(0);
  const swipeCooldownUntilRef = useRef(0);
  const pendingPaceMsRef = useRef(0);
  const pendingPacePagesRef = useRef(0);
  const lastSoundAtRef = useRef(0);

  const [bookFormat, setBookFormat] = useState<BookFormat>("pdf");
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [epubDoc, setEpubDoc] = useState<EpubDocument | null>(null);
  const [epubPagesHtml, setEpubPagesHtml] = useState<string[]>([]);
  const [epubPagesText, setEpubPagesText] = useState<string[]>([]);
  const [epubFontSize, setEpubFontSize] = useState(16);
  const [bookTitle, setBookTitle] = useState("");
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [aspectRatio, setAspectRatio] = useState(0.72);
  const [outline, setOutline] = useState<OutlineNode[]>([]);
  const [bookmarks, setBookmarks] = useState<number[]>([]);
  const [highlights, setHighlights] = useState<BookHighlight[]>([]);
  const [notes, setNotes] = useState<BookNote[]>([]);
  const [readingTimeMs, setReadingTimeMs] = useState(0);
  const [pagesReadCount, setPagesReadCount] = useState(0);

  const [tocOpen, setTocOpen] = useState(false);
  const [tocInitialTab, setTocInitialTab] = useState<
    "contents" | "bookmarks" | "notes" | undefined
  >(undefined);
  const [searchOpen, setSearchOpen] = useState(false);
  const [gridOpen, setGridOpen] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [passwordInput, setPasswordInput] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordAttempt, setPasswordAttempt] = useState<string | undefined>(() =>
    getSessionPdfPassword(bookId),
  );

  const [zoom, setZoom] = useState<number>(() => loadZoom());
  const [pageTint, setPageTint] = useState<boolean>(() => loadPageTint());
  const [spreadMode, setSpreadMode] = useState<SpreadMode>(() => loadSpreadMode());
  const [showCover, setShowCover] = useState<boolean>(() => loadShowCover());
  const [trimMargins, setTrimMargins] = useState<boolean>(() => loadTrimMargins());
  const [flipSpeed, setFlipSpeed] = useState<FlipSpeed>(() => loadFlipSpeed());
  const [flipSound, setFlipSound] = useState<boolean>(() => loadFlipSound());
  const [selectMode, setSelectMode] = useState(false);
  const [pendingSelection, setPendingSelection] =
    useState<PendingSelection | null>(null);
  const [copyFeedback, setCopyFeedback] = useState(false);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [toolbarVisible, setToolbarVisible] = useState(true);
  const [toolbarFocused, setToolbarFocused] = useState(false);
  const [toolbarClearance, setToolbarClearance] = useState(84);

  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;
  const highlightsRef = useRef(highlights);
  highlightsRef.current = highlights;
  const flipSoundRef = useRef(flipSound);
  flipSoundRef.current = flipSound;

  useEffect(() => {
    const el = toolbarWrapRef.current;
    if (!el) return;

    const updateClearance = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) {
        setToolbarClearance(h + 8);
      }
    };

    updateClearance();
    const observer = new ResizeObserver(updateClearance);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const layout = useBookLayout(
    stageRef,
    aspectRatio,
    zoom,
    spreadMode,
    toolbarClearance,
  );

  const revealToolbar = useCallback(() => {
    setToolbarVisible(true);
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
    }
    hideTimerRef.current = window.setTimeout(() => {
      setToolbarVisible(false);
    }, 2200);
  }, []);

  useEffect(() => {
    revealToolbar();
    return () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    };
  }, [revealToolbar]);

  useEffect(() => {
    saveZoom(zoom);
  }, [zoom]);

  useEffect(() => {
    savePageTint(pageTint);
  }, [pageTint]);

  useEffect(() => {
    saveSpreadMode(spreadMode);
  }, [spreadMode]);

  useEffect(() => {
    saveShowCover(showCover);
  }, [showCover]);

  useEffect(() => {
    saveTrimMargins(trimMargins);
  }, [trimMargins]);

  useEffect(() => {
    saveFlipSpeed(flipSpeed);
  }, [flipSpeed]);

  useEffect(() => {
    saveFlipSound(flipSound);
  }, [flipSound]);

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  useEffect(() => {
    if (!selectMode) {
      setPendingSelection(null);
    }
  }, [selectMode]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!viewMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!viewMenuRef.current?.contains(event.target as Node)) {
        setViewMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [viewMenuOpen]);

  // Track real elapsed reading time and flush periodically to IndexedDB.
  useEffect(() => {
    if (loading || errorMsg || needsPassword) return;

    const flushPace = async () => {
      const ms = pendingPaceMsRef.current;
      const pages = pendingPacePagesRef.current;
      if (ms === 0 && pages === 0) return;
      pendingPaceMsRef.current = 0;
      pendingPacePagesRef.current = 0;
      const totals = await recordReadingPace(bookId, ms, pages);
      setReadingTimeMs(totals.readingTimeMs);
      setPagesReadCount(totals.pagesReadCount);
    };

    const tickId = window.setInterval(() => {
      if (!document.hidden) {
        pendingPaceMsRef.current += 1000;
      }
    }, 1000);

    const flushId = window.setInterval(() => {
      void flushPace();
    }, 15000);

    return () => {
      window.clearInterval(tickId);
      window.clearInterval(flushId);
      void flushPace();
    };
  }, [bookId, errorMsg, loading, needsPassword]);

  const clearAllRenderedPages = useCallback(() => {
    for (const handle of inFlightRef.current.values()) {
      handle.cancel();
    }
    inFlightRef.current.clear();

    for (const entry of renderedCacheRef.current.values()) {
      URL.revokeObjectURL(entry.url);
    }
    renderedCacheRef.current.clear();
    textLayerRenderedRef.current.clear();
  }, []);

  // Load book metadata and open either PDF or EPUB.
  useEffect(() => {
    let cancelled = false;
    let loadedPdf: PDFDocumentProxy | null = null;

    setLoading(true);
    setErrorMsg(null);
    setNeedsPassword(false);
    setPasswordError(null);
    setPdfDoc(null);
    setEpubDoc(null);
    setEpubPagesHtml([]);
    setEpubPagesText([]);
    setOutline([]);
    setBookmarks([]);
    setHighlights([]);
    setNotes([]);
    linksCacheRef.current.clear();
    searchCacheRef.current.clear();
    clearAllRenderedPages();

    (async () => {
      try {
        const record = await getBook(bookId);
        if (cancelled) return;
        if (!record) {
          setErrorMsg("This book is no longer in your local library.");
          setLoading(false);
          return;
        }

        setBookFormat(record.format);
        setBookTitle(record.title);
        setBookmarks(record.bookmarks);
        setHighlights(record.highlights);
        setNotes(record.notes);
        setReadingTimeMs(record.readingTimeMs);
        setPagesReadCount(record.pagesReadCount);

        const startPage = Math.max(
          1,
          Math.min(record.pageCount || 1, record.currentPage || 1),
        );
        setCurrentPage(startPage);
        setPageInput(String(startPage));

        if (record.format === "epub") {
          const parsed = await loadEpubFromBlob(record.fileBlob);
          if (cancelled) return;
          setAspectRatio(0.72);
          setEpubDoc(parsed);
          setLoading(false);
          return;
        }

        const doc = await loadPdfFromBlob(record.fileBlob, passwordAttempt);
        if (cancelled) {
          await doc.destroy();
          return;
        }
        loadedPdf = doc;

        const [ratio, docOutline] = await Promise.all([
          getPageAspectRatio(doc, 1),
          extractOutline(doc),
        ]);
        if (cancelled) return;

        setAspectRatio(ratio);
        setPageCount(doc.numPages);
        setOutline(docOutline);
        setCurrentPage((prev) => Math.max(1, Math.min(doc.numPages, prev)));
        setPdfDoc(doc);
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof PdfLoadError) {
          if (
            err.kind === "password-required" ||
            err.kind === "password-incorrect"
          ) {
            setNeedsPassword(true);
            setPasswordError(
              err.kind === "password-incorrect" ? err.message : null,
            );
            setLoading(false);
            return;
          }
          setErrorMsg(err.message);
        } else {
          setErrorMsg("This book could not be opened. Try returning to your library.");
        }
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      clearAllRenderedPages();
      if (loadedPdf) {
        void loadedPdf.destroy();
      }
    };
  }, [bookId, clearAllRenderedPages, passwordAttempt]);

  // Reflow/paginate EPUB whenever page size settles.
  useEffect(() => {
    if (bookFormat !== "epub" || !epubDoc || !layout.ready) return;
    const paginated = paginateEpub(epubDoc, layout.pageWidth, layout.pageHeight);
    setEpubPagesHtml(paginated.pagesHtml);
    setEpubPagesText(paginated.pagesText);
    setEpubFontSize(paginated.fontSizePx);
    setOutline(paginated.outline);
    setPageCount(paginated.pagesHtml.length);
    setCurrentPage((prev) => Math.max(1, Math.min(paginated.pagesHtml.length, prev)));
  }, [bookFormat, epubDoc, layout.pageHeight, layout.pageWidth, layout.ready]);

  const goToPage = useCallback(
    (targetPage: number) => {
      if (!pageFlipRef.current || pageCount === 0) return;
      const clamped = Math.max(1, Math.min(pageCount, targetPage));
      pageFlipRef.current.turnToPage(clamped - 1);
    },
    [pageCount],
  );

  // Sync saved highlights onto active DOM pages whenever highlights change.
  const syncHighlightOverlays = useCallback((list: BookHighlight[]) => {
    for (let i = 0; i < pageElementsRef.current.length; i++) {
      const el = pageElementsRef.current[i];
      if (!el) continue;
      const pageNum = i + 1;
      const pageHighlights = list.filter((h) => h.pageNumber === pageNum);
      setPageElementHighlights(el, pageHighlights);
    }
  }, []);

  useEffect(() => {
    syncHighlightOverlays(highlights);
  }, [highlights, syncHighlightOverlays]);

  const syncLazyPdfPages = useCallback(
    (
      doc: PDFDocumentProxy,
      centerPage: number,
      targetWidth: number,
      trim: boolean,
    ) => {
      const total = doc.numPages;
      const keepMin = Math.max(1, centerPage - 4);
      const keepMax = Math.min(total, centerPage + 5);
      const renderMin = Math.max(1, centerPage - 3);
      const renderMax = Math.min(total, centerPage + 4);

      for (const [pageNum, handle] of inFlightRef.current.entries()) {
        if (pageNum < keepMin || pageNum > keepMax) {
          handle.cancel();
          inFlightRef.current.delete(pageNum);
        }
      }

      for (const [pageNum, entry] of renderedCacheRef.current.entries()) {
        if (pageNum < keepMin || pageNum > keepMax) {
          URL.revokeObjectURL(entry.url);
          renderedCacheRef.current.delete(pageNum);
          textLayerRenderedRef.current.delete(pageNum);
          const el = pageElementsRef.current[pageNum - 1];
          if (el) {
            setPageElementPlaceholder(el, pageNum);
          }
        }
      }

      const order: number[] = [];
      for (let offset = 0; offset <= 4; offset++) {
        if (centerPage + offset <= renderMax) order.push(centerPage + offset);
        if (offset > 0 && centerPage - offset >= renderMin) {
          order.push(centerPage - offset);
        }
      }

      for (const pageNum of order) {
        const el = pageElementsRef.current[pageNum - 1];

        if (el && Math.abs(pageNum - centerPage) <= 1) {
          const cachedLinks = linksCacheRef.current.get(pageNum);
          if (cachedLinks) {
            setPageElementLinks(el, cachedLinks, goToPage);
          } else {
            void getPageLinks(doc, pageNum).then((links) => {
              linksCacheRef.current.set(pageNum, links);
              const latestEl = pageElementsRef.current[pageNum - 1];
              if (latestEl) {
                setPageElementLinks(latestEl, links, goToPage);
              }
            });
          }

          // Render selectable TextLayer once per page width (skipped when margin-trimmed).
          if (!trim && textLayerRenderedRef.current.get(pageNum) !== targetWidth) {
            textLayerRenderedRef.current.set(pageNum, targetWidth);
            let textContainer = el.querySelector(".book-page-text-layer") as HTMLElement | null;
            if (!textContainer) {
              textContainer = document.createElement("div");
              textContainer.className = "book-page-text-layer";
              el.appendChild(textContainer);
            }
            void renderPageTextLayer(doc, pageNum, textContainer, targetWidth);
          }
        }

        const cached = renderedCacheRef.current.get(pageNum);
        if (
          cached &&
          cached.renderWidth === targetWidth &&
          cached.trimMargins === trim
        ) {
          if (el) setPageElementImage(el, pageNum, cached.url);
          continue;
        }
        if (inFlightRef.current.has(pageNum)) continue;

        const handle = renderPageToObjectUrl(doc, pageNum, targetWidth, 1, trim);
        inFlightRef.current.set(pageNum, handle);

        void handle.promise
          .then((url) => {
            if (inFlightRef.current.get(pageNum) === handle) {
              inFlightRef.current.delete(pageNum);
            }
            if (!url) return;

            const prev = renderedCacheRef.current.get(pageNum);
            if (prev) {
              URL.revokeObjectURL(prev.url);
            }
            renderedCacheRef.current.set(pageNum, {
              url,
              renderWidth: targetWidth,
              trimMargins: trim,
            });

            const targetEl = pageElementsRef.current[pageNum - 1];
            if (targetEl) {
              setPageElementImage(targetEl, pageNum, url);
              const pageHighlights = highlightsRef.current.filter(
                (h) => h.pageNumber === pageNum,
              );
              setPageElementHighlights(targetEl, pageHighlights);
            }
          })
          .catch(() => {
            if (inFlightRef.current.get(pageNum) === handle) {
              inFlightRef.current.delete(pageNum);
            }
          });
      }
    },
    [goToPage],
  );

  const syncLazyEpubPages = useCallback(
    (htmlPages: string[], centerPage: number) => {
      const total = htmlPages.length;
      const keepMin = Math.max(1, centerPage - 4);
      const keepMax = Math.min(total, centerPage + 5);

      for (let p = 1; p <= total; p++) {
        const el = pageElementsRef.current[p - 1];
        if (!el) continue;
        if (p >= keepMin && p <= keepMax) {
          setPageElementEpubHtml(el, htmlPages[p - 1]);
          const pageHighlights = highlightsRef.current.filter(
            (h) => h.pageNumber === p,
          );
          setPageElementHighlights(el, pageHighlights);
        } else {
          setPageElementPlaceholder(el, p);
        }
      }
    },
    [],
  );

  // Initialize or rebuild StPageFlip when document or layout geometry changes.
  useEffect(() => {
    const mountHost = mountHostRef.current;
    const isPdfReady = bookFormat === "pdf" && Boolean(pdfDoc);
    const isEpubReady = bookFormat === "epub" && epubPagesHtml.length > 0;
    if ((!isPdfReady && !isEpubReady) || !layout.ready || !mountHost || pageCount === 0) {
      return;
    }

    for (const handle of inFlightRef.current.values()) {
      handle.cancel();
    }
    inFlightRef.current.clear();

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const effectiveFlipMs = prefersReducedMotion ? 60 : SPEED_MS[flipSpeed];

    const flipRoot = document.createElement("div");
    mountHost.replaceChildren(flipRoot);

    const elements: HTMLElement[] = [];
    for (let p = 1; p <= pageCount; p++) {
      const pageEl = document.createElement("div");
      pageEl.className = "book-page";
      pageEl.dataset.pageNum = String(p);
      const isHard =
        showCover && (p === 1 || (p === pageCount && pageCount % 2 === 0));
      pageEl.dataset.density = isHard ? "hard" : "soft";

      if (bookFormat === "pdf") {
        const cached = renderedCacheRef.current.get(p);
        if (cached) {
          setPageElementImage(pageEl, p, cached.url);
        } else {
          setPageElementPlaceholder(pageEl, p);
        }
      } else {
        setPageElementPlaceholder(pageEl, p);
      }
      elements.push(pageEl);
    }
    pageElementsRef.current = elements;

    const startZeroIndexed = Math.max(
      0,
      Math.min(pageCount - 1, currentPageRef.current - 1),
    );

    const pageFlip = new PageFlip(flipRoot, {
      width: layout.pageWidth,
      height: layout.pageHeight,
      size: "fixed",
      minWidth: layout.pageWidth,
      maxWidth: layout.pageWidth,
      minHeight: layout.pageHeight,
      maxHeight: layout.pageHeight,
      startPage: startZeroIndexed,
      showCover,
      usePortrait: layout.isPortrait,
      drawShadow: true,
      maxShadowOpacity: 0.42,
      flippingTime: effectiveFlipMs,
      showPageCorners: true,
      useMouseEvents: true,
      mobileScrollSupport: true,
      swipeDistance: 30,
      autoSize: false,
    });

    pageFlip.on("flip", (event) => {
      const nextOneBased = Number(event.data) + 1;
      const prev = currentPageRef.current;
      if (nextOneBased !== prev) {
        pendingPacePagesRef.current += 1;
        const now = Date.now();
        if (flipSoundRef.current && now - lastSoundAtRef.current > 180) {
          lastSoundAtRef.current = now;
          playPageFlipSound();
        }
      }
      setCurrentPage(nextOneBased);
      setPendingSelection(null);

      if (bookFormat === "pdf" && pdfDoc) {
        syncLazyPdfPages(pdfDoc, nextOneBased, layout.pageWidth, trimMargins);
      } else if (bookFormat === "epub") {
        syncLazyEpubPages(epubPagesHtml, nextOneBased);
      }
      void updateBookProgress(bookId, nextOneBased, pageCount);
    });

    pageFlip.loadFromHTML(elements);
    pageFlipRef.current = pageFlip;

    if (bookFormat === "pdf" && pdfDoc) {
      syncLazyPdfPages(pdfDoc, currentPageRef.current, layout.pageWidth, trimMargins);
    } else if (bookFormat === "epub") {
      syncLazyEpubPages(epubPagesHtml, currentPageRef.current);
    }

    return () => {
      pageFlip.off("flip");
      pageFlip.destroy();
      pageFlipRef.current = null;
      pageElementsRef.current = [];
      mountHost.replaceChildren();
    };
  }, [
    bookFormat,
    bookId,
    epubPagesHtml,
    flipSpeed,
    layout.isPortrait,
    layout.pageHeight,
    layout.pageWidth,
    layout.ready,
    pageCount,
    pdfDoc,
    showCover,
    syncLazyEpubPages,
    syncLazyPdfPages,
    trimMargins,
  ]);

  const flipNext = useCallback(() => {
    pageFlipRef.current?.flipNext();
  }, []);

  const flipPrev = useCallback(() => {
    pageFlipRef.current?.flipPrev();
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Fullscreen can be declined by browser permissions.
    }
  }, []);

  const handleToggleBookmark = useCallback(
    async (targetPage = currentPageRef.current) => {
      const updated = await toggleBookBookmark(bookId, targetPage);
      setBookmarks(updated);
    },
    [bookId],
  );

  const handleAddNote = useCallback(
    async (pageNumber: number, body: string) => {
      const updated = await addBookNote(bookId, {
        id: createId("note"),
        pageNumber,
        body,
        createdAt: Date.now(),
      });
      setNotes(updated);
    },
    [bookId],
  );

  const handleDeleteNote = useCallback(
    async (noteId: string) => {
      const updated = await deleteBookNote(bookId, noteId);
      setNotes(updated);
    },
    [bookId],
  );

  const handleDeleteHighlight = useCallback(
    async (highlightId: string) => {
      const updated = await deleteBookHighlight(bookId, highlightId);
      setHighlights(updated);
    },
    [bookId],
  );

  const cycleSpreadMode = useCallback(() => {
    setSpreadMode((prev) => {
      const idx = SPREAD_ORDER.indexOf(prev);
      return SPREAD_ORDER[(idx + 1) % SPREAD_ORDER.length];
    });
  }, []);

  const cycleFlipSpeed = useCallback(() => {
    setFlipSpeed((prev) => {
      const idx = SPEED_ORDER.indexOf(prev);
      return SPEED_ORDER[(idx + 1) % SPEED_ORDER.length];
    });
  }, []);

  // Capture text selection inside active book pages when Select & Highlight mode is on.
  const handleStageMouseUp = () => {
    if (!selectMode) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setPendingSelection(null);
      return;
    }

    const text = sel.toString().replace(/\s+/g, " ").trim();
    if (!text) {
      setPendingSelection(null);
      return;
    }

    const range = sel.getRangeAt(0);
    const commonNode = range.commonAncestorContainer;
    const commonEl =
      commonNode instanceof HTMLElement ? commonNode : commonNode.parentElement;
    const pageEl = commonEl?.closest(".book-page") as HTMLElement | null;
    if (!pageEl) {
      setPendingSelection(null);
      return;
    }

    const pageNum = Number.parseInt(pageEl.dataset.pageNum || "", 10);
    if (!Number.isFinite(pageNum)) return;

    const pageRect = pageEl.getBoundingClientRect();
    if (pageRect.width <= 0 || pageRect.height <= 0) return;

    const rects: HighlightRect[] = [];
    for (const r of Array.from(range.getClientRects())) {
      if (r.width < 1 || r.height < 1) continue;
      rects.push({
        leftPct: Math.max(0, ((r.left - pageRect.left) / pageRect.width) * 100),
        topPct: Math.max(0, ((r.top - pageRect.top) / pageRect.height) * 100),
        widthPct: Math.min(100, (r.width / pageRect.width) * 100),
        heightPct: Math.min(100, (r.height / pageRect.height) * 100),
      });
    }

    setCopyFeedback(false);
    setPendingSelection({ pageNumber: pageNum, text, rects });
  };

  const handleSaveHighlight = async (color: HighlightColor) => {
    if (!pendingSelection) return;
    const updated = await addBookHighlight(bookId, {
      id: createId("hl"),
      pageNumber: pendingSelection.pageNumber,
      text: pendingSelection.text,
      color,
      rects: pendingSelection.rects,
      createdAt: Date.now(),
    });
    setHighlights(updated);
    window.getSelection()?.removeAllRanges();
    setPendingSelection(null);
  };

  const handleCopySelection = async () => {
    if (!pendingSelection) return;
    try {
      await navigator.clipboard.writeText(pendingSelection.text);
      setCopyFeedback(true);
    } catch {
      // Clipboard write can fail if unfocused.
    }
  };

  // Keyboard shortcuts.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const active = document.activeElement;
      const isEditingField =
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement;

      if (event.key === "Escape") {
        if (shortcutsOpen) {
          event.preventDefault();
          setShortcutsOpen(false);
          return;
        }
        if (gridOpen) {
          event.preventDefault();
          setGridOpen(false);
          return;
        }
        if (searchOpen) {
          event.preventDefault();
          setSearchOpen(false);
          return;
        }
        if (tocOpen) {
          event.preventDefault();
          setTocOpen(false);
          return;
        }
        if (viewMenuOpen) {
          event.preventDefault();
          setViewMenuOpen(false);
          return;
        }
        if (pendingSelection) {
          window.getSelection()?.removeAllRanges();
          setPendingSelection(null);
          return;
        }
        if (active === jumpInputRef.current) {
          jumpInputRef.current?.blur();
          return;
        }
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setTocOpen(false);
        setGridOpen(false);
        setViewMenuOpen(false);
        setSearchOpen(true);
        return;
      }

      if (isEditingField) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === "ArrowRight") {
        event.preventDefault();
        flipNext();
        return;
      }

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        flipPrev();
        return;
      }

      if (event.key === " ") {
        const isInteractiveFocused =
          active instanceof HTMLButtonElement ||
          active instanceof HTMLAnchorElement;
        if (isInteractiveFocused) return;
        event.preventDefault();
        if (event.shiftKey) {
          flipPrev();
        } else {
          flipNext();
        }
        return;
      }

      if (event.key === "/") {
        event.preventDefault();
        setTocOpen(false);
        setGridOpen(false);
        setViewMenuOpen(false);
        setSearchOpen(true);
        return;
      }

      if (event.key === "?") {
        event.preventDefault();
        setViewMenuOpen(false);
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if (event.key === "0") {
        event.preventDefault();
        setZoom(1);
        return;
      }

      const lower = event.key.toLowerCase();
      if (lower === "f") {
        event.preventDefault();
        void toggleFullscreen();
      } else if (lower === "t") {
        event.preventDefault();
        onCycleTheme();
      } else if (lower === "g") {
        event.preventDefault();
        revealToolbar();
        jumpInputRef.current?.focus();
        jumpInputRef.current?.select();
      } else if (lower === "c") {
        event.preventDefault();
        setSearchOpen(false);
        setGridOpen(false);
        setTocInitialTab(undefined);
        setTocOpen((prev) => !prev);
      } else if (lower === "b") {
        event.preventDefault();
        void handleToggleBookmark();
      } else if (lower === "h") {
        event.preventDefault();
        setSelectMode((prev) => !prev);
      } else if (lower === "p") {
        event.preventDefault();
        setTocOpen(false);
        setSearchOpen(false);
        setViewMenuOpen(false);
        setGridOpen((prev) => !prev);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    flipNext,
    flipPrev,
    gridOpen,
    handleToggleBookmark,
    onCycleTheme,
    pendingSelection,
    revealToolbar,
    searchOpen,
    shortcutsOpen,
    tocOpen,
    toggleFullscreen,
    viewMenuOpen,
  ]);

  const handleJumpSubmit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = Number.parseInt(pageInput, 10);
    if (Number.isFinite(parsed)) {
      goToPage(parsed);
    } else {
      setPageInput(String(currentPage));
    }
    jumpInputRef.current?.blur();
  };

  const handlePasswordSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!passwordInput) return;
    setSessionPdfPassword(bookId, passwordInput);
    setPasswordAttempt(passwordInput);
    setPasswordInput("");
  };

  const handleStageWheel = (event: React.WheelEvent<HTMLElement>) => {
    if (zoom > 1.02 || tocOpen || searchOpen || gridOpen) return;
    const absX = Math.abs(event.deltaX);
    const absY = Math.abs(event.deltaY);
    if (absX <= absY * 1.25 || absX < 10) return;

    const now = Date.now();
    if (now < swipeCooldownUntilRef.current) return;

    swipeAccumRef.current += event.deltaX;
    if (Math.abs(swipeAccumRef.current) >= 55) {
      if (swipeAccumRef.current > 0) {
        flipNext();
      } else {
        flipPrev();
      }
      swipeAccumRef.current = 0;
      swipeCooldownUntilRef.current = now + 480;
    }
  };

  const isOddEndSingle = showCover
    ? currentPage === pageCount && pageCount % 2 === 0
    : currentPage === pageCount && pageCount % 2 === 1;

  const showTwoPageSpread =
    !layout.isPortrait && !(showCover && currentPage === 1) && !isOddEndSingle;

  const hasNextSpread = layout.isPortrait
    ? currentPage < pageCount
    : showCover && currentPage === 1
      ? pageCount > 1
      : currentPage + 1 < pageCount;

  const progressPercent =
    pageCount > 1
      ? Math.round(((currentPage - 1) / (pageCount - 1)) * 100)
      : 100;

  const canFullscreen =
    typeof document !== "undefined" && Boolean(document.fullscreenEnabled);

  const isCurrentBookmarked = bookmarks.includes(currentPage);
  const isToolbarShown =
    toolbarVisible ||
    toolbarFocused ||
    tocOpen ||
    searchOpen ||
    gridOpen ||
    viewMenuOpen ||
    shortcutsOpen ||
    selectMode;
  const frameWidth = layout.isPortrait ? layout.pageWidth : layout.pageWidth * 2;

  return (
    <div
      className="reader-shell"
      onMouseMove={revealToolbar}
      onTouchStart={revealToolbar}
    >
      <h1 className="sr-only">{bookTitle || "Reading view"}</h1>

      <div
        ref={toolbarWrapRef}
        className={`reader-toolbar-wrap${
          isToolbarShown ? " reader-toolbar-wrap--visible" : ""
        }`}
        onFocusCapture={() => setToolbarFocused(true)}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setToolbarFocused(false);
          }
        }}
      >
        <nav className="reader-toolbar" aria-label="Reader controls">
          <div className="toolbar-group">
            <button
              type="button"
              className="toolbar-btn"
              onClick={onBackToLibrary}
              aria-label="Back to library"
            >
              <IconBack />
              <span className="toolbar-label-desktop">Library</span>
            </button>

            <button
              type="button"
              className={`toolbar-btn${tocOpen ? " toolbar-btn--active" : ""}`}
              onClick={() => {
                setSearchOpen(false);
                setGridOpen(false);
                setViewMenuOpen(false);
                setTocInitialTab(outline.length > 0 ? "contents" : "bookmarks");
                setTocOpen((prev) => !prev);
              }}
              aria-label="Contents, bookmarks, and notes (C)"
              aria-expanded={tocOpen}
              title="Contents, bookmarks, and notes (C)"
            >
              <IconContents />
              <span className="toolbar-label-desktop">Contents</span>
            </button>

            <button
              type="button"
              className={`toolbar-btn${
                isCurrentBookmarked ? " toolbar-btn--bookmarked" : ""
              }`}
              onClick={() => void handleToggleBookmark()}
              aria-label={
                isCurrentBookmarked
                  ? `Remove bookmark on page ${currentPage}`
                  : `Bookmark page ${currentPage}`
              }
              aria-pressed={isCurrentBookmarked}
              title="Toggle bookmark (B)"
            >
              <IconBookmark filled={isCurrentBookmarked} />
            </button>

            <button
              type="button"
              className={`toolbar-btn${selectMode ? " toolbar-btn--active" : ""}`}
              onClick={() => setSelectMode((prev) => !prev)}
              aria-label="Select and highlight text (H)"
              aria-pressed={selectMode}
              title="Select and highlight text (H)"
            >
              <IconSelectText />
            </button>

            <button
              type="button"
              className={`toolbar-btn${searchOpen ? " toolbar-btn--active" : ""}`}
              onClick={() => {
                setTocOpen(false);
                setGridOpen(false);
                setViewMenuOpen(false);
                setSearchOpen((prev) => !prev);
              }}
              aria-label="Search in book (/)"
              aria-expanded={searchOpen}
              title="Search in book (/ or Ctrl+F)"
            >
              <IconSearch />
            </button>
          </div>

          <span className="toolbar-divider" aria-hidden="true" />

          <div className="toolbar-group">
            <button
              type="button"
              className="toolbar-btn"
              onClick={flipPrev}
              disabled={currentPage <= 1 || loading || Boolean(errorMsg) || needsPassword}
              aria-label="Previous page"
              title="Previous page (Left arrow)"
            >
              <IconPrev />
            </button>

            <form className="toolbar-page-form" onSubmit={handleJumpSubmit}>
              <label htmlFor="jump-page-input" className="sr-only">
                Jump to page
              </label>
              <input
                ref={jumpInputRef}
                id="jump-page-input"
                type="text"
                inputMode="numeric"
                className="toolbar-page-input"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                onBlur={() => setPageInput(String(currentPage))}
                aria-label="Current page number"
                title="Jump to page (G)"
                disabled={pageCount === 0}
              />
              <span className="toolbar-page-total">/ {pageCount || 0}</span>
            </form>

            <button
              type="button"
              className="toolbar-btn"
              onClick={flipNext}
              disabled={!hasNextSpread || loading || Boolean(errorMsg) || needsPassword}
              aria-label="Next page"
              title="Next page (Right arrow)"
            >
              <IconNext />
            </button>
          </div>

          <span className="toolbar-divider" aria-hidden="true" />

          <div className="toolbar-group">
            <button
              type="button"
              className="toolbar-btn"
              onClick={() => setZoom((z) => clampZoom(z - ZOOM_STEP))}
              disabled={zoom <= MIN_ZOOM}
              aria-label="Zoom out"
              title="Zoom out"
            >
              <IconZoomOut />
            </button>
            <button
              type="button"
              className="toolbar-zoom-btn"
              onClick={() => setZoom(1)}
              disabled={Math.abs(zoom - 1) < 0.01}
              aria-label="Reset zoom to 100%"
              title="Reset zoom to 100% (0)"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              className="toolbar-btn"
              onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))}
              disabled={zoom >= MAX_ZOOM}
              aria-label="Zoom in"
              title="Zoom in"
            >
              <IconZoomIn />
            </button>
          </div>

          <span className="toolbar-divider" aria-hidden="true" />

          <div className="toolbar-group">
            <button
              type="button"
              className={`toolbar-btn${gridOpen ? " toolbar-btn--active" : ""}`}
              onClick={() => {
                setTocOpen(false);
                setSearchOpen(false);
                setViewMenuOpen(false);
                setGridOpen((prev) => !prev);
              }}
              aria-label="Page thumbnails (P)"
              aria-expanded={gridOpen}
              title="Page thumbnails (P)"
            >
              <IconGrid />
            </button>

            <button
              type="button"
              className="toolbar-btn"
              onClick={onCycleTheme}
              aria-label={`Switch theme, current ${THEME_LABELS[theme]}`}
              title="Switch theme (T)"
            >
              <IconTheme />
              <span className="toolbar-label-desktop">{THEME_LABELS[theme]}</span>
            </button>

            <div className="view-menu-wrap" ref={viewMenuRef}>
              <button
                type="button"
                className={`toolbar-btn${viewMenuOpen ? " toolbar-btn--active" : ""}`}
                onClick={() => setViewMenuOpen((prev) => !prev)}
                aria-label="Reading view options"
                aria-expanded={viewMenuOpen}
                aria-haspopup="menu"
                title="View options"
              >
                <IconSliders />
              </button>

              {viewMenuOpen && (
                <div className="view-popover" role="menu" aria-label="View options">
                  <button
                    type="button"
                    role="menuitem"
                    className="view-menu-item"
                    onClick={cycleSpreadMode}
                  >
                    <span>Page layout</span>
                    <span className="view-menu-value">{SPREAD_LABELS[spreadMode]}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    className="view-menu-item"
                    onClick={() => setShowCover((prev) => !prev)}
                  >
                    <span>Standalone cover</span>
                    <span className="view-menu-value">{showCover ? "On" : "Off"}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    className="view-menu-item"
                    onClick={() => setPageTint((prev) => !prev)}
                  >
                    <span>Tint pages to theme</span>
                    <span className="view-menu-value">{pageTint ? "On" : "Off"}</span>
                  </button>

                  {bookFormat === "pdf" && (
                    <button
                      type="button"
                      role="menuitem"
                      className="view-menu-item"
                      onClick={() => setTrimMargins((prev) => !prev)}
                    >
                      <span>Trim page margins</span>
                      <span className="view-menu-value">
                        {trimMargins ? "On" : "Off"}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    className="view-menu-item"
                    onClick={cycleFlipSpeed}
                  >
                    <span>Flip speed</span>
                    <span className="view-menu-value">{SPEED_LABELS[flipSpeed]}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    className="view-menu-item"
                    onClick={() => setFlipSound((prev) => !prev)}
                  >
                    <span>Page turn sound</span>
                    <span className="view-menu-value">{flipSound ? "On" : "Off"}</span>
                  </button>

                  <div className="view-menu-divider" role="separator" />

                  <button
                    type="button"
                    role="menuitem"
                    className="view-menu-item"
                    onClick={() => {
                      setViewMenuOpen(false);
                      setShortcutsOpen(true);
                    }}
                  >
                    <span>Keyboard shortcuts</span>
                    <span className="view-menu-value">?</span>
                  </button>
                </div>
              )}
            </div>

            {canFullscreen && (
              <button
                type="button"
                className="toolbar-btn"
                onClick={() => void toggleFullscreen()}
                aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                title="Toggle fullscreen (F)"
              >
                <IconFullscreen active={isFullscreen} />
              </button>
            )}
          </div>
        </nav>
      </div>

      <main
        ref={stageRef}
        className={`reader-stage${zoom > 1.02 ? " reader-stage--zoomed" : ""}`}
        style={{ paddingTop: `${toolbarClearance}px` }}
        onWheel={handleStageWheel}
        onDoubleClick={() => {
          if (!selectMode && Math.abs(zoom - 1) >= 0.01) {
            setZoom(1);
          }
        }}
      >
        {loading && (
          <div className="reader-center-message" role="status" aria-live="polite">
            <h2>Opening {bookTitle || "book"}...</h2>
            <p>Preparing pages locally in your browser.</p>
          </div>
        )}

        {!loading && needsPassword && (
          <div className="reader-center-message" role="dialog" aria-label="PDF password required">
            <h2>Password required</h2>
            <p>Enter the password for {bookTitle || "this PDF"} to continue reading.</p>
            <form className="reader-password-form" onSubmit={handlePasswordSubmit}>
              <label htmlFor="reader-pdf-password" className="sr-only">
                PDF password
              </label>
              <input
                id="reader-pdf-password"
                type="password"
                className="reader-password-input"
                placeholder="Enter password..."
                value={passwordInput}
                autoFocus
                onChange={(e) => setPasswordInput(e.target.value)}
              />
              {passwordError && (
                <p className="reader-password-error" role="alert">
                  {passwordError}
                </p>
              )}
              <div className="reader-password-actions">
                <button type="submit" className="btn btn-primary">
                  Unlock PDF
                </button>
                <button type="button" className="btn" onClick={onBackToLibrary}>
                  Back to library
                </button>
              </div>
            </form>
          </div>
        )}

        {!loading && !needsPassword && errorMsg && (
          <div className="reader-center-message" role="alert">
            <h2>Could not open book</h2>
            <p>{errorMsg}</p>
            <div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={onBackToLibrary}
              >
                Back to library
              </button>
            </div>
          </div>
        )}

        {!loading && !needsPassword && !errorMsg && (
          <div
            className={`book-frame${pageTint ? " book-frame--tinted" : ""}${
              selectMode ? " book-frame--selecting" : ""
            }`}
            style={{
              width: `${frameWidth}px`,
              height: `${layout.pageHeight}px`,
              ["--epub-font-size" as string]: `${epubFontSize}px`,
            }}
            onMouseDownCapture={(e) => {
              if (!selectMode) return;
              const target = e.target as HTMLElement | null;
              if (
                target?.closest(".book-page-text-layer") ||
                target?.closest(".epub-page-content")
              ) {
                e.stopPropagation();
              }
            }}
            onTouchStartCapture={(e) => {
              if (!selectMode) return;
              const target = e.target as HTMLElement | null;
              if (
                target?.closest(".book-page-text-layer") ||
                target?.closest(".epub-page-content")
              ) {
                e.stopPropagation();
              }
            }}
            onMouseUp={handleStageMouseUp}
          >
            <div ref={mountHostRef} className="book-mount" />
            {showTwoPageSpread && (
              <div className="book-spine-overlay" aria-hidden="true" />
            )}
          </div>
        )}
      </main>

      {pendingSelection && (
        <div className="selection-bar" role="toolbar" aria-label="Text selection actions">
          <span className="selection-bar-label">Highlight</span>
          <button
            type="button"
            className="highlight-chip"
            onClick={() => void handleSaveHighlight("amber")}
          >
            <span className="highlight-swatch highlight-swatch--amber" aria-hidden="true" />
            <span>Amber</span>
          </button>
          <button
            type="button"
            className="highlight-chip"
            onClick={() => void handleSaveHighlight("sage")}
          >
            <span className="highlight-swatch highlight-swatch--sage" aria-hidden="true" />
            <span>Sage</span>
          </button>
          <button
            type="button"
            className="highlight-chip"
            onClick={() => void handleSaveHighlight("terracotta")}
          >
            <span className="highlight-swatch highlight-swatch--terracotta" aria-hidden="true" />
            <span>Terracotta</span>
          </button>
          <button
            type="button"
            className="highlight-chip"
            onClick={() => void handleCopySelection()}
          >
            {copyFeedback ? "Copied" : "Copy"}
          </button>
        </div>
      )}

      <div
        className="reader-progress-track"
        role="progressbar"
        aria-label="Reading progress"
        aria-valuemin={1}
        aria-valuemax={Math.max(1, pageCount)}
        aria-valuenow={currentPage}
      >
        <div
          className="reader-progress-fill"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      <TocSidebar
        open={tocOpen}
        initialTab={tocInitialTab}
        bookTitle={bookTitle}
        pageCount={pageCount}
        outline={outline}
        bookmarks={bookmarks}
        highlights={highlights}
        notes={notes}
        readingTimeMs={readingTimeMs}
        pagesReadCount={pagesReadCount}
        currentPage={currentPage}
        onSelectPage={goToPage}
        onRemoveBookmark={(pageNum) => void handleToggleBookmark(pageNum)}
        onAddNote={(p, body) => void handleAddNote(p, body)}
        onDeleteNote={(id) => void handleDeleteNote(id)}
        onDeleteHighlight={(id) => void handleDeleteHighlight(id)}
        onClose={() => setTocOpen(false)}
      />

      <SearchPanel
        open={searchOpen}
        pdfDoc={pdfDoc}
        epubPagesText={epubPagesText}
        textCache={searchCacheRef.current}
        onSelectPage={goToPage}
        onClose={() => setSearchOpen(false)}
      />

      <PageGridModal
        open={gridOpen}
        pageCount={pageCount}
        currentPage={currentPage}
        pdfDoc={pdfDoc}
        epubPagesText={epubPagesText}
        onSelectPage={goToPage}
        onClose={() => setGridOpen(false)}
      />

      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />
    </div>
  );
}
