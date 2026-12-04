import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { deleteBook, listBooks, saveBook } from "../lib/db";
import {
  loadPdfFromBlob,
  renderCoverThumbnail,
  titleFromFileName,
} from "../lib/pdf";
import { PdfLoadError, type BookRecord, type BookSummary, type ThemeMode } from "../types";
import { IconClose, IconTheme, IconTrash, IconUpload } from "./Icons";

interface LibraryViewProps {
  theme: ThemeMode;
  onCycleTheme: () => void;
  onOpenBook: (bookId: string) => void;
}

const THEME_LABELS: Record<ThemeMode, string> = {
  light: "Light",
  sepia: "Sepia",
  dark: "Dark",
};

function createId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `book-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function LibraryView({
  theme,
  onCycleTheme,
  onOpenBook,
}: LibraryViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);

  const [books, setBooks] = useState<BookSummary[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [importing, setImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const items = await listBooks();
        if (active) {
          setBooks(items);
        }
      } catch {
        if (active) {
          setErrorMsg(
            "Could not access local browser storage. Check your site storage permissions.",
          );
        }
      } finally {
        if (active) {
          setLoadingLibrary(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const importFile = async (file: File) => {
    const looksLikePdf =
      file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!looksLikePdf) {
      setErrorMsg(`"${file.name}" is not a PDF file. Choose a .pdf document.`);
      return;
    }

    setErrorMsg(null);
    setImporting(true);

    let doc: Awaited<ReturnType<typeof loadPdfFromBlob>> | null = null;
    try {
      doc = await loadPdfFromBlob(file);
      const coverDataUrl = await renderCoverThumbnail(doc);
      const now = Date.now();
      const record: BookRecord = {
        id: createId(),
        title: titleFromFileName(file.name),
        fileName: file.name,
        fileSize: file.size,
        pageCount: doc.numPages,
        currentPage: 1,
        coverDataUrl,
        addedAt: now,
        lastOpenedAt: now,
        fileBlob: file,
      };
      await saveBook(record);
      const updated = await listBooks();
      setBooks(updated);
      onOpenBook(record.id);
    } catch (err) {
      if (err instanceof PdfLoadError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg("Could not import this PDF. The file may be unreadable.");
      }
    } finally {
      if (doc) {
        await doc.destroy();
      }
      setImporting(false);
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) {
      void importFile(file);
    }
  };

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepthRef.current += 1;
    if (event.dataTransfer.types.includes("Files")) {
      setIsDragging(true);
    }
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void importFile(file);
    }
  };

  const handleDelete = async (bookId: string) => {
    try {
      await deleteBook(bookId);
      setBooks((prev) => prev.filter((b) => b.id !== bookId));
      setConfirmDeleteId(null);
    } catch {
      setErrorMsg("Could not remove the book from local storage.");
    }
  };

  const triggerPicker = () => {
    fileInputRef.current?.click();
  };

  return (
    <div
      className="library-page"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        aria-label="Choose a PDF file"
        onChange={handleFileChange}
      />

      <header className="library-header">
        <div className="library-brand">
          <h1 className="library-title">Folio</h1>
          {books.length > 0 && (
            <span className="library-count">
              {books.length} {books.length === 1 ? "book" : "books"}
            </span>
          )}
        </div>

        <div className="library-actions">
          <button
            type="button"
            className="btn"
            onClick={onCycleTheme}
            aria-label={`Switch theme, current ${THEME_LABELS[theme]}`}
          >
            <IconTheme />
            <span>{THEME_LABELS[theme]}</span>
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={triggerPicker}
            disabled={importing}
          >
            <IconUpload />
            <span>{importing ? "Opening PDF..." : "Add PDF"}</span>
          </button>
        </div>
      </header>

      <main className="library-main">
        {errorMsg && (
          <div className="library-alert" role="alert">
            <span>{errorMsg}</span>
            <button
              type="button"
              className="library-alert-dismiss"
              aria-label="Dismiss error"
              onClick={() => setErrorMsg(null)}
            >
              <IconClose />
            </button>
          </div>
        )}

        {loadingLibrary && (
          <div className="library-status" role="status" aria-live="polite">
            Loading your library...
          </div>
        )}

        {!loadingLibrary && books.length === 0 && (
          <section
            className={`drop-zone${isDragging ? " drop-zone--active" : ""}`}
            aria-label="Add your first PDF"
          >
            <div className="drop-zone-icon">
              <IconUpload />
            </div>
            <h2 className="drop-zone-heading">Drop a PDF to begin.</h2>
            <p className="drop-zone-note">
              Books stay stored locally in your browser. Nothing is uploaded to a server.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={triggerPicker}
              disabled={importing}
            >
              {importing ? "Opening PDF..." : "Choose PDF file"}
            </button>
          </section>
        )}

        {!loadingLibrary && books.length > 0 && (
          <section className="book-grid" aria-label="Your books">
            {books.map((book) => {
              const progressPct =
                book.pageCount > 1
                  ? Math.round(((book.currentPage - 1) / (book.pageCount - 1)) * 100)
                  : 100;
              const isConfirming = confirmDeleteId === book.id;

              return (
                <article key={book.id} className="book-card">
                  <button
                    type="button"
                    className="book-card-open"
                    onClick={() => onOpenBook(book.id)}
                  >
                    <div className="book-cover-frame">
                      {book.coverDataUrl ? (
                        <img
                          className="book-cover-img"
                          src={book.coverDataUrl}
                          alt={`Cover of ${book.title}`}
                          width={280}
                          height={373}
                        />
                      ) : (
                        <div className="book-cover-fallback">{book.title}</div>
                      )}
                    </div>

                    <div className="book-meta">
                      <span className="book-title">{book.title}</span>
                      <span className="book-progress-label">
                        Page {book.currentPage} of {book.pageCount}
                      </span>
                    </div>

                    <div className="book-progress-track" aria-hidden="true">
                      <div
                        className="book-progress-fill"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </button>

                  <div className="book-card-footer">
                    {isConfirming ? (
                      <div className="book-confirm-group">
                        <button
                          type="button"
                          className="book-confirm-btn book-confirm-btn--danger"
                          onClick={() => void handleDelete(book.id)}
                        >
                          Remove
                        </button>
                        <button
                          type="button"
                          className="book-confirm-btn"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="book-remove-btn"
                        aria-label={`Remove ${book.title}`}
                        onClick={() => setConfirmDeleteId(book.id)}
                      >
                        <IconTrash />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </main>

      {isDragging && books.length > 0 && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-overlay-card">Drop PDF to add to library</div>
        </div>
      )}
    </div>
  );
}
