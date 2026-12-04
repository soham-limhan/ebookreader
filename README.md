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

- **Local library and resume:** Stores uploaded PDFs and last-read page positions in IndexedDB, plus theme and zoom preferences in `localStorage`.
- **Two-page spread and single-page mobile layout:** Shows the cover alone on first view, a two-page spread with a center spine gradient on wider screens, and a single page on narrow viewports.
- **Physical page turning:** Click or drag page corners, use `ArrowLeft` / `ArrowRight` or `Space` / `Shift+Space`, or swipe horizontally on a trackpad.
- **Lazy high-DPI rendering:** Renders only the active spread and nearby pages at `devicePixelRatio`, revoking off-window page bitmaps to keep large PDFs responsive.
- **Themes:** Switch between Light, Sepia, and Dark themes.
- **Table of contents:** Opens a chapter sidebar when the PDF provides an outline.

## Keyboard Shortcuts

- `ArrowRight` / `Space`: Next page
- `ArrowLeft` / `Shift+Space`: Previous page
- `G`: Focus the jump-to-page input
- `C`: Toggle the table of contents sidebar (when available)
- `T`: Cycle between Light, Sepia, and Dark themes
- `F`: Toggle fullscreen
- `Esc`: Close open panels or blur the page input
