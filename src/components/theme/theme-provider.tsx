"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

export type GuardiansTheme = "dark" | "light";

const STORAGE_KEY = "guardians-theme";

interface ThemeContextValue {
  theme: GuardiansTheme;
  mounted: boolean;
  setTheme: (next: GuardiansTheme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "dark",
  mounted: false,
  setTheme: () => undefined,
  toggleTheme: () => undefined,
});

function applyThemeToDocument(theme: GuardiansTheme) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<GuardiansTheme>("dark");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    const initial: GuardiansTheme = saved === "light" ? "light" : "dark";
    setThemeState(initial);
    applyThemeToDocument(initial);
    setMounted(true);

    function handleStorage(event: StorageEvent) {
      if (event.key !== STORAGE_KEY) return;
      const synced: GuardiansTheme = event.newValue === "light" ? "light" : "dark";
      setThemeState(synced);
      applyThemeToDocument(synced);
    }

    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const setTheme = useCallback((next: GuardiansTheme) => {
    setThemeState(next);
    applyThemeToDocument(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage quota / private-mode restrictions.
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: GuardiansTheme = prev === "dark" ? "light" : "dark";
      applyThemeToDocument(next);
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // Ignore storage quota / private-mode restrictions.
      }
      return next;
    });
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, mounted, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
