import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { PageFlip } from "page-flip";
import { useBookLayout } from "../hooks/useBookLayout";
import { getBook, toggleBookBookmark, updateBookProgress } from "../lib/db";
import {
  extractOutline,
  getPageAspectRatio,
  getPageLinks,
  loadPdfFromBlob,
  renderPageToObjectUrl,
  type PDFDocumentProxy,
  type PageImageRenderHandle,
} from "../lib/pdf";
import {
  clampZoom,
  loadPageTint,
  loadShowCover,
  loadSpreadMode,
  loadZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  savePageTint,
  saveShowCover,
  saveSpreadMode,
  saveZoom,
  ZOOM_STEP,
} from "../lib/preferences";
import {
  PdfLoadError,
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
  IconNext,
  IconPrev,
  IconSearch,
  IconSliders,
  IconTheme,
  IconZoomIn,
  IconZoomOut,
} from "./Icons";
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

  const linksLayer = pageEl.querySelector(".book-page-links");
  if (linksLayer) {
    pageEl.replaceChildren(img, linksLayer);
  } else {
    pageEl.replaceChildren(img);
  }
}

function setPageElementPlaceholder(
  pageEl: HTMLElement,
  pageNumber: number,
): void {
  if (pageEl.querySelector(".book-page-placeholder")) return;
  pageEl.replaceChildren(createPlaceholderNode(pageNumber));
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
  const searchCacheRef = useRef<Map<number, string>>(new Map());
  const inFlightRef = useRef<Map<number, PageImageRenderHandle>>(new Map());
  const jumpInputRef = useRef<HTMLInputElement>(null);
  const viewMenuRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const swipeAccumRef = useRef(0);
  const swipeCooldownUntilRef = useRef(0);

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [bookTitle, setBookTitle] = useState("");
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [aspectRatio, setAspectRatio] = useState(0.72);
  const [outline, setOutline] = useState<OutlineNode[]>([]);
  const [bookmarks, setBookmarks] = useState<number[]>([]);
  const [tocOpen, setTocOpen] = useState(false);
  const [tocInitialTab, setTocInitialTab] = useState<"contents" | "bookmarks" | undefined>(
    undefined,
  );
  const [searchOpen, setSearchOpen] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(() => loadZoom());
  const [pageTint, setPageTint] = useState<boolean>(() => loadPageTint());
  const [spreadMode, setSpreadMode] = useState<SpreadMode>(() => loadSpreadMode());
  const [showCover, setShowCover] = useState<boolean>(() => loadShowCover());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [toolbarVisible, setToolbarVisible] = useState(true);
  const [toolbarFocused, setToolbarFocused] = useState(false);
  const [toolbarClearance, setToolbarClearance] = useState(84);

  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;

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
    setPageInput(String(currentPage));
  }, [currentPage]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, []);

  // Close view popover on outside click.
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

  const clearAllRenderedPages = useCallback(() => {
    for (const handle of inFlightRef.current.values()) {
      handle.cancel();
    }
    inFlightRef.current.clear();

    for (const entry of renderedCacheRef.current.values()) {
      URL.revokeObjectURL(entry.url);
    }
    renderedCacheRef.current.clear();
  }, []);

  // Load book metadata, blob, PDF document, aspect ratio, and outline.
  useEffect(() => {
    let cancelled = false;
    let loadedDoc: PDFDocumentProxy | null = null;

    setLoading(true);
    setErrorMsg(null);
    setPdfDoc(null);
    setOutline([]);
    setBookmarks([]);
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

        setBookTitle(record.title);
        setBookmarks(record.bookmarks);
        const startPage = Math.max(1, Math.min(record.pageCount || 1, record.currentPage || 1));
        setCurrentPage(startPage);
        setPageInput(String(startPage));

        const doc = await loadPdfFromBlob(record.fileBlob);
        if (cancelled) {
          await doc.destroy();
          return;
        }
        loadedDoc = doc;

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
        const message =
          err instanceof PdfLoadError
            ? err.message
            : "This PDF could not be opened. Try returning to your library.";
        setErrorMsg(message);
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      clearAllRenderedPages();
      if (loadedDoc) {
        void loadedDoc.destroy();
      }
    };
  }, [bookId, clearAllRenderedPages]);

  const goToPage = useCallback(
    (targetPage: number) => {
      if (!pageFlipRef.current || pageCount === 0) return;
      const clamped = Math.max(1, Math.min(pageCount, targetPage));
      pageFlipRef.current.turnToPage(clamped - 1);
    },
    [pageCount],
  );

  const syncLazyPages = useCallback(
    (doc: PDFDocumentProxy, centerPage: number, targetWidth: number) => {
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

        // Attach cached or freshly extracted PDF link annotations on active spread pages.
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
        }

        const cached = renderedCacheRef.current.get(pageNum);
        if (cached && cached.renderWidth === targetWidth) {
          if (el) setPageElementImage(el, pageNum, cached.url);
          continue;
        }
        if (inFlightRef.current.has(pageNum)) continue;

        const handle = renderPageToObjectUrl(doc, pageNum, targetWidth, 1);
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
            renderedCacheRef.current.set(pageNum, { url, renderWidth: targetWidth });

            const targetEl = pageElementsRef.current[pageNum - 1];
            if (targetEl) {
              setPageElementImage(targetEl, pageNum, url);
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

  // Initialize or rebuild StPageFlip when document or layout geometry changes.
  useEffect(() => {
    const mountHost = mountHostRef.current;
    if (!pdfDoc || !layout.ready || !mountHost || pageCount === 0) return;

    for (const handle of inFlightRef.current.values()) {
      handle.cancel();
    }
    inFlightRef.current.clear();

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    const flipRoot = document.createElement("div");
    mountHost.replaceChildren(flipRoot);

    const elements: HTMLElement[] = [];
    for (let p = 1; p <= pageCount; p++) {
      const pageEl = document.createElement("div");
      pageEl.className = "book-page";
      const isHard =
        showCover && (p === 1 || (p === pageCount && pageCount % 2 === 0));
      pageEl.dataset.density = isHard ? "hard" : "soft";

      const cached = renderedCacheRef.current.get(p);
      if (cached) {
        setPageElementImage(pageEl, p, cached.url);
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
      flippingTime: prefersReducedMotion ? 60 : 650,
      showPageCorners: true,
      useMouseEvents: true,
      mobileScrollSupport: true,
      swipeDistance: 30,
      autoSize: false,
    });

    pageFlip.on("flip", (event) => {
      const nextOneBased = Number(event.data) + 1;
      setCurrentPage(nextOneBased);
      syncLazyPages(pdfDoc, nextOneBased, layout.pageWidth);
      void updateBookProgress(bookId, nextOneBased);
    });

    pageFlip.loadFromHTML(elements);
    pageFlipRef.current = pageFlip;

    syncLazyPages(pdfDoc, currentPageRef.current, layout.pageWidth);

    return () => {
      pageFlip.off("flip");
      pageFlip.destroy();
      pageFlipRef.current = null;
      pageElementsRef.current = [];
      mountHost.replaceChildren();
    };
  }, [
    bookId,
    layout.isPortrait,
    layout.pageHeight,
    layout.pageWidth,
    layout.ready,
    pageCount,
    pdfDoc,
    showCover,
    syncLazyPages,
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

  const cycleSpreadMode = useCallback(() => {
    setSpreadMode((prev) => {
      const idx = SPREAD_ORDER.indexOf(prev);
      return SPREAD_ORDER[(idx + 1) % SPREAD_ORDER.length];
    });
  }, []);

  // Keyboard shortcuts: arrows, Space / Shift+Space, F, T, G, C, B, /, Ctrl+F, 0, ?, Esc.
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
        if (active === jumpInputRef.current) {
          jumpInputRef.current?.blur();
          return;
        }
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setTocOpen(false);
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
        setTocInitialTab(undefined);
        setTocOpen((prev) => !prev);
      } else if (lower === "b") {
        event.preventDefault();
        void handleToggleBookmark();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    flipNext,
    flipPrev,
    handleToggleBookmark,
    onCycleTheme,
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

  const handleStageWheel = (event: React.WheelEvent<HTMLElement>) => {
    if (zoom > 1.02 || tocOpen || searchOpen) return;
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

  const isCurrentBookmarked = bookmarks.includes(currentPage);
  const isToolbarShown =
    toolbarVisible ||
    toolbarFocused ||
    tocOpen ||
    searchOpen ||
    viewMenuOpen ||
    shortcutsOpen;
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
                setViewMenuOpen(false);
                setTocInitialTab(outline.length > 0 ? "contents" : "bookmarks");
                setTocOpen((prev) => !prev);
              }}
              aria-label="Contents and bookmarks (C)"
              aria-expanded={tocOpen}
              title="Contents and bookmarks (C)"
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
              className={`toolbar-btn${searchOpen ? " toolbar-btn--active" : ""}`}
              onClick={() => {
                setTocOpen(false);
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
              disabled={currentPage <= 1 || loading || Boolean(errorMsg)}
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
              disabled={!hasNextSpread || loading || Boolean(errorMsg)}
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

            <button
              type="button"
              className="toolbar-btn"
              onClick={() => void toggleFullscreen()}
              aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              title="Toggle fullscreen (F)"
            >
              <IconFullscreen active={isFullscreen} />
            </button>
          </div>
        </nav>
      </div>

      <main
        ref={stageRef}
        className={`reader-stage${zoom > 1.02 ? " reader-stage--zoomed" : ""}`}
        style={{ paddingTop: `${toolbarClearance}px` }}
        onWheel={handleStageWheel}
        onDoubleClick={() => {
          if (Math.abs(zoom - 1) >= 0.01) {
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

        {!loading && errorMsg && (
          <div className="reader-center-message" role="alert">
            <h2>Could not open PDF</h2>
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

        {!loading && !errorMsg && (
          <div
            className={`book-frame${pageTint ? " book-frame--tinted" : ""}`}
            style={{
              width: `${frameWidth}px`,
              height: `${layout.pageHeight}px`,
            }}
          >
            <div ref={mountHostRef} className="book-mount" />
            {showTwoPageSpread && (
              <div className="book-spine-overlay" aria-hidden="true" />
            )}
          </div>
        )}
      </main>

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
        outline={outline}
        bookmarks={bookmarks}
        currentPage={currentPage}
        onSelectPage={goToPage}
        onRemoveBookmark={(pageNum) => void handleToggleBookmark(pageNum)}
        onClose={() => setTocOpen(false)}
      />

      <SearchPanel
        open={searchOpen}
        pdfDoc={pdfDoc}
        textCache={searchCacheRef.current}
        onSelectPage={goToPage}
        onClose={() => setSearchOpen(false)}
      />

      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />
    </div>
  );
}
