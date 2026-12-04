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
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<FolioDB>> | null = null;

function getDb(): Promise<IDBPDatabase<FolioDB>> {
  if (!dbPromise) {
    dbPromise = openDB<FolioDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("books")) {
          const store = db.createObjectStore("books", { keyPath: "id" });
          store.createIndex("by-lastOpenedAt", "lastOpenedAt");
        }
      },
    });
  }
  return dbPromise;
}

function toSummary(record: BookRecord): BookSummary {
  const { fileBlob: _blob, ...summary } = record;
  return summary;
}

export async function listBooks(): Promise<BookSummary[]> {
  const db = await getDb();
  const records = await db.getAllFromIndex("books", "by-lastOpenedAt");
  return records.map(toSummary).reverse();
}

export async function getBook(id: string): Promise<BookRecord | undefined> {
  const db = await getDb();
  return db.get("books", id);
}

export async function saveBook(record: BookRecord): Promise<void> {
  const db = await getDb();
  await db.put("books", record);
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

export async function deleteBook(id: string): Promise<void> {
  const db = await getDb();
  await db.delete("books", id);
}
