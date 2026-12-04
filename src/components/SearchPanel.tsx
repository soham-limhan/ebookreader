import { useEffect, useRef, useState, type FormEvent } from "react";
import { searchEpubPages } from "../lib/epub";
import { searchPdfDocument, type PDFDocumentProxy } from "../lib/pdf";
import type { SearchResult } from "../types";
import { IconClose } from "./Icons";

interface SearchPanelProps {
  open: boolean;
  pdfDoc: PDFDocumentProxy | null;
  epubPagesText: string[];
  textCache: Map<number, string>;
  onSelectPage: (pageNumber: number) => void;
  onClose: () => void;
}

function HighlightSnippet({ snippet, query }: { snippet: string; query: string }) {
  const trimmed = query.trim();
  if (!trimmed) return <>{snippet}</>;

  const lowerSnippet = snippet.toLowerCase();
  const lowerQuery = trimmed.toLowerCase();
  const idx = lowerSnippet.indexOf(lowerQuery);
  if (idx === -1) return <>{snippet}</>;

  const before = snippet.slice(0, idx);
  const match = snippet.slice(idx, idx + trimmed.length);
  const after = snippet.slice(idx + trimmed.length);

  return (
    <>
      {before}
      <mark className="search-mark">{match}</mark>
      {after}
    </>
  );
}

export function SearchPanel({
  open,
  pdfDoc,
  epubPagesText,
  textCache,
  onSelectPage,
  onClose,
}: SearchPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState({ scanned: 0, total: 0 });

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else {
      abortRef.current?.abort();
    }
  }, [open]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!open) return null;

  const handleSearch = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = query.trim();
    abortRef.current?.abort();
    setSubmittedQuery(trimmed);

    if (!trimmed) {
      setResults([]);
      setScanning(false);
      return;
    }

    if (!pdfDoc && epubPagesText.length > 0) {
      setResults(searchEpubPages(epubPagesText, trimmed));
      setScanning(false);
      return;
    }

    if (!pdfDoc) return;

    const controller = new AbortController();
    abortRef.current = controller;
    setScanning(true);
    setResults([]);
    setProgress({ scanned: 0, total: pdfDoc.numPages });

    try {
      const finalResults = await searchPdfDocument(
        pdfDoc,
        trimmed,
        textCache,
        (scanned, total, partial) => {
          if (!controller.signal.aborted) {
            setProgress({ scanned, total });
            setResults(partial);
          }
        },
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setResults(finalResults);
        setScanning(false);
      }
    } catch {
      if (!controller.signal.aborted) {
        setScanning(false);
      }
    }
  };

  return (
    <>
      <div className="toc-backdrop" aria-hidden="true" onClick={onClose} />
      <aside
        className="search-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Search inside book"
      >
        <div className="toc-header">
          <h2 className="toc-title">Search in book</h2>
          <button
            type="button"
            className="toolbar-btn"
            aria-label="Close search panel"
            onClick={onClose}
          >
            <IconClose />
          </button>
        </div>

        <form className="search-form" onSubmit={(e) => void handleSearch(e)}>
          <label htmlFor="book-search-input" className="sr-only">
            Search word or phrase
          </label>
          <input
            ref={inputRef}
            id="book-search-input"
            type="search"
            className="search-input"
            placeholder="Find text in pages..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="submit" className="btn btn-primary search-submit-btn">
            Find
          </button>
        </form>

        <div className="search-status" role="status" aria-live="polite">
          {scanning
            ? `Scanning page ${progress.scanned} of ${progress.total}...`
            : submittedQuery
              ? results.length === 0
                ? `No matches found for "${submittedQuery}".`
                : `${results.length} matching ${results.length === 1 ? "page" : "pages"}`
              : "Enter a word or phrase and press Enter."}
        </div>

        <div className="toc-list-wrap">
          <ul className="toc-list">
            {results.map((item) => (
              <li key={item.pageNumber}>
                <button
                  type="button"
                  className="search-result-btn"
                  onClick={() => {
                    onSelectPage(item.pageNumber);
                    onClose();
                  }}
                >
                  <div className="search-result-head">
                    <span className="search-result-page">Page {item.pageNumber}</span>
                    <span className="search-result-count">
                      {item.matchCount} {item.matchCount === 1 ? "match" : "matches"}
                    </span>
                  </div>
                  <p className="search-result-snippet">
                    <HighlightSnippet snippet={item.snippet} query={submittedQuery} />
                  </p>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </>
  );
}
