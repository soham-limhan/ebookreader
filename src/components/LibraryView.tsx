import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import {
  deleteBook,
  exportLibraryBackup,
  findDuplicateBook,
  importLibraryBackup,
  listBooks,
  renameBook,
  saveBook,
  setBookShelf,
  type LibraryBackupPayload,
} from "../lib/db";
import { loadEpubFromBlob, paginateEpub } from "../lib/epub";
import {
  loadPdfFromBlob,
  renderCoverThumbnail,
  titleFromFileName,
} from "../lib/pdf";
import {
  loadLibrarySort,
  saveLibrarySort,
  setSessionPdfPassword,
} from "../lib/preferences";
import {
  PdfLoadError,
  type BookRecord,
  type BookSummary,
  type LibrarySort,
  type ThemeMode,
} from "../types";
import {
  IconClose,
  IconDownload,
  IconEdit,
  IconTheme,
  IconTrash,
  IconUpload,
} from "./Icons";

interface LibraryViewProps {
  theme: ThemeMode;
  onCycleTheme: () => void;
  onOpenBook: (bookId: string) => void;
}

interface PendingDuplicate {
  file: File;
  existing: BookSummary;
}

interface PendingPassword {
  file: File;
  error: string | null;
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

function getProgressRatio(book: BookSummary): number {
  if (book.pageCount <= 1) return 1;
  return (book.currentPage - 1) / (book.pageCount - 1);
}

function getFileFormat(file: File): "pdf" | "epub" | null {
  const lower = file.name.toLowerCase();
  if (file.type === "application/pdf" || lower.endsWith(".pdf")) return "pdf";
  if (file.type === "application/epub+zip" || lower.endsWith(".epub")) return "epub";
  return null;
}

export function LibraryView({
  theme,
  onCycleTheme,
  onOpenBook,
}: LibraryViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);

  const [books, setBooks] = useState<BookSummary[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitleValue, setEditTitleValue] = useState("");
  const [editShelfValue, setEditShelfValue] = useState("");

  const [searchQuery, setSearchQuery] = useState("");
  const [activeShelf, setActiveShelf] = useState<string>("ALL");
  const [sortBy, setSortBy] = useState<LibrarySort>(() => loadLibrarySort());

  const [pendingDuplicate, setPendingDuplicate] =
    useState<PendingDuplicate | null>(null);
  const [pendingPassword, setPendingPassword] =
    useState<PendingPassword | null>(null);
  const [passwordDraft, setPasswordDraft] = useState("");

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

  useEffect(() => {
    saveLibrarySort(sortBy);
  }, [sortBy]);

  const shelves = useMemo(() => {
    const names = new Set<string>();
    for (const b of books) {
      if (b.shelf.trim()) names.add(b.shelf.trim());
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [books]);

  useEffect(() => {
    if (activeShelf !== "ALL" && !shelves.includes(activeShelf)) {
      setActiveShelf("ALL");
    }
  }, [activeShelf, shelves]);

  const visibleBooks = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const filtered = books.filter((b) => {
      if (activeShelf !== "ALL" && b.shelf.trim() !== activeShelf) {
        return false;
      }
      if (!query) return true;
      return (
        b.title.toLowerCase().includes(query) ||
        b.fileName.toLowerCase().includes(query) ||
        b.shelf.toLowerCase().includes(query)
      );
    });

    filtered.sort((a, b) => {
      if (sortBy === "title") {
        return a.title.localeCompare(b.title);
      }
      if (sortBy === "progress") {
        return getProgressRatio(b) - getProgressRatio(a);
      }
      return b.lastOpenedAt - a.lastOpenedAt;
    });
    return filtered;
  }, [activeShelf, books, searchQuery, sortBy]);

