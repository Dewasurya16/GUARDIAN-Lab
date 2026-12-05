"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  getAdjacentSections,
  getNextSectionId,
  getSectionGridColsClass,
  resolveActiveSectionId,
  type ScanResultSectionMeta,
  type ScanResultSectionTone,
} from "@/components/ui/scan-result-section-utils";

export interface ScanResultSectionItem extends ScanResultSectionMeta {
  content: ReactNode;
}

interface ScanResultSectionSwitcherProps {
  sections: ScanResultSectionItem[];
  ariaLabel: string;
  activeId?: string;
  defaultActiveId?: string;
  onChange?: (sectionId: string) => void;
  resetKey?: string | number;
  printAllSections?: boolean;
  selectorHeading?: string;
  className?: string;
}

const BADGE_TONE_CLASSES: Record<ScanResultSectionTone, string> = {
  neutral: "border-hairline bg-tag text-ink",
  info: "border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-text)]",
  safe: "border-[var(--status-safe-border)] bg-[var(--status-safe-bg)] text-[var(--status-safe-text)]",
  warn: "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]",
  danger:
    "border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]",
};

export function ScanResultSectionSwitcher({
  sections,
  ariaLabel,
  activeId,
  defaultActiveId,
  onChange,
  resetKey,
  printAllSections = false,
  selectorHeading = "Pilih kotak hasil scan untuk menampilkan rinciannya:",
  className = "",
}: ScanResultSectionSwitcherProps) {
  const baseId = useId();
  const isControlled = activeId !== undefined;
  const sectionIds = sections.map((section) => section.id);
  const firstSectionId = sectionIds[0] ?? "";

  const [internalActiveId, setInternalActiveId] = useState<string>(() => {
    return resolveActiveSectionId(sectionIds, defaultActiveId) ?? "";
  });

  const tabButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    if (isControlled) return;
    const nextDefault =
      resolveActiveSectionId(sectionIds, defaultActiveId) ?? firstSectionId;
    setInternalActiveId(nextDefault);
    // Reset to default output box whenever a brand-new scan result arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey, isControlled]);

  const resolvedActiveId =
    resolveActiveSectionId(
      sectionIds,
      isControlled ? activeId : internalActiveId,
    ) ?? "";

  if (sections.length === 0) {
    return null;
  }

  const activeSection =
    sections.find((section) => section.id === resolvedActiveId) ?? sections[0];
  if (!activeSection) {
    return null;
  }
  const { prev, next } = getAdjacentSections(sections, activeSection.id);

  function selectSection(nextId: string) {
    if (!isControlled) {
      setInternalActiveId(nextId);
    }
    onChange?.(nextId);
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentId: string,
  ) {
    const nextId = getNextSectionId(sectionIds, currentId, event.key);
    if (!nextId) return;
    event.preventDefault();
    selectSection(nextId);
    tabButtonRefs.current[nextId]?.focus();
  }

  const gridColsClass = getSectionGridColsClass(sections.length);

  return (
    <div className={`space-y-3 ${className}`.trim()}>
      {/* Compact Clickable Output Section Boxes */}
      <div className="no-print space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-semibold text-stone">{selectorHeading}</p>
          <span className="font-mono-data tabular-nums text-[10px] font-semibold text-stone">
            {sections.length} kategori hasil
          </span>
        </div>

        <div
          role="tablist"
          aria-label={ariaLabel}
          className={`grid gap-2 ${gridColsClass}`}
        >
          {sections.map((section) => {
            const isActive = section.id === activeSection.id;
            const tabId = `${baseId}-tab-${section.id}`;
            const panelId = `${baseId}-panel-${section.id}`;
            const badgeClass = BADGE_TONE_CLASSES[section.tone ?? "neutral"];

            return (
              <button
                key={section.id}
                ref={(node) => {
                  tabButtonRefs.current[section.id] = node;
                }}
                id={tabId}
                type="button"
                role="tab"
                title={section.subtitle ?? section.title}
                aria-selected={isActive}
                aria-controls={panelId}
                tabIndex={isActive ? 0 : -1}
                onClick={() => selectSection(section.id)}
                onKeyDown={(event) => handleTabKeyDown(event, section.id)}
                className={`group relative flex min-h-11 flex-col justify-center overflow-hidden rounded-lg border px-3 py-2 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta ${
                  isActive
                    ? "border-terracotta bg-[var(--accent-tint-bg)]"
                    : "border-hairline bg-surface hover:border-terracotta/60 hover:bg-[var(--hover-neutral-bg)]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute inset-y-0 left-0 w-[3px] transition-opacity ${
                    isActive
                      ? "bg-terracotta opacity-100"
                      : "bg-terracotta/50 opacity-0 group-hover:opacity-60"
                  }`}
                />

                <div className="flex w-full items-center justify-between gap-1.5">
                  <span
                    className={`font-mono-data truncate text-[9px] font-bold tracking-[0.12em] uppercase ${
                      isActive
                        ? "text-[var(--accent-tint-text)]"
                        : "text-stone"
                    }`}
                  >
                    {section.tag}
                  </span>
                  {section.badge ? (
                    <span
                      className={`font-mono-data tabular-nums shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-bold leading-none ${badgeClass}`}
                    >
                      {section.badge}
                    </span>
                  ) : null}
                </div>

                <p className="mt-1 truncate text-xs font-bold leading-tight text-ink">
                  {section.title}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Result Panel (Replaces Previous Panel On Click) */}
      {printAllSections ? (
        <div className="space-y-4">
          {sections.map((section) => {
            const isActive = section.id === activeSection.id;
            const tabId = `${baseId}-tab-${section.id}`;
            const panelId = `${baseId}-panel-${section.id}`;
            const badgeClass = BADGE_TONE_CLASSES[section.tone ?? "neutral"];
            const nav = getAdjacentSections(sections, section.id);

            return (
              <div
                key={section.id}
                id={panelId}
                role="tabpanel"
                aria-labelledby={tabId}
                className={
                  isActive
                    ? "overflow-hidden rounded-xl border border-hairline bg-surface"
                    : "hidden overflow-hidden rounded-xl border border-hairline bg-surface print:block"
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-hairline bg-canvas/70 px-4 py-2.5 sm:px-5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-data text-[10px] font-bold tracking-[0.14em] text-terracotta uppercase">
                        {section.tag}
                      </span>
                      {section.badge ? (
                        <span
                          className={`font-mono-data tabular-nums rounded border px-2 py-0.5 text-[10px] font-bold ${badgeClass}`}
                        >
                          {section.badge}
                        </span>
                      ) : null}
                    </div>
                    <h3 className="mt-0.5 text-sm font-bold text-ink sm:text-base">
                      {section.title}
                    </h3>
                    {section.subtitle ? (
                      <p className="mt-0.5 text-xs text-stone">{section.subtitle}</p>
                    ) : null}
                  </div>

                  {isActive && (nav.prev || nav.next) ? (
                    <div className="no-print flex flex-wrap items-center gap-1.5">
                      {nav.prev ? (
                        <button
                          type="button"
                          onClick={() => selectSection(nav.prev!.id)}
                          className="inline-flex min-h-11 items-center rounded-lg border border-hairline bg-surface px-2.5 text-xs font-semibold text-ink transition hover:border-terracotta hover:bg-[var(--hover-neutral-bg)]"
                        >
                          &larr; {nav.prev.title}
                        </button>
                      ) : null}
                      {nav.next ? (
                        <button
                          type="button"
                          onClick={() => selectSection(nav.next!.id)}
                          className="inline-flex min-h-11 items-center rounded-lg border border-hairline bg-surface px-2.5 text-xs font-semibold text-ink transition hover:border-terracotta hover:bg-[var(--hover-neutral-bg)]"
                        >
                          {nav.next.title} &rarr;
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="p-4 sm:p-5">{section.content}</div>
              </div>
            );
          })}
        </div>
      ) : (
        <div
          id={`${baseId}-panel-${activeSection.id}`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${activeSection.id}`}
          className="overflow-hidden rounded-xl border border-hairline bg-surface"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-hairline bg-canvas/70 px-4 py-2.5 sm:px-5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono-data text-[10px] font-bold tracking-[0.14em] text-terracotta uppercase">
                  {activeSection.tag}
                </span>
                {activeSection.badge ? (
                  <span
                    className={`font-mono-data tabular-nums rounded border px-2 py-0.5 text-[10px] font-bold ${BADGE_TONE_CLASSES[activeSection.tone ?? "neutral"]}`}
                  >
                    {activeSection.badge}
                  </span>
                ) : null}
              </div>
              <h3 className="mt-0.5 text-sm font-bold text-ink sm:text-base">
                {activeSection.title}
              </h3>
              {activeSection.subtitle ? (
                <p className="mt-0.5 text-xs text-stone">{activeSection.subtitle}</p>
              ) : null}
            </div>

            {prev || next ? (
              <div className="no-print flex flex-wrap items-center gap-1.5">
                {prev ? (
                  <button
                    type="button"
                    onClick={() => selectSection(prev.id)}
                    className="inline-flex min-h-11 items-center rounded-lg border border-hairline bg-surface px-2.5 text-xs font-semibold text-ink transition hover:border-terracotta hover:bg-[var(--hover-neutral-bg)]"
                  >
                    &larr; {prev.title}
                  </button>
                ) : null}
                {next ? (
                  <button
                    type="button"
                    onClick={() => selectSection(next.id)}
                    className="inline-flex min-h-11 items-center rounded-lg border border-hairline bg-surface px-2.5 text-xs font-semibold text-ink transition hover:border-terracotta hover:bg-[var(--hover-neutral-bg)]"
                  >
                    {next.title} &rarr;
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="p-4 sm:p-5">{activeSection.content}</div>
        </div>
      )}
    </div>
  );
}
