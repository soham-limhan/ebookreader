import { useEffect, useRef, useState } from "react";
import type { OutlineNode } from "../types";
import { IconClose, IconTrash } from "./Icons";

interface TocSidebarProps {
  open: boolean;
  initialTab?: "contents" | "bookmarks";
  outline: OutlineNode[];
  bookmarks: number[];
  currentPage: number;
  onSelectPage: (pageNumber: number) => void;
  onRemoveBookmark: (pageNumber: number) => void;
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
  outline,
  bookmarks,
  currentPage,
  onSelectPage,
  onRemoveBookmark,
  onClose,
}: TocSidebarProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const [tab, setTab] = useState<"contents" | "bookmarks">(
    initialTab ?? (outline.length > 0 ? "contents" : "bookmarks"),
  );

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

  return (
    <>
      <div className="toc-backdrop" aria-hidden="true" onClick={onClose} />
      <aside
        className="toc-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Contents and bookmarks"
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
              Bookmarks ({bookmarks.length})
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
          {tab === "contents" ? (
            outline.length > 0 ? (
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
                This PDF has no table of contents outline.
              </p>
            )
          ) : bookmarks.length > 0 ? (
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
          )}
        </div>
      </aside>
    </>
  );
}
