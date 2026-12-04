import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type {
  BookHighlight,
  BookNote,
  BookRecord,
  BookSummary,
} from "../types";

interface FolioDB extends DBSchema {
  books: {
    key: string;
    value: BookRecord;
    indexes: {
      "by-lastOpenedAt": number;
    };
  };
}

export interface LibraryBackupItem {
  fileName: string;
  fileSize: number;
  title: string;
  currentPage: number;
  bookmarks: number[];
  highlights: BookHighlight[];
  notes: BookNote[];
  shelf: string;
  readingTimeMs: number;
  pagesReadCount: number;
}

export interface LibraryBackupPayload {
  version: 1;
  exportedAt: string;
  books: LibraryBackupItem[];
}

const DB_NAME = "folio-ebook-reader";
const DB_VERSION = 3;

let dbPromise: Promise<IDBPDatabase<FolioDB>> | null = null;

function getDb(): Promise<IDBPDatabase<FolioDB>> {
  if (!dbPromise) {
    dbPromise = openDB<FolioDB>(DB_NAME, DB_VERSION, {
      upgrade(db, _oldVersion, _newVersion, tx) {
        if (!db.objectStoreNames.contains("books")) {
          const store = db.createObjectStore("books", { keyPath: "id" });
          store.createIndex("by-lastOpenedAt", "lastOpenedAt");
          return;
        }
        const store = tx.objectStore("books");
        if (!store.indexNames.contains("by-lastOpenedAt")) {
          store.createIndex("by-lastOpenedAt", "lastOpenedAt");
        }
      },
    });
  }
  return dbPromise;
}

function normalizeRecord(record: BookRecord): BookRecord {
  const inferredFormat =
    record.format === "epub" || record.fileName?.toLowerCase().endsWith(".epub")
      ? "epub"
      : "pdf";

  return {
    ...record,
    format: inferredFormat,
    bookmarks: Array.isArray(record.bookmarks) ? record.bookmarks : [],
    highlights: Array.isArray(record.highlights) ? record.highlights : [],
    notes: Array.isArray(record.notes) ? record.notes : [],
    shelf: typeof record.shelf === "string" ? record.shelf : "",
    readingTimeMs:
      typeof record.readingTimeMs === "number" ? record.readingTimeMs : 0,
    pagesReadCount:
      typeof record.pagesReadCount === "number" ? record.pagesReadCount : 0,
  };
}

function toSummary(record: BookRecord): BookSummary {
  const { fileBlob: _blob, ...rest } = normalizeRecord(record);
  return rest;
}

export async function listBooks(): Promise<BookSummary[]> {
  const db = await getDb();
  const records = await db.getAllFromIndex("books", "by-lastOpenedAt");
  return records.map(toSummary).reverse();
}

export async function getBook(id: string): Promise<BookRecord | undefined> {
  const db = await getDb();
  const record = await db.get("books", id);
  return record ? normalizeRecord(record) : undefined;
}

export async function saveBook(record: BookRecord): Promise<void> {
  const db = await getDb();
  await db.put("books", normalizeRecord(record));
}

export async function findDuplicateBook(
  fileName: string,
  fileSize: number,
): Promise<BookSummary | undefined> {
  const books = await listBooks();
  return books.find((b) => b.fileName === fileName && b.fileSize === fileSize);
}

export async function updateBookProgress(
  id: string,
  currentPage: number,
  pageCountOverride?: number,
): Promise<void> {
  const db = await getDb();
  const tx = db.transaction("books", "readwrite");
  const existing = await tx.store.get(id);
  if (existing) {
    const norm = normalizeRecord(existing);
    if (pageCountOverride && pageCountOverride > 0) {
      norm.pageCount = pageCountOverride;
    }
    norm.currentPage = Math.max(1, Math.min(norm.pageCount, currentPage));
    norm.lastOpenedAt = Date.now();
    await tx.store.put(norm);
  }
  await tx.done;
}

export async function recordReadingPace(
  id: string,
  deltaMs: number,
  deltaPages: number,
): Promise<{ readingTimeMs: number; pagesReadCount: number }> {
  const db = await getDb();
  const tx = db.transaction("books", "readwrite");
  const existing = await tx.store.get(id);
  if (!existing) {
    await tx.done;
    return { readingTimeMs: 0, pagesReadCount: 0 };
  }
  const norm = normalizeRecord(existing);
  norm.readingTimeMs += Math.max(0, deltaMs);
  norm.pagesReadCount += Math.max(0, deltaPages);
  await tx.store.put(norm);
  await tx.done;
  return {
    readingTimeMs: norm.readingTimeMs,
    pagesReadCount: norm.pagesReadCount,
  };
}

export async function toggleBookBookmark(
  id: string,
  pageNumber: number,
): Promise<number[]> {
  const db = await getDb();
  const tx = db.transaction("books", "readwrite");
  const existing = await tx.store.get(id);
  let nextBookmarks: number[] = [];
  if (existing) {
    const norm = normalizeRecord(existing);
    if (norm.bookmarks.includes(pageNumber)) {
      nextBookmarks = norm.bookmarks.filter((p) => p !== pageNumber);
    } else {
      nextBookmarks = [...norm.bookmarks, pageNumber].sort((a, b) => a - b);
    }
    norm.bookmarks = nextBookmarks;
    await tx.store.put(norm);
  }
  await tx.done;
  return nextBookmarks;
}

