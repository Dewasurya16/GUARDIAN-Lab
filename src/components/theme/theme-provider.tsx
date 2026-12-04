"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  CONTRAST_STORAGE_KEY,
  TEXTURE_STORAGE_KEY,
  THEME_MATERIAL_META,
  THEME_STORAGE_KEY,
  computeRadialRevealRadius,
  getThemeMetaColor,
  isEditableTargetElement,
  parseThemeContrast,
  parseThemePreference,
  parseThemeTexture,
  resolveThemePreference,
  type GuardiansTheme,
  type ThemeContrast,
  type ThemePreference,
  type ThemeTexture,
  type ThemeTransitionOrigin,
} from "@/components/theme/theme-config";

export type {
  GuardiansTheme,
  ThemeContrast,
  ThemePreference,
  ThemeTexture,
  ThemeTransitionOrigin,
};

interface ThemeContextValue {
  theme: GuardiansTheme;
  preference: ThemePreference;
  contrast: ThemeContrast;
  texture: ThemeTexture;
  mounted: boolean;
  setTheme: (next: GuardiansTheme, origin?: ThemeTransitionOrigin) => void;
  setPreference: (next: ThemePreference, origin?: ThemeTransitionOrigin) => void;
  toggleTheme: (origin?: ThemeTransitionOrigin) => void;
  setContrast: (next: ThemeContrast) => void;
  setTexture: (next: ThemeTexture) => void;
}

interface ThemeToastState {
  title: string;
  subtitle: string;
  resolvedTheme: GuardiansTheme;
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (updateCallback: () => void) => {
    ready: Promise<void>;
    finished: Promise<void>;
  };
};

const ThemeContext = createContext<ThemeContextValue>({
  theme: "light",
  preference: "light",
  contrast: "standard",
  texture: "on",
  mounted: false,
  setTheme: () => undefined,
  setPreference: () => undefined,
  toggleTheme: () => undefined,
  setContrast: () => undefined,
  setTexture: () => undefined,
});

let themeTransitionTimer: number | null = null;

function syncMetaThemeColor(theme: GuardiansTheme) {
  const color = getThemeMetaColor(theme);
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  meta.content = color;
}

function writeDocumentAttributes(
  theme: GuardiansTheme,
  preference: ThemePreference,
  contrast: ThemeContrast,
  texture: ThemeTexture,
) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.themePref = preference;
  root.dataset.contrast = contrast;
  root.dataset.texture = texture;
  root.style.colorScheme = theme;
  syncMetaThemeColor(theme);
}

function applyThemeWithTransition(
  theme: GuardiansTheme,
  preference: ThemePreference,
  contrast: ThemeContrast,
  texture: ThemeTexture,
  animate: boolean,
  origin?: ThemeTransitionOrigin,
) {
  const root = document.documentElement;
  const reducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const doc = document as ViewTransitionDocument;
  const themeChanged = root.dataset.theme !== theme;

  if (
    animate &&
    themeChanged &&
    origin &&
    !reducedMotion &&
    typeof doc.startViewTransition === "function"
  ) {
    const radius = computeRadialRevealRadius(
      origin.x,
      origin.y,
      window.innerWidth,
      window.innerHeight,
    );
    root.style.setProperty("--theme-reveal-x", `${Math.round(origin.x)}px`);
    root.style.setProperty("--theme-reveal-y", `${Math.round(origin.y)}px`);
    root.style.setProperty("--theme-reveal-radius", `${radius}px`);
    root.classList.add("theme-radial-transition");

    try {
      const transition = doc.startViewTransition(() => {
        writeDocumentAttributes(theme, preference, contrast, texture);
      });

      transition.ready
        .then(() => {
          root.animate(
            {
              clipPath: [
                `circle(0px at ${Math.round(origin.x)}px ${Math.round(origin.y)}px)`,
                `circle(${radius}px at ${Math.round(origin.x)}px ${Math.round(origin.y)}px)`,
              ],
            },
            {
              duration: 420,
              easing: "cubic-bezier(0.22, 1, 0.36, 1)",
              pseudoElement: "::view-transition-new(root)",
            },
          );
        })
        .catch(() => undefined);

      transition.finished
        .catch(() => undefined)
        .finally(() => {
          root.classList.remove("theme-radial-transition");
        });
      return;
    } catch {
      root.classList.remove("theme-radial-transition");
    }
  }

  if (animate && !reducedMotion) {
    if (themeTransitionTimer !== null) {
      window.clearTimeout(themeTransitionTimer);
    }
    root.classList.add("theme-transitioning");
    themeTransitionTimer = window.setTimeout(() => {
      root.classList.remove("theme-transitioning");
      themeTransitionTimer = null;
    }, 260);
  }

  writeDocumentAttributes(theme, preference, contrast, texture);
}

