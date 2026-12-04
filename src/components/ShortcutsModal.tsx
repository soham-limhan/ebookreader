import { useEffect, useRef } from "react";
import { IconClose } from "./Icons";

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: Array<{ keys: string; action: string }> = [
  { keys: "Right arrow / Space", action: "Turn to next page" },
  { keys: "Left arrow / Shift + Space", action: "Turn to previous page" },
  { keys: "G", action: "Jump to a specific page" },
  { keys: "C", action: "Open contents, bookmarks, and notes" },
  { keys: "B", action: "Bookmark or unbookmark current page" },
  { keys: "H", action: "Toggle text selection and highlighting" },
  { keys: "P", action: "Open page thumbnails grid" },
  { keys: "/ or Ctrl + F", action: "Search text inside the book" },
  { keys: "0", action: "Reset zoom to 100%" },
  { keys: "T", action: "Cycle Light, Sepia, and Dark themes" },
  { keys: "F", action: "Toggle fullscreen" },
  { keys: "?", action: "Show or hide this shortcut list" },
  { keys: "Esc", action: "Close open drawers or dialogs" },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) {
      closeBtnRef.current?.focus();
    }
  }, [open]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="shortcuts-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="toc-header">
          <h2 className="toc-title">Keyboard shortcuts</h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="toolbar-btn"
            aria-label="Close keyboard shortcuts"
            onClick={onClose}
          >
            <IconClose />
          </button>
        </div>

        <div className="shortcuts-body">
          <table className="shortcuts-table">
            <thead>
              <tr>
                <th scope="col">Key</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {SHORTCUTS.map((row) => (
                <tr key={row.keys}>
                  <td>
                    <kbd className="shortcut-kbd">{row.keys}</kbd>
                  </td>
                  <td>{row.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