  const commitImport = async (
    file: File,
    password?: string,
  ): Promise<BookRecord | null> => {
    const format = getFileFormat(file);
    if (!format) return null;

    if (format === "epub") {
      const parsed = await loadEpubFromBlob(file);
      const paginated = paginateEpub(parsed, 420, 580);
      const now = Date.now();
      const record: BookRecord = {
        id: createId(),
        format: "epub",
        title: parsed.title || titleFromFileName(file.name),
        fileName: file.name,
        fileSize: file.size,
        pageCount: paginated.pagesHtml.length,
        currentPage: 1,
        bookmarks: [],
        highlights: [],
        notes: [],
        shelf: "",
        readingTimeMs: 0,
        pagesReadCount: 0,
        coverDataUrl: parsed.coverDataUrl,
        addedAt: now,
        lastOpenedAt: now,
        fileBlob: file,
      };
      await saveBook(record);
      return record;
    }

    let doc: Awaited<ReturnType<typeof loadPdfFromBlob>> | null = null;
    try {
      doc = await loadPdfFromBlob(file, password);
      const coverDataUrl = await renderCoverThumbnail(doc);
      const now = Date.now();
      const id = createId();
      if (password) {
        setSessionPdfPassword(id, password);
      }
      const record: BookRecord = {
        id,
        format: "pdf",
        title: titleFromFileName(file.name),
        fileName: file.name,
        fileSize: file.size,
        pageCount: doc.numPages,
        currentPage: 1,
        bookmarks: [],
        highlights: [],
        notes: [],
        shelf: "",
        readingTimeMs: 0,
        pagesReadCount: 0,
        coverDataUrl,
        addedAt: now,
        lastOpenedAt: now,
        fileBlob: file,
      };
      await saveBook(record);
      return record;
    } finally {
      if (doc) {
        await doc.destroy();
      }
    }
  };

  const importFiles = async (fileList: File[]) => {
    if (fileList.length === 0) return;

    setErrorMsg(null);
    setStatusBanner(null);
    setPendingDuplicate(null);

    const added: BookRecord[] = [];
    const errors: string[] = [];

    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      const format = getFileFormat(file);
      if (!format) {
        errors.push(`"${file.name}" is not a PDF or EPUB file.`);
        continue;
      }

      const existing = await findDuplicateBook(file.name, file.size);
      if (existing) {
        if (fileList.length === 1) {
          setPendingDuplicate({ file, existing });
          setImportStatus(null);
          return;
        }
        errors.push(`Skipped duplicate "${file.name}".`);
        continue;
      }

      setImportStatus(
        fileList.length > 1
          ? `Importing ${i + 1} of ${fileList.length}: ${file.name}...`
          : `Opening ${file.name}...`,
      );

      try {
        const record = await commitImport(file);
        if (record) added.push(record);
      } catch (err) {
        if (
          err instanceof PdfLoadError &&
          (err.kind === "password-required" || err.kind === "password-incorrect")
        ) {
          setPendingPassword({ file, error: null });
          setPasswordDraft("");
          setImportStatus(null);
          if (added.length > 0) {
            setBooks(await listBooks());
          }
          return;
        }
        errors.push(
          err instanceof PdfLoadError
            ? err.message
            : `Could not import "${file.name}".`,
        );
      }
    }

