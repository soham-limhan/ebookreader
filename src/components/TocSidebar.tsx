import { useEffect, useRef, useState, type FormEvent } from "react";
import type { BookHighlight, BookNote, OutlineNode } from "../types";
import { IconClose, IconDownload, IconTrash } from "./Icons";

interface TocSidebarProps {
  open: boolean;
  initialTab?: "contents" | "bookmarks" | "notes";
  bookTitle: string;
  pageCount: number;
  outline: OutlineNode[];
  bookmarks: number[];
  highlights: BookHighlight[];
  notes: BookNote[];
  readingTimeMs: number;
  pagesReadCount: number;
  currentPage: number;
  onSelectPage: (pageNumber: number) => void;
  onRemoveBookmark: (pageNumber: number) => void;
  onAddNote: (pageNumber: number, body: string) => void;
  onDeleteNote: (noteId: string) => void;
  onDeleteHighlight: (highlightId: string) => void;
  onClose: () => void;
}

function findActiveNodePage(nodes: OutlineNode[], currentPage: number): number | null {
  let best: number | null = null;
  const walk = (list: OutlineNode[]) => {
    for (const item of list) {
      if (item.pageNumber !== null && item.pageNumber <= currentPage) {
        if (best === null || item.pageNumber >= best) {
          best = item.pageNumber;
        }
      }
      if (item.items.length > 0) {
        walk(item.items);
      }
    }
  };
  walk(nodes);
  return best;
}

function formatDuration(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}

