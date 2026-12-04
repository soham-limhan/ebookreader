import { useEffect, useRef, useState } from "react";
import { renderPageToObjectUrl, type PDFDocumentProxy } from "../lib/pdf";
import { IconClose } from "./Icons";

interface PageGridModalProps {
  open: boolean;
  pageCount: number;
  currentPage: number;
  pdfDoc: PDFDocumentProxy | null;
  epubPagesText: string[];
  onSelectPage: (pageNumber: number) => void;
  onClose: () => void;
}

function GridThumbCard({
  pageNumber,
  active,
  pdfDoc,
  epubSnippet,
  onSelect,
}: {
  pageNumber: number;
  active: boolean;
  pdfDoc: PDFDocumentProxy | null;
  epubSnippet?: string;
  onSelect: (page: number) => void;
}) {
  const cardRef = useRef<HTMLButtonElement>(null);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!pdfDoc) return;
    const el = cardRef.current;
    if (!el) return;

    let cancelled = false;
    let activeUrl: string | null = null;
    let handle: ReturnType<typeof renderPageToObjectUrl> | null = null;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting) || handle || activeUrl) {
          return;
        }
        handle = renderPageToObjectUrl(pdfDoc, pageNumber, 150, 1, false);
        void handle.promise.then((url) => {
          if (cancelled) {
            if (url) URL.revokeObjectURL(url);
            return;
          }
          if (url) {
            activeUrl = url;
            setThumbUrl(url);
          }
        });
      },
      { rootMargin: "160px" },
    );

    observer.observe(el);

    return () => {
      cancelled = true;
      observer.disconnect();
      handle?.cancel();
      if (activeUrl) {
        URL.revokeObjectURL(activeUrl);
      }
    };
  }, [pageNumber, pdfDoc]);

  return (
    <button
      ref={cardRef}
      type="button"
      className={`thumb-card${active ? " thumb-card--active" : ""}`}
      onClick={() => onSelect(pageNumber)}
    >
      <div className="thumb-frame">
        {pdfDoc ? (
          thumbUrl ? (
            <img
              className="thumb-img"
              src={thumbUrl}
              alt={`Page ${pageNumber}`}
              width={150}
              height={200}
            />
          ) : (
            <span className="thumb-loading">Page {pageNumber}</span>
          )
        ) : (
          <div className="thumb-epub-snippet">
            {(epubSnippet || `Page ${pageNumber}`).slice(0, 95)}
          </div>
        )}
      </div>
      <span className="thumb-label">Page {pageNumber}</span>
    </button>
  );
}

export function PageGridModal({
  open,
  pageCount,
  currentPage,
  pdfDoc,
  epubPagesText,
  onSelectPage,
  onClose,
}: PageGridModalProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) {
      closeBtnRef.current?.focus();
    }
  }, [open]);

  if (!open) return null;

  const pages = Array.from({ length: pageCount }, (_, i) => i + 1);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="page-grid-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Page thumbnails"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="toc-header">
          <h2 className="toc-title">Pages ({pageCount})</h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="toolbar-btn"
            aria-label="Close page grid"
            onClick={onClose}
          >
            <IconClose />
          </button>
        </div>

        <div className="page-grid-scroll">
          <div className="page-grid-list">
            {pages.map((pageNum) => (
              <GridThumbCard
                key={pageNum}
                pageNumber={pageNum}
                active={pageNum === currentPage}
                pdfDoc={pdfDoc}
                epubSnippet={epubPagesText[pageNum - 1]}
                onSelect={(p) => {
                  onSelectPage(p);
                  onClose();
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
