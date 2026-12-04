import { describe, expect, it } from "vitest";
import {
  THEME_MATERIAL_META,
  computeRadialRevealRadius,
  getThemeMetaColor,
  isEditableTargetElement,
  parseThemeContrast,
  parseThemePreference,
  parseThemeTexture,
  resolveThemePreference,
} from "@/components/theme/theme-config";

describe("Theme Configuration & Resolution (src/components/theme/theme-config.ts)", () => {
  it("parses stored theme preference safely with light as default", () => {
    expect(parseThemePreference("light")).toBe("light");
    expect(parseThemePreference("dark")).toBe("dark");
    expect(parseThemePreference("system")).toBe("system");
    expect(parseThemePreference(null)).toBe("light");
    expect(parseThemePreference("neon-purple")).toBe("light");
  });

  it("resolves explicit and system preferences accurately", () => {
    expect(resolveThemePreference("light", true)).toBe("light");
    expect(resolveThemePreference("dark", false)).toBe("dark");
    expect(resolveThemePreference("system", true)).toBe("dark");
    expect(resolveThemePreference("system", false)).toBe("light");
  });

  it("parses contrast and material texture preferences with safe defaults", () => {
    expect(parseThemeContrast("high")).toBe("high");
    expect(parseThemeContrast("standard")).toBe("standard");
    expect(parseThemeContrast(undefined)).toBe("standard");

    expect(parseThemeTexture("off")).toBe("off");
    expect(parseThemeTexture("on")).toBe("on");
    expect(parseThemeTexture(null)).toBe("on");
  });

  it("maps Light Mode to Mineral Paper (#f5f6f4) and Dark Mode to Raw Iron (#141312)", () => {
    expect(getThemeMetaColor("light")).toBe("#f5f6f4");
    expect(getThemeMetaColor("dark")).toBe("#141312");
    expect(THEME_MATERIAL_META.light.accentHex).toBe("#1E4635");
    expect(THEME_MATERIAL_META.dark.accentHex).toBe("#B24F3F");
  });

  it("computes the exact radial reveal radius to cover the farthest viewport corner", () => {
    // From top-right corner of 1000x800 viewport, farthest corner is bottom-left (1000, 800)
    expect(computeRadialRevealRadius(1000, 0, 1000, 800)).toBe(Math.ceil(Math.hypot(1000, 800)));

    // From exact center of 600x800 viewport -> distance to any corner is hypot(300, 400) = 500
    expect(computeRadialRevealRadius(300, 400, 600, 800)).toBe(500);

    // Gracefully handles NaN and out-of-bounds values
    const fallbackRadius = computeRadialRevealRadius(Number.NaN, -50, 0, Number.NaN);
    expect(Number.isFinite(fallbackRadius)).toBe(true);
    expect(fallbackRadius).toBeGreaterThan(0);
  });

  it("detects editable targets so Alt+T never interrupts form input", () => {
    expect(isEditableTargetElement({ tagName: "INPUT" })).toBe(true);
    expect(isEditableTargetElement({ tagName: "textarea" })).toBe(true);
    expect(isEditableTargetElement({ tagName: "SELECT" })).toBe(true);
    expect(isEditableTargetElement({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isEditableTargetElement({ tagName: "BUTTON" })).toBe(false);
    expect(isEditableTargetElement(null)).toBe(false);
  });
});