export async function addBookHighlight(
  id: string,
  highlight: BookHighlight,
): Promise<BookHighlight[]> {
  const db = await getDb();
  const tx = db.transaction("books", "readwrite");
  const existing = await tx.store.get(id);
  if (!existing) {
    await tx.done;
    return [];
  }
  const norm = normalizeRecord(existing);
  norm.highlights = [...norm.highlights, highlight];
  await tx.store.put(norm);
  await tx.done;
  return norm.highlights;
}

export async function deleteBookHighlight(
  id: string,
  highlightId: string,
): Promise<BookHighlight[]> {
  const db = await getDb();
  const tx = db.transaction("books", "readwrite");
  const existing = await tx.store.get(id);
  if (!existing) {
    await tx.done;
    return [];
  }
  const norm = normalizeRecord(existing);
  norm.highlights = norm.highlights.filter((h) => h.id !== highlightId);
  await tx.store.put(norm);
  await tx.done;
  return norm.highlights;
}

export async function addBookNote(
  id: string,
  note: BookNote,
): Promise<BookNote[]> {
  const db = await getDb();
  const tx = db.transaction("books", "readwrite");
  const existing = await tx.store.get(id);
  if (!existing) {
    await tx.done;
    return [];
  }
  const norm = normalizeRecord(existing);
  norm.notes = [...norm.notes, note];
  await tx.store.put(norm);
  await tx.done;
  return norm.notes;
}

export async function deleteBookNote(
  id: string,
  noteId: string,
): Promise<BookNote[]> {
  const db = await getDb();
  const tx = db.transaction("books", "readwrite");
  const existing = await tx.store.get(id);
  if (!existing) {
    await tx.done;
    return [];
  }
  const norm = normalizeRecord(existing);
  norm.notes = norm.notes.filter((n) => n.id !== noteId);
  await tx.store.put(norm);
  await tx.done;
  return norm.notes;
}

export async function renameBook(id: string, title: string): Promise<void> {
  const trimmed = title.trim();
  if (!trimmed) return;
  const db = await getDb();
  const tx = db.transaction("books", "readwrite");
  const existing = await tx.store.get(id);
  if (existing) {
    existing.title = trimmed;
    await tx.store.put(existing);
  }
  await tx.done;
}

export async function setBookShelf(id: string, shelf: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction("books", "readwrite");
  const existing = await tx.store.get(id);
  if (existing) {
    existing.shelf = shelf.trim();
    await tx.store.put(existing);
  }
  await tx.done;
}

export async function deleteBook(id: string): Promise<void> {
  const db = await getDb();
  await db.delete("books", id);
}

export async function exportLibraryBackup(): Promise<LibraryBackupPayload> {
  const books = await listBooks();
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    books: books.map((b) => ({
      fileName: b.fileName,
      fileSize: b.fileSize,
      title: b.title,
      currentPage: b.currentPage,
      bookmarks: b.bookmarks,
      highlights: b.highlights,
      notes: b.notes,
      shelf: b.shelf,
      readingTimeMs: b.readingTimeMs,
      pagesReadCount: b.pagesReadCount,
    })),
  };
}

export async function importLibraryBackup(
  payload: LibraryBackupPayload,
): Promise<number> {
  if (!payload || payload.version !== 1 || !Array.isArray(payload.books)) {
    throw new Error("Invalid Folio backup file format.");
  }

  const db = await getDb();
  const tx = db.transaction("books", "readwrite");
  const all = await tx.store.getAll();
  let updatedCount = 0;

  for (const item of payload.books) {
    const match = all.find(
      (b) => b.fileName === item.fileName && b.fileSize === item.fileSize,
    );
    if (!match) continue;

    const norm = normalizeRecord(match);
    if (typeof item.title === "string" && item.title.trim()) {
      norm.title = item.title.trim();
    }
    if (typeof item.shelf === "string") {
      norm.shelf = item.shelf.trim();
    }
    if (typeof item.currentPage === "number" && item.currentPage >= 1) {
      norm.currentPage = Math.min(norm.pageCount, item.currentPage);
    }
    if (Array.isArray(item.bookmarks)) {
      const merged = new Set([...norm.bookmarks, ...item.bookmarks]);
      norm.bookmarks = [...merged].sort((a, b) => a - b);
    }
    if (Array.isArray(item.highlights)) {
      const existingIds = new Set(norm.highlights.map((h) => h.id));
      for (const h of item.highlights) {
        if (h && typeof h.id === "string" && !existingIds.has(h.id)) {
          norm.highlights.push(h);
        }
      }
    }
    if (Array.isArray(item.notes)) {
      const existingIds = new Set(norm.notes.map((n) => n.id));
      for (const n of item.notes) {
        if (n && typeof n.id === "string" && !existingIds.has(n.id)) {
          norm.notes.push(n);
        }
      }
    }
    if (typeof item.readingTimeMs === "number") {
      norm.readingTimeMs = Math.max(norm.readingTimeMs, item.readingTimeMs);
    }
    if (typeof item.pagesReadCount === "number") {
      norm.pagesReadCount = Math.max(norm.pagesReadCount, item.pagesReadCount);
    }

    await tx.store.put(norm);
    updatedCount += 1;
  }

  await tx.done;
  return updatedCount;
}
