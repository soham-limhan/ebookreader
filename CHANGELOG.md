# Changelog

All notable changes to this project are documented in this file.

## [0.3.2] - 2026-12-14

### Changed
- Added `viewport-fit=cover` in `index.html` and `env(safe-area-inset-*)` spacing across Library and Reader layouts for notched phones and iPads.
- Updated `useBookLayout.ts` to switch automatically to single-page portrait view on tall portrait iPads/tablets and short phone landscape screens, while keeping two-page spreads on landscape tablets and desktops.
- Synced EPUB font size (`--epub-font-size`) between `paginateEpub` and `.epub-page-content` so text never clips at smaller mobile page sizes.
- Hid the Fullscreen button when `document.fullscreenEnabled` is false (such as iPhone Safari), added `touch-action: manipulation`, and tuned tablet/phone toolbar spacing and 2-column mobile library grid.

## [0.3.1] - 2026-12-14

### Added
- Configured relative asset base (`base: "./"` in `vite.config.ts`) for subpath hosting on GitHub Pages.
- Added `.github/workflows/deploy.yml` (with `enablement: true` on `configure-pages`) to build and deploy `dist/` to GitHub Pages on pushes to `main`.
- Added `.gitignore` (`node_modules/`, `dist/`, `*.local`, `.DS_Store`) and GitHub Pages deployment steps in `README.md`.

## [0.3.0] - 2026-12-04

### Added
- Added client-side `.epub` unpacking, sanitization, TOC extraction, search, and dynamic page-size pagination (`jszip`, `src/lib/epub.ts`).
- Added multi-file PDF/EPUB import queue and inline password unlock dialog for encrypted PDFs in `src/components/LibraryView.tsx` and `src/components/ReaderView.tsx`.
- Added selectable `pdf.js` `TextLayer` (`H` shortcut), Amber/Sage/Terracotta text highlights, copy-to-clipboard selection bar, per-page margin notes, and Markdown annotation export (`src/components/TocSidebar.tsx`, `src/components/ReaderView.tsx`).
- Added lazy thumbnail scrubber grid (`src/components/PageGridModal.tsx`, `P` shortcut) for both PDF and EPUB books.
- Added whitespace margin trimming (`trimMargins`), configurable flip speeds (`classic`, `crisp`, `instant`), and optional Web Audio paper-turn sound (`src/lib/sound.ts`).
- Added real local reading pace tracking (`readingTimeMs`, `pagesReadCount`), custom library shelves/tags, and JSON backup export/import (`src/lib/db.ts` schema `v3`).
- Widened `.reader-toolbar` max-width (`src/styles/reader.css`) so all reader controls stay on a single row at desktop widths.

## [0.2.1] - 2026-12-04

### Fixed
- Measured the floating reader toolbar height in `ReaderView.tsx` and reserved matching top clearance on `.reader-stage` and in `useBookLayout.ts` so the toolbar never overlaps the top edge of book pages on desktop or mobile.

## [0.2.0] - 2026-12-04

### Added
- Upgraded IndexedDB schema (`v2` in `src/lib/db.ts`) to store per-book `bookmarks`, support inline book renaming (`renameBook`), bookmark toggling (`toggleBookBookmark`), and duplicate detection (`findDuplicateBook`).
- Added persisted preferences in `src/lib/preferences.ts` for page tinting, spread layout mode (`auto`, `spread`, `single`), standalone cover toggle, and library sort order.
- Added in-book text search (`searchPdfDocument`) and PDF link annotation extraction (`getPageLinks`) in `src/lib/pdf.ts`.
- Built `src/components/SearchPanel.tsx` (`/` and `Ctrl+F`), `src/components/ShortcutsModal.tsx` (`?`), and added Bookmarks tab management to `src/components/TocSidebar.tsx`.
- Added bookmark toggle (`B`), zoom reset (`0`, toolbar `100%` button, double-click stage), clickable PDF internal/external link overlays, and a View options popover (`Page layout`, `Standalone cover`, `Tint pages to theme`, `Keyboard shortcuts`) in `src/components/ReaderView.tsx`.
- Added library search filter, sort selector, inline card rename, and duplicate PDF detection banner in `src/components/LibraryView.tsx`.

## [0.1.0] - 2026-12-04

### Added
- Initialized Vite + React + TypeScript configuration (`package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`).
- Recorded visual direction, dials, and design rationales in `DESIGN.md`.
- Added WCAG AA-verified theme tokens (`light`, `sepia`, `dark`) and base accessible styles in `src/styles/tokens.css` and `src/styles/base.css`, plus bundled `@fontsource/inter`.
- Implemented IndexedDB library and reading-progress persistence (`src/lib/db.ts`) and `localStorage` theme/zoom preferences (`src/lib/preferences.ts`).
- Implemented pdf.js document loading, friendly password/corrupt PDF error mapping, cover thumbnail rendering, outline extraction, and lazy DPR-aware page image rendering (`src/lib/pdf.ts`).
- Added TypeScript module declarations for `page-flip` (`src/types/page-flip.d.ts`), Vite client asset imports (`src/vite-env.d.ts`), and shared domain types (`src/types.ts`).
- Built `useTheme` (`src/hooks/useTheme.ts`) and `useBookLayout` (`src/hooks/useBookLayout.ts`) with debounced `ResizeObserver` sizing.
- Built custom geometric SVG icons (`src/components/Icons.tsx`), table-of-contents drawer (`src/components/TocSidebar.tsx`), book reader (`src/components/ReaderView.tsx`), and library view (`src/components/LibraryView.tsx`) with styles in `src/styles/library.css` and `src/styles/reader.css`.
- Wired root session resume and view switching in `src/App.tsx` and `src/main.tsx`.
- Added `README.md` with setup, features, and keyboard shortcut documentation.

### Fixed
- Set explicit `width: 100%; height: 100%` on `.stf__parent` inside `.book-mount` (`src/styles/reader.css`) so StPageFlip computes exact vertical centering without clipping the top half of pages.
- Focused and selected the jump-to-page input synchronously on the `G` shortcut (`src/components/ReaderView.tsx`) so immediate typing never misses keystrokes.
- Added an inline SVG favicon in `index.html` to eliminate browser `/favicon.ico` 404 console errors.
