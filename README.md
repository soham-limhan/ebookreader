# Folio PDF & EPUB Reader

A client-side, web-based PDF and EPUB ebook reader built with React, Vite, TypeScript, pdf.js, JSZip, StPageFlip, and IndexedDB. Uploaded books stay in your browser with no backend or network upload.

## Setup and Run

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. To build for production:

```bash
npm run build
npm run preview
```

## Deploying to GitHub Pages

The repository includes `.github/workflows/deploy.yml` and relative asset paths (`base: "./"` in `vite.config.ts`):

1. Push your code to the `main` branch on GitHub.
2. In your GitHub repository, open **Settings > Pages** and set **Source** to **GitHub Actions**.
3. The workflow builds `dist/` and publishes the site to `https://<username>.github.io/<repo-name>/`.

## Features

- **PDF and EPUB support:** Open both `.pdf` and `.epub` files in the same realistic page-flip book reader, with multi-file drag-and-drop and password prompt support for protected PDFs.
- **Local library, shelves, and backups:** Stores books, reading progress, bookmarks, highlights, notes, shelves, and real reading pace in IndexedDB (`v3`), with JSON backup export/import.
- **Library management:** Search by title or shelf, filter by custom shelves, sort by recent, title, or progress, edit titles and shelves inline, and detect duplicate files before importing copies.
- **Two-page spread and single-page modes:** Shows the cover alone on first view (optional), a two-page spread with a center spine gradient on wider screens, and a single page on narrow viewports or when toggled in View options.
- **Physical page turning and optional cues:** Click or drag page corners, use `ArrowLeft` / `ArrowRight` or `Space` / `Shift+Space`, swipe horizontally on a trackpad, pick flip speed (`Classic`, `Crisp`, `Instant`), and toggle optional synthesized paper-turn audio.
- **Text selection, highlights, and notes:** Toggle Select mode (`H`) to select and copy text or save Amber, Sage, and Terracotta highlights, write margin notes per page, and export annotations as Markdown.
- **In-book search, links, and thumbnails:** Search across all pages (`/` or `Ctrl+F`), follow internal PDF page cross-references or external links, and browse miniature page thumbnails (`P`).
- **Lazy high-DPI rendering and margin trim:** Renders only the active spread and nearby pages at `devicePixelRatio`, revoking off-window bitmaps, with an optional margin-trim toggle for wide-bordered PDFs.
- **Themes and page tinting:** Switch between Light, Sepia, and Dark themes, and optionally tint PDF pages to match Sepia or Dark mode.

## Keyboard Shortcuts

- `ArrowRight` / `Space`: Next page
- `ArrowLeft` / `Shift+Space`: Previous page
- `G`: Focus the jump-to-page input
- `C`: Toggle the contents, bookmarks, and notes drawer
- `B`: Bookmark or unbookmark the current page
- `H`: Toggle text selection and highlighting mode
- `P`: Open the page thumbnails grid
- `/` or `Ctrl+F`: Search inside the current book
- `0`: Reset zoom to 100%
- `T`: Cycle between Light, Sepia, and Dark themes
- `F`: Toggle fullscreen
- `?`: Open the keyboard shortcuts dialog
- `Esc`: Close open drawers, menus, or dialogs
