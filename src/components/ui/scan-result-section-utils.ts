export type ScanResultSectionTone = "neutral" | "safe" | "warn" | "danger" | "info";

export interface ScanResultSectionMeta {
  id: string;
  tag: string;
  title: string;
  subtitle?: string;
  badge?: string;
  tone?: ScanResultSectionTone;
}

export function resolveActiveSectionId(
  sectionIds: readonly string[],
  requestedId?: string | null,
): string | null {
  if (sectionIds.length === 0) return null;
  if (requestedId && sectionIds.includes(requestedId)) {
    return requestedId;
  }
  return sectionIds[0] ?? null;
}

export function getNextSectionId(
  sectionIds: readonly string[],
  currentId: string,
  key: string,
): string | null {
  if (sectionIds.length === 0) return null;

  const currentIndex = sectionIds.indexOf(currentId);
  const safeIndex = currentIndex >= 0 ? currentIndex : 0;

  if (key === "ArrowRight" || key === "ArrowDown") {
    return sectionIds[(safeIndex + 1) % sectionIds.length] ?? null;
  }

  if (key === "ArrowLeft" || key === "ArrowUp") {
    return (
      sectionIds[(safeIndex - 1 + sectionIds.length) % sectionIds.length] ?? null
    );
  }

  if (key === "Home") {
    return sectionIds[0] ?? null;
  }

  if (key === "End") {
    return sectionIds[sectionIds.length - 1] ?? null;
  }

  return null;
}

export function getAdjacentSections<T extends { id: string }>(
  sections: readonly T[],
  activeId: string,
): { prev: T | null; next: T | null; activeIndex: number } {
  const activeIndex = sections.findIndex((item) => item.id === activeId);
  if (activeIndex < 0) {
    return { prev: null, next: null, activeIndex: -1 };
  }
  return {
    prev: activeIndex > 0 ? (sections[activeIndex - 1] ?? null) : null,
    next:
      activeIndex < sections.length - 1
        ? (sections[activeIndex + 1] ?? null)
        : null,
    activeIndex,
  };
}

export function getSectionGridColsClass(count: number): string {
  if (count <= 1) return "grid-cols-1";
  if (count === 2) return "grid-cols-1 sm:grid-cols-2";
  if (count === 3) return "grid-cols-1 sm:grid-cols-3";
  if (count === 4) return "grid-cols-2 xl:grid-cols-4";
  if (count === 5) return "grid-cols-2 sm:grid-cols-3 xl:grid-cols-5";
  if (count === 6) return "grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6";
  return "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4";
}
