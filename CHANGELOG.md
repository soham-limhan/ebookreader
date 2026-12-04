# Changelog

All notable changes to this project are documented in this file.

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
