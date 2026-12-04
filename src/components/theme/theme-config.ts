export type GuardiansTheme = "dark" | "light";
export type ThemePreference = "light" | "dark" | "system";
export type ThemeContrast = "standard" | "high";
export type ThemeTexture = "on" | "off";

export interface ThemeTransitionOrigin {
  x: number;
  y: number;
}

export const THEME_STORAGE_KEY = "guardians-theme";
export const CONTRAST_STORAGE_KEY = "guardians-theme-contrast";
export const TEXTURE_STORAGE_KEY = "guardians-theme-texture";

export const THEME_MATERIAL_META: Record<
  GuardiansTheme,
  {
    materialName: string;
    shortLabel: string;
    metaThemeColor: string;
    canvasHex: string;
    surfaceHex: string;
    accentHex: string;
  }
> = {
  light: {
    materialName: "Mineral Paper",
    shortLabel: "Terang",
    metaThemeColor: "#f5f6f4",
    canvasHex: "#F5F6F4",
    surfaceHex: "#FFFFFF",
    accentHex: "#1E4635",
  },
  dark: {
    materialName: "Raw Iron",
    shortLabel: "Gelap",
    metaThemeColor: "#141312",
    canvasHex: "#141312",
    surfaceHex: "#201E1C",
    accentHex: "#B24F3F",
  },
};

export function parseThemePreference(
  raw: string | null | undefined,
): ThemePreference {
  if (raw === "dark" || raw === "light" || raw === "system") {
    return raw;
  }
  return "light";
}

export function parseThemeContrast(
  raw: string | null | undefined,
): ThemeContrast {
  return raw === "high" ? "high" : "standard";
}

export function parseThemeTexture(
  raw: string | null | undefined,
): ThemeTexture {
  return raw === "off" ? "off" : "on";
}

export function resolveThemePreference(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): GuardiansTheme {
  if (preference === "system") {
    return systemPrefersDark ? "dark" : "light";
  }
  return preference;
}

export function getThemeMetaColor(theme: GuardiansTheme): string {
  return THEME_MATERIAL_META[theme].metaThemeColor;
}

export function computeRadialRevealRadius(
  originX: number,
  originY: number,
  viewportWidth: number,
  viewportHeight: number,
): number {
  const safeW = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280;
  const safeH = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 800;
  const clampedX = Number.isFinite(originX)
    ? Math.max(0, Math.min(safeW, originX))
    : safeW / 2;
  const clampedY = Number.isFinite(originY)
    ? Math.max(0, Math.min(safeH, originY))
    : safeH / 2;

  const dx = Math.max(clampedX, safeW - clampedX);
  const dy = Math.max(clampedY, safeH - clampedY);
  return Math.ceil(Math.hypot(dx, dy));
}

export function isEditableTargetElement(
  target: { tagName?: string; isContentEditable?: boolean } | null | undefined,
): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = (target.tagName ?? "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}
