import { describe, expect, it } from "vitest";
import {
  getAdjacentSections,
  getNextSectionId,
  getSectionGridColsClass,
  resolveActiveSectionId,
} from "@/components/ui/scan-result-section-utils";

describe("Scan Result Section Switcher Helpers", () => {
  const sectionIds = ["ringkasan-ai", "reputasi-global", "dns-rdap"];

  it("resolves requested section when valid and falls back to first section otherwise", () => {
    expect(resolveActiveSectionId(sectionIds, "reputasi-global")).toBe(
      "reputasi-global",
    );
    expect(resolveActiveSectionId(sectionIds, "tidak-ada")).toBe("ringkasan-ai");
    expect(resolveActiveSectionId(sectionIds, null)).toBe("ringkasan-ai");
    expect(resolveActiveSectionId([], "ringkasan-ai")).toBeNull();
  });

  it("supports wrap-around keyboard navigation with Arrow, Home, and End keys", () => {
    expect(getNextSectionId(sectionIds, "ringkasan-ai", "ArrowRight")).toBe(
      "reputasi-global",
    );
    expect(getNextSectionId(sectionIds, "dns-rdap", "ArrowRight")).toBe(
      "ringkasan-ai",
    );
    expect(getNextSectionId(sectionIds, "ringkasan-ai", "ArrowLeft")).toBe(
      "dns-rdap",
    );
    expect(getNextSectionId(sectionIds, "reputasi-global", "Home")).toBe(
      "ringkasan-ai",
    );
    expect(getNextSectionId(sectionIds, "ringkasan-ai", "End")).toBe("dns-rdap");
    expect(getNextSectionId(sectionIds, "ringkasan-ai", "Enter")).toBeNull();
  });

  it("computes previous and next output sections accurately for sequential navigation", () => {
    const sections = [
      { id: "ringkasan-ai", title: "Ringkasan AI & Verdict" },
      { id: "reputasi-global", title: "URLhaus & VirusTotal" },
      { id: "dns-rdap", title: "DNS Records & RDAP" },
    ];

    expect(getAdjacentSections(sections, "ringkasan-ai")).toEqual({
      prev: null,
      next: sections[1],
      activeIndex: 0,
    });
    expect(getAdjacentSections(sections, "reputasi-global")).toEqual({
      prev: sections[0],
      next: sections[2],
      activeIndex: 1,
    });
    expect(getAdjacentSections(sections, "dns-rdap")).toEqual({
      prev: sections[1],
      next: null,
      activeIndex: 2,
    });
    expect(getAdjacentSections(sections, "unknown")).toEqual({
      prev: null,
      next: null,
      activeIndex: -1,
    });
  });

  it("selects balanced responsive grid column classes based on section count", () => {
    expect(getSectionGridColsClass(2)).toContain("sm:grid-cols-2");
    expect(getSectionGridColsClass(3)).toContain("sm:grid-cols-3");
    expect(getSectionGridColsClass(4)).toContain("xl:grid-cols-4");
    expect(getSectionGridColsClass(5)).toContain("xl:grid-cols-5");
    expect(getSectionGridColsClass(6)).toContain("2xl:grid-cols-6");
  });
});
