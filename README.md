# Folio PDF Reader

A client-side, web-based PDF ebook reader built with React, Vite, TypeScript, pdf.js, StPageFlip, and IndexedDB. Uploaded PDFs stay in your browser with no backend or network upload.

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

## Features

- **Local library and resume:** Stores uploaded PDFs, last-read page positions, and bookmarks in IndexedDB, plus theme, zoom, spread, cover, tint, and sort preferences in `localStorage`.
- **Library search, sort, rename, and duplicate check:** Filter books by title, sort by recent, title, or progress, rename entries inline, and detect duplicate filenames/sizes before adding copies.
- **Two-page spread and single-page modes:** Shows the cover alone on first view (optional), a two-page spread with a center spine gradient on wider screens, and a single page on narrow viewports or when toggled in View options.
- **Physical page turning:** Click or drag page corners, use `ArrowLeft` / `ArrowRight` or `Space` / `Shift+Space`, or swipe horizontally on a trackpad.
- **In-book search and clickable PDF links:** Search across all pages with snippet previews and follow internal page cross-references or external links inside PDFs.
- **Lazy high-DPI rendering:** Renders only the active spread and nearby pages at `devicePixelRatio`, revoking off-window page bitmaps to keep large PDFs responsive.
- **Themes and page tinting:** Switch between Light, Sepia, and Dark themes, and optionally tint white PDF pages to match Sepia or Dark mode.
- **Contents and bookmarks:** Browse the PDF outline and saved page bookmarks in one drawer.

## Keyboard Shortcuts

- `ArrowRight` / `Space`: Next page
- `ArrowLeft` / `Shift+Space`: Previous page
- `G`: Focus the jump-to-page input
- `C`: Toggle the contents and bookmarks drawer
- `B`: Bookmark or unbookmark the current page
- `/` or `Ctrl+F`: Search inside the current book
- `0`: Reset zoom to 100%
- `T`: Cycle between Light, Sepia, and Dark themes
- `F`: Toggle fullscreen
- `?`: Open the keyboard shortcuts dialog
- `Esc`: Close open drawers, menus, or dialogs
