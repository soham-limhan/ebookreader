import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { PageFlip } from "page-flip";
import { useBookLayout } from "../hooks/useBookLayout";
import { getBook, updateBookProgress } from "../lib/db";
import {
  extractOutline,
  getPageAspectRatio,
  loadPdfFromBlob,
  renderPageToObjectUrl,
  type PDFDocumentProxy,
  type PageImageRenderHandle,
} from "../lib/pdf";
import {
  clampZoom,
  loadZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  saveZoom,
  ZOOM_STEP,
} from "../lib/preferences";
import { PdfLoadError, type OutlineNode, type ThemeMode } from "../types";
import {
  IconBack,
  IconContents,
  IconFullscreen,
  IconNext,
  IconPrev,
  IconTheme,
  IconZoomIn,
  IconZoomOut,
} from "./Icons";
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
  pageEl.replaceChildren(img);
}

function setPageElementPlaceholder(
  pageEl: HTMLElement,
  pageNumber: number,
): void {
  if (pageEl.querySelector(".book-page-placeholder")) return;
  pageEl.replaceChildren(createPlaceholderNode(pageNumber));
}

export function ReaderView({
  bookId,
  theme,
  onCycleTheme,
  onBackToLibrary,
}: ReaderViewProps) {
  const stageRef = useRef<HTMLElement>(null);
  const mountHostRef = useRef<HTMLDivElement>(null);
  const pageFlipRef = useRef<PageFlip | null>(null);
  const pageElementsRef = useRef<HTMLElement[]>([]);
  const renderedCacheRef = useRef<Map<number, CachedPageEntry>>(new Map());
  const inFlightRef = useRef<Map<number, PageImageRenderHandle>>(new Map());
  const jumpInputRef = useRef<HTMLInputElement>(null);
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
  const [tocOpen, setTocOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(() => loadZoom());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [toolbarVisible, setToolbarVisible] = useState(true);
  const [toolbarFocused, setToolbarFocused] = useState(false);

  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;

  const layout = useBookLayout(stageRef, aspectRatio, zoom);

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

  const syncLazyPages = useCallback(
    (doc: PDFDocumentProxy, centerPage: number, targetWidth: number) => {
      const total = doc.numPages;
      const keepMin = Math.max(1, centerPage - 4);
      const keepMax = Math.min(total, centerPage + 5);
      const renderMin = Math.max(1, centerPage - 3);
      const renderMax = Math.min(total, centerPage + 4);

      // Evict pages far from the current spread to keep memory bounded on 500+ page PDFs.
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

      // Render active spread first, then ahead and behind.
      const order: number[] = [];
      for (let offset = 0; offset <= 4; offset++) {
        if (centerPage + offset <= renderMax) order.push(centerPage + offset);
        if (offset > 0 && centerPage - offset >= renderMin) {
          order.push(centerPage - offset);
        }
      }

      for (const pageNum of order) {
        const cached = renderedCacheRef.current.get(pageNum);
        if (cached && cached.renderWidth === targetWidth) {
          const el = pageElementsRef.current[pageNum - 1];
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

            const el = pageElementsRef.current[pageNum - 1];
            if (el) {
              setPageElementImage(el, pageNum, url);
            }
          })
          .catch(() => {
            if (inFlightRef.current.get(pageNum) === handle) {
              inFlightRef.current.delete(pageNum);
            }
          });
      }
    },
    [],
  );

  // Initialize or rebuild StPageFlip when document or layout geometry changes.
  useEffect(() => {
    const mountHost = mountHostRef.current;
    if (!pdfDoc || !layout.ready || !mountHost || pageCount === 0) return;

    // Cancel pending renders from a previous width before starting new ones.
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
      if (p === 1 || (p === pageCount && pageCount % 2 === 0)) {
        pageEl.dataset.density = "hard";
      } else {
        pageEl.dataset.density = "soft";
      }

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
      showCover: true,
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
    syncLazyPages,
  ]);

  const flipNext = useCallback(() => {
    pageFlipRef.current?.flipNext();
  }, []);

  const flipPrev = useCallback(() => {
    pageFlipRef.current?.flipPrev();
  }, []);

  const goToPage = useCallback(
    (targetPage: number) => {
      if (!pageFlipRef.current || pageCount === 0) return;
      const clamped = Math.max(1, Math.min(pageCount, targetPage));
      pageFlipRef.current.turnToPage(clamped - 1);
    },
    [pageCount],
  );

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

  // Keyboard shortcuts: arrows, Space / Shift+Space, F, T, G, C, Esc.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const active = document.activeElement;
      const isEditingField =
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement;

      if (event.key === "Escape") {
        if (tocOpen) {
          event.preventDefault();
          setTocOpen(false);
          return;
        }
        if (active === jumpInputRef.current) {
          jumpInputRef.current?.blur();
          return;
        }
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
      } else if (lower === "c" && outline.length > 0) {
        event.preventDefault();
        setTocOpen((prev) => !prev);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    flipNext,
    flipPrev,
    onCycleTheme,
    outline.length,
    revealToolbar,
    tocOpen,
    toggleFullscreen,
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
    if (zoom > 1.02 || tocOpen) return;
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

  const showTwoPageSpread =
    !layout.isPortrait &&
    currentPage > 1 &&
    !(currentPage === pageCount && pageCount % 2 === 0);

  const hasNextSpread = layout.isPortrait
    ? currentPage < pageCount
    : currentPage === 1
      ? pageCount > 1
      : currentPage + 1 < pageCount;

  const progressPercent =
    pageCount > 1
      ? Math.round(((currentPage - 1) / (pageCount - 1)) * 100)
      : 100;

  const isToolbarShown = toolbarVisible || toolbarFocused || tocOpen;
  const frameWidth = layout.isPortrait ? layout.pageWidth : layout.pageWidth * 2;

  return (
    <div
      className="reader-shell"
      onMouseMove={revealToolbar}
      onTouchStart={revealToolbar}
    >
      <h1 className="sr-only">{bookTitle || "Reading view"}</h1>

      <div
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

            {outline.length > 0 && (
              <button
                type="button"
                className={`toolbar-btn${tocOpen ? " toolbar-btn--active" : ""}`}
                onClick={() => setTocOpen((prev) => !prev)}
                aria-label="Table of contents (C)"
                aria-expanded={tocOpen}
                title="Table of contents (C)"
              >
                <IconContents />
                <span className="toolbar-label-desktop">Contents</span>
              </button>
            )}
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
            <span className="toolbar-zoom-label" aria-label="Zoom level">
              {Math.round(zoom * 100)}%
            </span>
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
        onWheel={handleStageWheel}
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
            className="book-frame"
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
        outline={outline}
        currentPage={currentPage}
        onSelectPage={goToPage}
        onClose={() => setTocOpen(false)}
      />
    </div>
  );
}
