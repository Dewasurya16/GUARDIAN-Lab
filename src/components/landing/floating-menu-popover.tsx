"use client";

import Link from "next/link";

export type FloatingMenuIconKind =
  | "home"
  | "shield"
  | "alert"
  | "check"
  | "file"
  | "key";

export interface FloatingMenuLinkItem {
  readonly href: string;
  readonly label: string;
  readonly icon: FloatingMenuIconKind;
}

interface FloatingMenuPopoverProps {
  id: string;
  links: ReadonlyArray<FloatingMenuLinkItem>;
  currentPath: string;
  onClose: () => void;
}

const ICON_PATHS: Record<FloatingMenuIconKind, ReadonlyArray<string>> = {
  home: [
    "M3 10.5 12 3l9 7.5",
    "M5.5 9.5V20a1 1 0 0 0 1 1h3.5v-5.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V21H17.5a1 1 0 0 0 1-1V9.5",
  ],
  shield: [
    "M12 3 4.5 6.2v5.4c0 4.6 3.2 8.7 7.5 9.9 4.3-1.2 7.5-5.3 7.5-9.9V6.2L12 3Z",
    "m9.2 12.2 2 2 3.8-4",
  ],
  alert: [
    "M12 4 3.4 19a1 1 0 0 0 .86 1.5h15.48a1 1 0 0 0 .86-1.5L12 4Z",
    "M12 9.5v4.5",
    "M12 17h.01",
  ],
  check: [
    "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z",
    "m8.5 12.2 2.4 2.4 4.8-4.8",
  ],
  file: [
    "M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z",
    "M14 3v5h5",
    "M9.5 13h5",
    "M9.5 16.5h3.5",
  ],
  key: [
    "M15 10.5a4.5 4.5 0 1 1-8.1 2.7L3 17.1V20h3v-2h2v-2h1.6l1.3-1.3a4.5 4.5 0 0 1 4.1-4.2Z",
    "M16.5 9.5h.01",
  ],
};

function MenuItemGlyph({ kind }: { kind: FloatingMenuIconKind }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="floating-menu-icon h-[18px] w-[18px] shrink-0"
    >
      {ICON_PATHS[kind].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

/**
 * Floating translucent navigation popover anchored below the header Menu trigger.
 */
export function FloatingMenuPopover({
  id,
  links,
  currentPath,
  onClose,
}: FloatingMenuPopoverProps) {
  return (
    <div
      id={id}
      role="dialog"
      aria-label="Menu navigasi GUARDIANS"
      className="floating-menu-popover absolute top-[calc(100%+0.7rem)] right-0 z-50 w-[min(21rem,calc(100vw-2rem))] p-3.5 text-left"
    >
      <svg
        aria-hidden="true"
        data-menu-caret="true"
        viewBox="0 0 18 9"
        className="pointer-events-none absolute -top-[9px] right-8 h-[9px] w-[18px]"
      >
        <path d="M1 9 L9 1 L17 9 Z" className="floating-menu-caret-fill" />
        <path
          d="M1 9 L9 1 L17 9"
          fill="none"
          strokeWidth="1.25"
          className="floating-menu-caret-stroke"
        />
      </svg>

      <nav aria-label="Menu utama halaman depan">
        <ul className="space-y-1">
          {links.map((item) => {
            const isActive = currentPath === item.href;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={onClose}
                  aria-current={isActive ? "page" : undefined}
                  className={`floating-menu-link group flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-sm font-medium ${
                    isActive ? "floating-menu-link-active" : ""
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <MenuItemGlyph kind={item.icon} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span
                    aria-hidden="true"
                    className="floating-menu-arrow shrink-0 text-sm transition-transform group-hover:translate-x-0.5"
                  >
                    &rarr;
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="mt-3 grid grid-cols-2 gap-2.5 pt-2">
        <Link
          href="/dashboard/modules/web-security"
          onClick={onClose}
          className="btn-editorial-primary flex min-h-11 items-center justify-center rounded-md px-3 text-xs font-bold tracking-[0.12em] uppercase transition"
        >
          Web Security
        </Link>
        <a
          href="/api/health"
          onClick={onClose}
          className="floating-menu-secondary-btn flex min-h-11 items-center justify-center rounded-md px-3 text-xs font-bold tracking-[0.12em] uppercase transition"
        >
          Health API
        </a>
      </div>
    </div>
  );
}