function TocBranch({
  nodes,
  depth,
  activePage,
  onSelect,
}: {
  nodes: OutlineNode[];
  depth: number;
  activePage: number | null;
  onSelect: (page: number) => void;
}) {
  return (
    <ul className="toc-list">
      {nodes.map((node, index) => {
        const isActive = node.pageNumber !== null && node.pageNumber === activePage;
        return (
          <li key={`${depth}-${index}-${node.title}`}>
            <button
              type="button"
              className={`toc-item-btn${isActive ? " toc-item-btn--active" : ""}`}
              style={{ paddingLeft: `${0.625 + depth * 0.875}rem` }}
              disabled={node.pageNumber === null}
              onClick={() => {
                if (node.pageNumber !== null) {
                  onSelect(node.pageNumber);
                }
              }}
            >
              <span className="toc-item-title">{node.title}</span>
              {node.pageNumber !== null && (
                <span className="toc-item-page">{node.pageNumber}</span>
              )}
            </button>
            {node.items.length > 0 && (
              <TocBranch
                nodes={node.items}
                depth={depth + 1}
                activePage={activePage}
                onSelect={onSelect}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function TocSidebar({
  open,
  initialTab,
  bookTitle,
  pageCount,
  outline,
  bookmarks,
  highlights,
  notes,
  readingTimeMs,
  pagesReadCount,
  currentPage,
  onSelectPage,
  onRemoveBookmark,
  onAddNote,
  onDeleteNote,
  onDeleteHighlight,
  onClose,
}: TocSidebarProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const [tab, setTab] = useState<"contents" | "bookmarks" | "notes">(
    initialTab ?? (outline.length > 0 ? "contents" : "bookmarks"),
  );
  const [noteDraft, setNoteDraft] = useState("");

  useEffect(() => {
    if (open) {
      if (initialTab) {
        setTab(initialTab);
      } else if (outline.length === 0) {
        setTab("bookmarks");
      }
      closeBtnRef.current?.focus();
    }
  }, [initialTab, open, outline.length]);

  if (!open) return null;

  const activePage = findActiveNodePage(outline, currentPage);
  const annotationCount = highlights.length + notes.length;

  const handleNoteSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = noteDraft.trim();
    if (!trimmed) return;
    onAddNote(currentPage, trimmed);
    setNoteDraft("");
  };

  const handleExportMarkdown = () => {
    const lines: string[] = [`# ${bookTitle || "Book Notes"}`, ""];
    if (bookmarks.length > 0) {
      lines.push("## Bookmarks", "");
      for (const p of bookmarks) {
        lines.push(`- Page ${p}`);
      }
      lines.push("");
    }
    if (highlights.length > 0) {
      lines.push("## Highlights", "");
      for (const h of highlights) {
        lines.push(`- **Page ${h.pageNumber} (${h.color}):** "${h.text}"`);
        if (h.note) lines.push(`  - Note: ${h.note}`);
      }
      lines.push("");
    }
    if (notes.length > 0) {
      lines.push("## Page Notes", "");
      for (const n of notes) {
        lines.push(`- **Page ${n.pageNumber}:** ${n.body}`);
      }
      lines.push("");
    }

    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(bookTitle || "notes").replace(/[^a-z0-9-_]+/gi, "-").toLowerCase()}-notes.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const pagesRemaining = Math.max(0, pageCount - currentPage);
  let paceSummary = "Pace calculates after 3 pages read";
  if (pagesReadCount >= 3 && readingTimeMs >= 30_000) {
    const msPerPage = readingTimeMs / pagesReadCount;
    const estRemainingMs = msPerPage * pagesRemaining;
    paceSummary =
      pagesRemaining === 0
        ? "Finished"
        : `About ${formatDuration(estRemainingMs)} left at your pace`;
  }

  return (
    <>
      <div className="toc-backdrop" aria-hidden="true" onClick={onClose} />
      <aside
        className="toc-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Contents, bookmarks, and notes"
      >
        <div className="toc-header">
          <div className="toc-tabs" role="tablist" aria-label="Navigation sections">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "contents"}
              className={`toc-tab${tab === "contents" ? " toc-tab--active" : ""}`}
              onClick={() => setTab("contents")}
            >
              Contents
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "bookmarks"}
              className={`toc-tab${tab === "bookmarks" ? " toc-tab--active" : ""}`}
              onClick={() => setTab("bookmarks")}
            >
              Marks ({bookmarks.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "notes"}
              className={`toc-tab${tab === "notes" ? " toc-tab--active" : ""}`}
              onClick={() => setTab("notes")}
            >
              Notes ({annotationCount})
            </button>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="toolbar-btn"
            aria-label="Close navigation panel"
            onClick={onClose}
          >
            <IconClose />
          </button>
        </div>

        <div className="toc-list-wrap" role="tabpanel">
          {tab === "contents" &&
            (outline.length > 0 ? (
              <TocBranch
                nodes={outline}
                depth={0}
                activePage={activePage}
                onSelect={(page) => {
                  onSelectPage(page);
                  onClose();
                }}
              />
            ) : (
              <p className="toc-empty">
                This book has no table of contents outline.
              </p>
            ))}

          {tab === "bookmarks" &&
            (bookmarks.length > 0 ? (
              <ul className="toc-list">
                {bookmarks.map((pageNum) => (
                  <li key={pageNum} className="bookmark-row">
                    <button
                      type="button"
                      className={`toc-item-btn${
                        pageNum === currentPage ? " toc-item-btn--active" : ""
                      }`}
                      onClick={() => {
                        onSelectPage(pageNum);
                        onClose();
                      }}
                    >
                      <span className="toc-item-title">Page {pageNum}</span>
                      <span className="toc-item-page">Jump</span>
                    </button>
                    <button
                      type="button"
                      className="toolbar-btn bookmark-delete-btn"
                      aria-label={`Remove bookmark on page ${pageNum}`}
                      onClick={() => onRemoveBookmark(pageNum)}
                    >
                      <IconTrash />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="toc-empty">
                No bookmarks yet. Press B or click the bookmark button in the toolbar to save a page.
              </p>
            ))}

          {tab === "notes" && (
            <div className="notes-panel">
              <form className="note-form" onSubmit={handleNoteSubmit}>
                <label htmlFor="page-note-input" className="note-form-label">
                  Add note for page {currentPage}
                </label>
                <textarea
                  id="page-note-input"
                  rows={2}
                  className="note-textarea"
                  placeholder="Write a margin note..."
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                />
                <div className="note-form-actions">
                  <button type="submit" className="btn btn-primary note-save-btn">
                    Save note
                  </button>
                  {(annotationCount > 0 || bookmarks.length > 0) && (
                    <button
                      type="button"
                      className="btn note-export-btn"
                      onClick={handleExportMarkdown}
                    >
                      <IconDownload />
                      <span>Export .md</span>
                    </button>
                  )}
                </div>
              </form>

              {annotationCount === 0 ? (
                <p className="toc-empty">
                  No highlights or notes yet. Enable Select text (H) to highlight passages, or save a note above.
                </p>
              ) : (
                <ul className="toc-list">
                  {highlights.map((h) => (
                    <li key={h.id} className="annotation-card">
                      <div className="annotation-head">
                        <button
                          type="button"
                          className="annotation-jump-btn"
                          onClick={() => {
                            onSelectPage(h.pageNumber);
                            onClose();
                          }}
                        >
                          <span
                            className={`highlight-swatch highlight-swatch--${h.color}`}
                            aria-hidden="true"
                          />
                          <span>Page {h.pageNumber}</span>
                        </button>
                        <button
                          type="button"
                          className="toolbar-btn bookmark-delete-btn"
                          aria-label={`Delete highlight on page ${h.pageNumber}`}
                          onClick={() => onDeleteHighlight(h.id)}
                        >
                          <IconTrash />
                        </button>
                      </div>
                      <blockquote className="annotation-quote">{h.text}</blockquote>
                    </li>
                  ))}

                  {notes.map((n) => (
                    <li key={n.id} className="annotation-card">
                      <div className="annotation-head">
                        <button
                          type="button"
                          className="annotation-jump-btn"
                          onClick={() => {
                            onSelectPage(n.pageNumber);
                            onClose();
                          }}
                        >
                          <span>Note on page {n.pageNumber}</span>
                        </button>
                        <button
                          type="button"
                          className="toolbar-btn bookmark-delete-btn"
                          aria-label={`Delete note on page ${n.pageNumber}`}
                          onClick={() => onDeleteNote(n.id)}
                        >
                          <IconTrash />
                        </button>
                      </div>
                      <p className="annotation-body">{n.body}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="toc-pace-footer" aria-label="Reading pace">
          <div className="toc-pace-row">
            <span>{formatDuration(readingTimeMs)} read</span>
            <span>{pagesReadCount} pages turned</span>
          </div>
          <div className="toc-pace-est">{paceSummary}</div>
        </div>
      </aside>
    </>
  );
}
