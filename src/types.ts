export type ThemeMode = "light" | "sepia" | "dark";
export type SpreadMode = "auto" | "spread" | "single";
export type LibrarySort = "recent" | "title" | "progress";

export interface BookRecord {
  id: string;
  title: string;
  fileName: string;
  fileSize: number;
  pageCount: number;
  currentPage: number;
  bookmarks: number[];
  coverDataUrl: string | null;
  addedAt: number;
  lastOpenedAt: number;
  fileBlob: Blob;
}

export type BookSummary = Omit<BookRecord, "fileBlob">;

export interface OutlineNode {
  title: string;
  pageNumber: number | null;
  items: OutlineNode[];
}

export interface PageLinkAnnotation {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  destPage: number | null;
  url: string | null;
}

export interface SearchResult {
  pageNumber: number;
  snippet: string;
  matchCount: number;
}

export type PdfErrorKind = "password" | "corrupt" | "invalid-type" | "unknown";

export class PdfLoadError extends Error {
  readonly kind: PdfErrorKind;

  constructor(kind: PdfErrorKind, message: string) {
    super(message);
    this.name = "PdfLoadError";
    this.kind = kind;
  }
}
