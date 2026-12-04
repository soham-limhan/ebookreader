import { useEffect, useState } from "react";
import { LibraryView } from "./components/LibraryView";
import { ReaderView } from "./components/ReaderView";
import { useTheme } from "./hooks/useTheme";
import { listBooks } from "./lib/db";

const LAST_BOOK_KEY = "folio.lastBookId";

export function App() {
  const { theme, cycleTheme } = useTheme();
  const [activeBookId, setActiveBookId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_BOOK_KEY);
    } catch {
      return null;
    }
  });

  // Validate saved book still exists in IndexedDB on first load.
  useEffect(() => {
    if (!activeBookId) return;
    let active = true;
    (async () => {
      try {
        const books = await listBooks();
        if (!active) return;
        const exists = books.some((b) => b.id === activeBookId);
        if (!exists) {
          setActiveBookId(null);
          localStorage.removeItem(LAST_BOOK_KEY);
        }
      } catch {
        // Leave state alone if storage probe fails.
      }
    })();
    return () => {
      active = false;
    };
  }, [activeBookId]);

  const openBook = (bookId: string) => {
    try {
      localStorage.setItem(LAST_BOOK_KEY, bookId);
    } catch {
      // Ignore storage write errors.
    }
    setActiveBookId(bookId);
  };

  const backToLibrary = () => {
    try {
      localStorage.removeItem(LAST_BOOK_KEY);
    } catch {
      // Ignore storage write errors.
    }
    setActiveBookId(null);
  };

  if (activeBookId) {
    return (
      <ReaderView
        bookId={activeBookId}
        theme={theme}
        onCycleTheme={cycleTheme}
        onBackToLibrary={backToLibrary}
      />
    );
  }

  return (
    <LibraryView
      theme={theme}
      onCycleTheme={cycleTheme}
      onOpenBook={openBook}
    />
  );
}

export default App;