    setImportStatus(null);
    if (added.length > 0) {
      setBooks(await listBooks());
    }
    if (errors.length > 0) {
      setErrorMsg(errors.join(" "));
    }
    if (added.length === 1 && fileList.length === 1 && errors.length === 0) {
      onOpenBook(added[0].id);
    } else if (added.length > 1) {
      setStatusBanner(`Added ${added.length} books to your library.`);
    }
  };

  const handlePasswordUnlock = async (event: FormEvent) => {
    event.preventDefault();
    if (!pendingPassword || !passwordDraft) return;

    setImportStatus(`Unlocking ${pendingPassword.file.name}...`);
    try {
      const record = await commitImport(pendingPassword.file, passwordDraft);
      setPendingPassword(null);
      setPasswordDraft("");
      setImportStatus(null);
      if (record) {
        setBooks(await listBooks());
        onOpenBook(record.id);
      }
    } catch (err) {
      setImportStatus(null);
      if (
        err instanceof PdfLoadError &&
        err.kind === "password-incorrect"
      ) {
        setPendingPassword({
          file: pendingPassword.file,
          error: "Incorrect password. Try again.",
        });
      } else {
        setPendingPassword(null);
        setErrorMsg(
          err instanceof PdfLoadError
            ? err.message
            : "Could not unlock this PDF.",
        );
      }
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length > 0) {
      void importFiles(files);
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
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length > 0) {
      void importFiles(files);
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

  const handleEditSubmit = async (event: FormEvent, bookId: string) => {
    event.preventDefault();
    const trimmedTitle = editTitleValue.trim();
    const trimmedShelf = editShelfValue.trim();
    try {
      if (trimmedTitle) {
        await renameBook(bookId, trimmedTitle);
      }
      await setBookShelf(bookId, trimmedShelf);
      setBooks((prev) =>
        prev.map((b) =>
          b.id === bookId
            ? {
                ...b,
                title: trimmedTitle || b.title,
                shelf: trimmedShelf,
              }
            : b,
        ),
      );
      setEditingId(null);
    } catch {
      setErrorMsg("Could not update book details.");
    }
  };

  const handleExportBackup = async () => {
    try {
      const payload = await exportLibraryBackup();
      const json = JSON.stringify(payload, null, 2);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const dateStr = new Date().toISOString().slice(0, 10);
      const a = document.createElement("a");
      a.href = url;
      a.download = `folio-backup-${dateStr}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusBanner(
        `Exported backup for ${payload.books.length} ${
          payload.books.length === 1 ? "book" : "books"
        }.`,
      );
    } catch {
      setErrorMsg("Could not export library backup.");
    }
  };

  const handleBackupFileChange = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as LibraryBackupPayload;
      const updatedCount = await importLibraryBackup(parsed);
      setBooks(await listBooks());
      setStatusBanner(
        updatedCount === 0
          ? "Backup loaded. No matching books in your current library."
          : `Restored progress and notes for ${updatedCount} ${
              updatedCount === 1 ? "book" : "books"
            }.`,
      );
    } catch {
      setErrorMsg("Invalid backup file. Choose a Folio JSON backup.");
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
        accept="application/pdf,.pdf,application/epub+zip,.epub"
        multiple
        className="sr-only"
        aria-label="Choose PDF or EPUB files"
        onChange={handleFileChange}
      />

      <input
        ref={backupInputRef}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        aria-label="Choose a Folio backup JSON file"
        onChange={(e) => void handleBackupFileChange(e)}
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
            disabled={Boolean(importStatus)}
          >
            <IconUpload />
            <span>{importStatus ? "Importing..." : "Add books"}</span>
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

        {statusBanner && (
          <div className="library-status-banner" role="status">
            <span>{statusBanner}</span>
            <button
              type="button"
              className="library-alert-dismiss"
              aria-label="Dismiss status message"
              onClick={() => setStatusBanner(null)}
            >
              <IconClose />
            </button>
          </div>
        )}

        {importStatus && (
          <div className="library-status-banner" role="status" aria-live="polite">
            <span>{importStatus}</span>
          </div>
        )}

        {pendingDuplicate && (
          <div className="library-duplicate-banner" role="status">
            <span>
              &ldquo;{pendingDuplicate.existing.fileName}&rdquo; is already in your library.
            </span>
            <div className="library-duplicate-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const id = pendingDuplicate.existing.id;
                  setPendingDuplicate(null);
                  onOpenBook(id);
                }}
              >
                Open existing
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const file = pendingDuplicate.file;
                  setPendingDuplicate(null);
                  void commitImport(file).then(async (rec) => {
                    if (rec) {
                      setBooks(await listBooks());
                      onOpenBook(rec.id);
                    }
                  });
                }}
              >
                Add copy
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setPendingDuplicate(null)}
              >
                Cancel
              </button>
            </div>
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
            aria-label="Add your first book"
          >
            <div className="drop-zone-icon">
              <IconUpload />
            </div>
            <h2 className="drop-zone-heading">Drop a PDF or EPUB to begin.</h2>
            <p className="drop-zone-note">
              Books stay stored locally in your browser. Nothing is uploaded to a server.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={triggerPicker}
              disabled={Boolean(importStatus)}
            >
              {importStatus ? "Opening..." : "Choose files"}
            </button>
          </section>
        )}

        {!loadingLibrary && books.length > 0 && (
          <>
            <div className="library-controls">
              <div className="library-search-wrap">
                <label htmlFor="library-search" className="sr-only">
                  Filter books by title or shelf
                </label>
                <input
                  id="library-search"
                  type="search"
                  className="library-search-input"
                  placeholder="Filter books..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="library-sort-wrap">
                <label htmlFor="library-sort" className="library-sort-label">
                  Sort by
                </label>
                <select
                  id="library-sort"
                  className="library-sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as LibrarySort)}
                >
                  <option value="recent">Recently opened</option>
                  <option value="title">Title (A to Z)</option>
                  <option value="progress">Progress</option>
                </select>
              </div>

              <div className="library-backup-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => void handleExportBackup()}
                >
                  <IconDownload />
                  <span>Export backup</span>
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => backupInputRef.current?.click()}
                >
                  <span>Import backup</span>
                </button>
              </div>
            </div>

            {shelves.length > 0 && (
              <div className="library-shelves" role="group" aria-label="Filter by shelf">
                <button
                  type="button"
                  className={`shelf-pill${activeShelf === "ALL" ? " shelf-pill--active" : ""}`}
                  aria-pressed={activeShelf === "ALL"}
                  onClick={() => setActiveShelf("ALL")}
                >
                  All
                </button>
                {shelves.map((shelf) => (
                  <button
                    key={shelf}
                    type="button"
                    className={`shelf-pill${
                      activeShelf === shelf ? " shelf-pill--active" : ""
                    }`}
                    aria-pressed={activeShelf === shelf}
                    onClick={() => setActiveShelf(shelf)}
                  >
                    {shelf}
                  </button>
                ))}
              </div>
            )}

            {visibleBooks.length === 0 ? (
              <div className="library-filtered-empty">
                <p>No books match the current filter.</p>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setSearchQuery("");
                    setActiveShelf("ALL");
                  }}
                >
                  Clear filter
                </button>
              </div>
            ) : (
              <section className="book-grid" aria-label="Your books">
                {visibleBooks.map((book) => {
                  const progressPct = Math.round(getProgressRatio(book) * 100);
                  const isConfirming = confirmDeleteId === book.id;
                  const isEditing = editingId === book.id;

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
                          <div className="book-format-row">
                            <span>{book.format.toUpperCase()}</span>
                            {book.shelf && (
                              <span className="book-shelf-tag">{book.shelf}</span>
                            )}
                          </div>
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
                        {isEditing ? (
                          <form
                            className="book-rename-form"
                            onSubmit={(e) => void handleEditSubmit(e, book.id)}
                          >
                            <label
                              htmlFor={`rename-input-${book.id}`}
                              className="sr-only"
                            >
                              Title for {book.title}
                            </label>
                            <input
                              id={`rename-input-${book.id}`}
                              type="text"
                              className="book-rename-input"
                              placeholder="Book title"
                              value={editTitleValue}
                              autoFocus
                              onChange={(e) => setEditTitleValue(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") {
                                  setEditingId(null);
                                }
                              }}
                            />
                            <label
                              htmlFor={`shelf-input-${book.id}`}
                              className="sr-only"
                            >
                              Shelf for {book.title}
                            </label>
                            <input
                              id={`shelf-input-${book.id}`}
                              type="text"
                              className="book-rename-input"
                              placeholder="Shelf (optional)"
                              list="folio-shelf-suggestions"
                              value={editShelfValue}
                              onChange={(e) => setEditShelfValue(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") {
                                  setEditingId(null);
                                }
                              }}
                            />
                            <div className="book-confirm-group">
                              <button type="submit" className="book-confirm-btn">
                                Save
                              </button>
                              <button
                                type="button"
                                className="book-confirm-btn"
                                onClick={() => setEditingId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </form>
                        ) : isConfirming ? (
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
                          <div className="book-card-actions">
                            <button
                              type="button"
                              className="book-action-btn"
                              aria-label={`Edit ${book.title}`}
                              onClick={() => {
                                setConfirmDeleteId(null);
                                setEditingId(book.id);
                                setEditTitleValue(book.title);
                                setEditShelfValue(book.shelf);
                              }}
                            >
                              <IconEdit />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              className="book-remove-btn"
                              aria-label={`Remove ${book.title}`}
                              onClick={() => {
                                setEditingId(null);
                                setConfirmDeleteId(book.id);
                              }}
                            >
                              <IconTrash />
                              <span>Remove</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </section>
            )}

            <datalist id="folio-shelf-suggestions">
              {shelves.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </>
        )}
      </main>

      {isDragging && books.length > 0 && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-overlay-card">Drop PDF or EPUB files to add</div>
        </div>
      )}

      {pendingPassword && (
        <div className="modal-backdrop" onClick={() => setPendingPassword(null)}>
          <div
            className="shortcuts-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Enter PDF password"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="toc-header">
              <h2 className="toc-title">Password required</h2>
              <button
                type="button"
                className="toolbar-btn"
                aria-label="Cancel password entry"
                onClick={() => setPendingPassword(null)}
              >
                <IconClose />
              </button>
            </div>
            <div className="shortcuts-body">
              <form
                className="reader-password-form"
                onSubmit={(e) => void handlePasswordUnlock(e)}
              >
                <p>
                  Enter the password for <strong>{pendingPassword.file.name}</strong>.
                </p>
                <label htmlFor="library-pdf-password" className="sr-only">
                  PDF password
                </label>
                <input
                  id="library-pdf-password"
                  type="password"
                  className="reader-password-input"
                  placeholder="Enter password..."
                  value={passwordDraft}
                  autoFocus
                  onChange={(e) => setPasswordDraft(e.target.value)}
                />
                {pendingPassword.error && (
                  <p className="reader-password-error" role="alert">
                    {pendingPassword.error}
                  </p>
                )}
                <div className="reader-password-actions">
                  <button type="submit" className="btn btn-primary">
                    Unlock and open
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setPendingPassword(null)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
