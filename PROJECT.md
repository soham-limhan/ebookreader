Build a minimalist, web-based ebook reader for desktop/laptop browsers, for personal use.

## Core behavior
1. User uploads a PDF (drag-and-drop or file picker). Everything happens client-side; no backend, no uploads to any server.
2. The PDF opens as a realistic book: a two-page spread on desktop (single page on narrow screens), with the cover shown alone on the first view.
3. Turning a page must feel physical: a curl/flip animation with the page bending, a soft shadow cast across the page, and a subtle paper-like easing. Support:
   - Click or drag the page corner/edge to flip
   - Right/Left arrow keys and Space / Shift+Space
   - Optional trackpad swipe
4. Remember the library and progress: store uploaded books (as blobs) and last-read page in IndexedDB so reopening the app resumes where the user left off.

## Tech stack
- React + Vite + TypeScript
- pdfjs-dist for rendering PDF pages to canvas
- page-flip (StPageFlip) for the page-turn effect
- idb (or Dexie) for IndexedDB
- Plain CSS (CSS variables), no heavy UI framework

## Rendering details
- Render pages lazily: only render the current spread plus 2–3 pages ahead/behind, and free canvases that are far away so large PDFs (500+ pages) don't freeze the browser.
- Render at devicePixelRatio for crisp text. Re-render on window resize with debouncing.
- Show a subtle skeleton/blank paper placeholder while a page renders.
- Handle errors gracefully (corrupt or password-protected PDF → friendly message).

## UI / Design (minimalistic)
- Clean, distraction-free. The book is the hero, centered on a calm background.
- Palette: warm off-white (#f5f1e8-ish) background in light mode, deep charcoal in dark mode; one muted accent color. Toggle between light / dark / sepia.
- Typography: a single clean sans-serif (Inter) for UI.
- UI chrome stays hidden until needed: a slim toolbar fades in on mouse movement and fades out after ~2s of inactivity. Toolbar contains: back to library, page indicator ("42 / 310"), jump-to-page input, zoom in/out, theme toggle, fullscreen.
- A thin reading-progress line at the bottom edge.
- Library view: simple grid of book cards (first page as cover thumbnail, title from filename, small progress bar). Empty state is just a large, tasteful drop zone saying "Drop a PDF to begin."
- Subtle book realism only: soft page shadow, faint center spine gradient, slight paper texture. No skeuomorphic clutter.
- Use smooth, restrained transitions (150–250ms).

## Extras (keep simple)
- Table of contents sidebar if the PDF has an outline (pdf.js getOutline), toggled with a key.
- Keyboard shortcuts: F fullscreen, T theme, G go to page, Esc close panels.
- Remember theme and zoom preferences in localStorage.

## Project structure & deliverables
- Clean folder structure (components/, hooks/, lib/pdf.ts, lib/db.ts, styles/).
- Set up the pdf.js worker correctly for Vite.
- README with setup/run instructions (`npm install && npm run dev`).
- After building, run it, test with a sample multi-page PDF, and fix any issues with the flip animation, page sizing, or blurry text before finishing.

Keep the code readable and commented where non-obvious. Prioritize smoothness of page turning and minimal visual design over adding features.