function safeStorageSet(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>("light");
  const [theme, setThemeState] = useState<GuardiansTheme>("light");
  const [contrast, setContrastState] = useState<ThemeContrast>("standard");
  const [texture, setTextureState] = useState<ThemeTexture>("on");
  const [mounted, setMounted] = useState(false);
  const [toast, setToast] = useState<ThemeToastState | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const latestRef = useRef({
    theme: "light" as GuardiansTheme,
    preference: "light" as ThemePreference,
    contrast: "standard" as ThemeContrast,
    texture: "on" as ThemeTexture,
  });

  latestRef.current = { theme, preference, contrast, texture };

  const showToast = useCallback(
    (title: string, subtitle: string, resolvedTheme: GuardiansTheme) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToast({ title, subtitle, resolvedTheme });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, 1900);
    },
    [],
  );

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const savedPref = parseThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
    const savedContrast = parseThemeContrast(
      window.localStorage.getItem(CONTRAST_STORAGE_KEY),
    );
    const savedTexture = parseThemeTexture(
      window.localStorage.getItem(TEXTURE_STORAGE_KEY),
    );
    const resolved = resolveThemePreference(savedPref, media.matches);

    setPreferenceState(savedPref);
    setThemeState(resolved);
    setContrastState(savedContrast);
    setTextureState(savedTexture);
    writeDocumentAttributes(resolved, savedPref, savedContrast, savedTexture);
    setMounted(true);

    function handleSystemChange(event: MediaQueryListEvent) {
      const current = latestRef.current;
      if (current.preference !== "system") return;
      const nextResolved: GuardiansTheme = event.matches ? "dark" : "light";
      setThemeState(nextResolved);
      applyThemeWithTransition(
        nextResolved,
        "system",
        current.contrast,
        current.texture,
        true,
      );
    }

    function handleStorage(event: StorageEvent) {
      const current = latestRef.current;
      if (event.key === THEME_STORAGE_KEY) {
        const syncedPref = parseThemePreference(event.newValue);
        const syncedTheme = resolveThemePreference(syncedPref, media.matches);
        setPreferenceState(syncedPref);
        setThemeState(syncedTheme);
        writeDocumentAttributes(
          syncedTheme,
          syncedPref,
          current.contrast,
          current.texture,
        );
      } else if (event.key === CONTRAST_STORAGE_KEY) {
        const syncedContrast = parseThemeContrast(event.newValue);
        setContrastState(syncedContrast);
        writeDocumentAttributes(
          current.theme,
          current.preference,
          syncedContrast,
          current.texture,
        );
      } else if (event.key === TEXTURE_STORAGE_KEY) {
        const syncedTexture = parseThemeTexture(event.newValue);
        setTextureState(syncedTexture);
        writeDocumentAttributes(
          current.theme,
          current.preference,
          current.contrast,
          syncedTexture,
        );
      }
    }

    media.addEventListener("change", handleSystemChange);
    window.addEventListener("storage", handleStorage);
    return () => {
      media.removeEventListener("change", handleSystemChange);
      window.removeEventListener("storage", handleStorage);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const setPreference = useCallback(
    (nextPref: ThemePreference, origin?: ThemeTransitionOrigin) => {
      const systemDark =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches;
      const nextResolved = resolveThemePreference(nextPref, systemDark);
      const { contrast: curContrast, texture: curTexture } = latestRef.current;

      setPreferenceState(nextPref);
      setThemeState(nextResolved);
      safeStorageSet(THEME_STORAGE_KEY, nextPref);
      applyThemeWithTransition(
        nextResolved,
        nextPref,
        curContrast,
        curTexture,
        true,
        origin,
      );

      const meta = THEME_MATERIAL_META[nextResolved];
      if (nextPref === "system") {
        showToast(
          `Otomatis Sistem (${meta.shortLabel})`,
          `Material aktif: ${meta.materialName}`,
          nextResolved,
        );
      } else {
        showToast(
          `${meta.materialName} · ${meta.shortLabel}`,
          "Pintasan cepat: Alt + T",
          nextResolved,
        );
      }
    },
    [showToast],
  );

  const setTheme = useCallback(
    (next: GuardiansTheme, origin?: ThemeTransitionOrigin) => {
      setPreference(next, origin);
    },
    [setPreference],
  );

  const toggleTheme = useCallback(
    (origin?: ThemeTransitionOrigin) => {
      const next: GuardiansTheme = latestRef.current.theme === "dark" ? "light" : "dark";
      setPreference(next, origin);
    },
    [setPreference],
  );

  const setContrast = useCallback(
    (nextContrast: ThemeContrast) => {
      const { theme: curTheme, preference: curPref, texture: curTexture } =
        latestRef.current;
      setContrastState(nextContrast);
      safeStorageSet(CONTRAST_STORAGE_KEY, nextContrast);
      applyThemeWithTransition(curTheme, curPref, nextContrast, curTexture, true);
      showToast(
        nextContrast === "high" ? "Kontras Baca: Tinggi" : "Kontras Baca: Standar",
        nextContrast === "high"
          ? "Teks sekunder & hairline dipertegas"
          : "Keseimbangan editorial standar aktif",
        curTheme,
      );
    },
    [showToast],
  );

  const setTexture = useCallback(
    (nextTexture: ThemeTexture) => {
      const { theme: curTheme, preference: curPref, contrast: curContrast } =
        latestRef.current;
      setTextureState(nextTexture);
      safeStorageSet(TEXTURE_STORAGE_KEY, nextTexture);
      writeDocumentAttributes(curTheme, curPref, curContrast, nextTexture);
      showToast(
        nextTexture === "on" ? "Tekstur Material: Aktif" : "Tekstur Material: Halus",
        nextTexture === "on"
          ? curTheme === "light"
            ? "Serat Mineral Paper diaktifkan"
            : "Permukaan Matte Raw Iron diaktifkan"
          : "Permukaan datar bersih tanpa butiran",
        curTheme,
      );
    },
    [showToast],
  );

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.repeat
      ) {
        return;
      }
      if (event.key.toLowerCase() !== "t") return;
      if (isEditableTargetElement(event.target as HTMLElement | null)) return;

      event.preventDefault();
      toggleTheme({
        x: Math.round(window.innerWidth * 0.85),
        y: 34,
      });
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggleTheme]);

  const toastMeta = toast ? THEME_MATERIAL_META[toast.resolvedTheme] : null;

  return (
    <ThemeContext.Provider
      value={{
        theme,
        preference,
        contrast,
        texture,
        mounted,
        setTheme,
        setPreference,
        toggleTheme,
        setContrast,
        setTexture,
      }}
    >
      {children}

      {toast && toastMeta ? (
        <div
          role="status"
          aria-live="polite"
          className="no-print pointer-events-none fixed bottom-5 left-5 z-[90] flex max-w-[calc(100vw-2.5rem)] items-center gap-3 rounded-md border border-hairline bg-surface px-3.5 py-2.5 text-ink"
        >
          <span
            aria-hidden="true"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-hairline"
            style={{ backgroundColor: toastMeta.canvasHex }}
          >
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: toastMeta.accentHex }}
            />
          </span>
          <div className="min-w-0">
            <p className="font-mono-data truncate text-[11px] font-bold tracking-[0.12em] text-ink uppercase">
              {toast.title}
            </p>
            <p className="truncate text-[11px] text-stone">{toast.subtitle}</p>
          </div>
        </div>
      ) : null}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
