import { useCallback, useEffect, useState } from "react";
import { loadTheme, saveTheme } from "../lib/preferences";
import type { ThemeMode } from "../types";

const THEME_ORDER: readonly ThemeMode[] = ["light", "sepia", "dark"];

export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    saveTheme(theme);
  }, [theme]);

  const cycleTheme = useCallback(() => {
    setTheme((prev) => {
      const idx = THEME_ORDER.indexOf(prev);
      return THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    });
  }, []);

  return { theme, setTheme, cycleTheme };
}
