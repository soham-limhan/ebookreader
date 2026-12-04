import type { LibrarySort, SpreadMode, ThemeMode } from "../types";

const THEME_KEY = "folio.theme";
const ZOOM_KEY = "folio.zoom";
const TINT_KEY = "folio.pageTint";
const SPREAD_KEY = "folio.spreadMode";
const COVER_KEY = "folio.showCover";
const SORT_KEY = "folio.librarySort";

const VALID_THEMES: readonly ThemeMode[] = ["light", "sepia", "dark"];
const VALID_SPREADS: readonly SpreadMode[] = ["auto", "spread", "single"];
const VALID_SORTS: readonly LibrarySort[] = ["recent", "title", "progress"];

export const MIN_ZOOM = 0.75;
export const MAX_ZOOM = 2.0;
export const ZOOM_STEP = 0.15;

export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

export function loadTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw && VALID_THEMES.includes(raw as ThemeMode)) {
      return raw as ThemeMode;
    }
  } catch {
    // Storage access can fail under strict privacy settings.
  }
  return "light";
}

export function saveTheme(theme: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore storage write errors in restricted contexts.
  }
}

export function loadZoom(): number {
  try {
    const raw = localStorage.getItem(ZOOM_KEY);
    if (raw !== null) {
      return clampZoom(Number.parseFloat(raw));
    }
  } catch {
    // Ignore storage read errors.
  }
  return 1;
}

export function saveZoom(zoom: number): void {
  try {
    localStorage.setItem(ZOOM_KEY, String(clampZoom(zoom)));
  } catch {
    // Ignore storage write errors.
  }
}

export function loadPageTint(): boolean {
  try {
    return localStorage.getItem(TINT_KEY) === "true";
  } catch {
    return false;
  }
}

export function savePageTint(enabled: boolean): void {
  try {
    localStorage.setItem(TINT_KEY, String(enabled));
  } catch {
    // Ignore storage write errors.
  }
}

export function loadSpreadMode(): SpreadMode {
  try {
    const raw = localStorage.getItem(SPREAD_KEY);
    if (raw && VALID_SPREADS.includes(raw as SpreadMode)) {
      return raw as SpreadMode;
    }
  } catch {
    // Ignore storage read errors.
  }
  return "auto";
}

export function saveSpreadMode(mode: SpreadMode): void {
  try {
    localStorage.setItem(SPREAD_KEY, mode);
  } catch {
    // Ignore storage write errors.
  }
}

export function loadShowCover(): boolean {
  try {
    const raw = localStorage.getItem(COVER_KEY);
    return raw === null ? true : raw !== "false";
  } catch {
    return true;
  }
}

export function saveShowCover(show: boolean): void {
  try {
    localStorage.setItem(COVER_KEY, String(show));
  } catch {
    // Ignore storage write errors.
  }
}

export function loadLibrarySort(): LibrarySort {
  try {
    const raw = localStorage.getItem(SORT_KEY);
    if (raw && VALID_SORTS.includes(raw as LibrarySort)) {
      return raw as LibrarySort;
    }
  } catch {
    // Ignore storage read errors.
  }
  return "recent";
}

export function saveLibrarySort(sort: LibrarySort): void {
  try {
    localStorage.setItem(SORT_KEY, sort);
  } catch {
    // Ignore storage write errors.
  }
}
