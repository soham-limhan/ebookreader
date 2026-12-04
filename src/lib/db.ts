import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { BookRecord, BookSummary } from "../types";

interface FolioDB extends DBSchema {
  books: {
    key: string;
    value: BookRecord;
    indexes: {
      "by-lastOpenedAt": number;
    };
  };
}

const DB_NAME = "folio-ebook-reader";
const DB_VERSION = 2;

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
  return {
    ...record,
    bookmarks: Array.isArray(record.bookmarks) ? record.bookmarks : [],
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
): Promise<void> {
  const db = await getDb();
  const tx = db.transaction("books", "readwrite");
  const existing = await tx.store.get(id);
  if (existing) {
    existing.currentPage = Math.max(1, Math.min(existing.pageCount, currentPage));
    existing.lastOpenedAt = Date.now();
    await tx.store.put(existing);
  }
  await tx.done;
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
    const current = Array.isArray(existing.bookmarks) ? existing.bookmarks : [];
    if (current.includes(pageNumber)) {
      nextBookmarks = current.filter((p) => p !== pageNumber);
    } else {
      nextBookmarks = [...current, pageNumber].sort((a, b) => a - b);
    }
    existing.bookmarks = nextBookmarks;
    await tx.store.put(existing);
  }
  await tx.done;
  return nextBookmarks;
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

export async function deleteBook(id: string): Promise<void> {
  const db = await getDb();
  await db.delete("books", id);
}
