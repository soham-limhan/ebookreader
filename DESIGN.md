# Folio Design Direction

Reading this as: personal web-based PDF ebook reader for focused desktop and responsive reading, in a warm archival paper-and-ink minimalist style, dial ENERGY 1 / RHYTHM 2 / MOTION 2.

## Dials

- **ENERGY 1 (Calm):** The book spread is the sole focal point. UI chrome recedes so pages feel quiet and legible.
- **RHYTHM 2 (Balanced):** The library pairs a compact header shelf with either an empty drop folio or a responsive book grid; the reader transitions to an uncluttered stage with a floating toolbar and hairline bottom progress bar.
- **MOTION 2 (Balanced):** Physical page-curl physics (StPageFlip) provide tactile reading feedback, paired with restrained 180ms toolbar fades and drawer slides that stop under `prefers-reduced-motion: reduce`.

## Levers

- **Focal point:** In the library, the empty drop folio or the book cover thumbnails carry visual weight; in the reader, the open book spread holds center stage.
- **Deliberate accent:** Terracotta bookmark ink (`#7d3a20` light, `#75361b` sepia, `#d98a5f` dark) marks primary upload actions, active reading progress, and keyboard focus rings.
- **Identity motif:** Warm archival paper surfaces, crisp book corners (`2px`), and a subtle spine crease gradient on two-page spreads.

## Written Purpose Notes (R-31)

- **Color palette (R-01, R-29):** Light (`#f5f1e8`), Sepia (`#eadec7`), and Dark (`#161615`) keep glare low during extended reading while terracotta accent marks active reading state and primary controls; all text pairings verify above 4.5:1 WCAG AA.
- **Typography (R-06):** Bundled `@fontsource/inter` renders UI labels, page counters, and library titles cleanly without competing with the serif or display type inside PDF books.
- **Glassmorphism (R-10):** `backdrop-filter: blur(10px)` is applied solely to the floating reader toolbar so underlying book margins stay softly legible without distracting edges.
- **Shadows (R-12):** Shadows appear only to lift the open book spread off the desk and separate the floating reader toolbar and TOC drawer from the page surface.
- **Border radius (R-11):** Book pages and cover thumbnails use crisp `2px` outer corners like physical paper, controls use `6px`, and floating panels use `8px`.
- **Icons (R-04):** Custom minimal line glyphs (book, arrow, zoom, theme swatch, contents, fullscreen, upload, remove) match bookbinding geometry and carry `aria-hidden="true"` inside labeled controls.
- **Animations (R-19):** Page-turn curl physics reflect physical book turning; 180ms opacity/transform transitions keep toolbar auto-hide smooth without jarring jumps.
