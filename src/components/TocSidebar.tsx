import { useEffect, useRef } from "react";
import type { OutlineNode } from "../types";
import { IconClose } from "./Icons";

interface TocSidebarProps {
  open: boolean;
  outline: OutlineNode[];
  currentPage: number;
  onSelectPage: (pageNumber: number) => void;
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
  outline,
  currentPage,
  onSelectPage,
  onClose,
}: TocSidebarProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) {
      closeBtnRef.current?.focus();
    }
  }, [open]);

  if (!open) return null;

  const activePage = findActiveNodePage(outline, currentPage);

  return (
    <>
      <div className="toc-backdrop" aria-hidden="true" onClick={onClose} />
      <aside
        className="toc-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Table of contents"
      >
        <div className="toc-header">
          <h2 className="toc-title">Table of contents</h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="toolbar-btn"
            aria-label="Close table of contents"
            onClick={onClose}
          >
            <IconClose />
          </button>
        </div>
        <div className="toc-list-wrap">
          <TocBranch
            nodes={outline}
            depth={0}
            activePage={activePage}
            onSelect={(page) => {
              onSelectPage(page);
              onClose();
            }}
          />
        </div>
      </aside>
    </>
  );
}
