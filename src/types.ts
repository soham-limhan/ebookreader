export type ThemeMode = "light" | "sepia" | "dark";
export type SpreadMode = "auto" | "spread" | "single";
export type LibrarySort = "recent" | "title" | "progress";
export type FlipSpeed = "classic" | "crisp" | "instant";
export type BookFormat = "pdf" | "epub";
export type HighlightColor = "amber" | "sage" | "terracotta";

export interface HighlightRect {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

export interface BookHighlight {
  id: string;
  pageNumber: number;
  text: string;
  color: HighlightColor;
  note?: string;
  rects: HighlightRect[];
  createdAt: number;
}

export interface BookNote {
  id: string;
  pageNumber: number;
  body: string;
  createdAt: number;
}

export interface BookRecord {
  id: string;
  format: BookFormat;
  title: string;
  fileName: string;
  fileSize: number;
  pageCount: number;
  currentPage: number;
  bookmarks: number[];
  highlights: BookHighlight[];
  notes: BookNote[];
  shelf: string;
  readingTimeMs: number;
  pagesReadCount: number;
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

export type PdfErrorKind =
  | "password-required"
  | "password-incorrect"
  | "corrupt"
  | "invalid-type"
  | "unknown";

export class PdfLoadError extends Error {
  readonly kind: PdfErrorKind;

  constructor(kind: PdfErrorKind, message: string) {
    super(message);
    this.name = "PdfLoadError";
    this.kind = kind;
  }
}
