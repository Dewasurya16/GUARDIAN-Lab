"use client";

import { useEffect, useState, type FocusEvent, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AiAssistant } from "@/components/assistant/ai-assistant";
import { GuardiansLogoMark } from "@/components/brand/guardians-logo";
import { SocNavIcon, type SocNavIconKey } from "@/components/layout/soc-nav-icons";
import { startGuardianPageLoader } from "@/components/theme/guardian-loader-script";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { DashboardAmbientCanvas } from "@/components/three/dashboard-ambient-canvas";
import { MfaPendingBanner } from "@/components/layout/mfa-banner";
import type { AnalystSession } from "@/lib/auth/session";

interface CoreNavItem {
  href: string;
  label: string;
  code: string;
  icon: SocNavIconKey;
  exact: boolean;
}

const CORE_NAV_ITEMS: readonly CoreNavItem[] = [
  { href: "/dashboard", label: "Ringkasan", code: "01", icon: "summary", exact: true },
  { href: "/dashboard/riwayat", label: "Riwayat Scan", code: "02", icon: "history", exact: false },
  { href: "/dashboard/kasus", label: "Kasus", code: "03", icon: "cases", exact: false },
  { href: "/dashboard/audit-logs", label: "Log Audit", code: "04", icon: "audit", exact: false },
  { href: "/dashboard/telegram", label: "Telegram Bot", code: "05", icon: "telegram", exact: false },
];

// The MCP page is deliberately left out of the menu (role-access spec R8); admins can still open its URL.
const ADMIN_NAV_ITEMS: readonly CoreNavItem[] = [
  { href: "/dashboard/users", label: "Manajemen User", code: "06", icon: "users", exact: false },
];

interface ModuleNavItem {
  href: string;
  label: string;
  tag: string;
  icon: SocNavIconKey;
  comingSoon?: boolean;
}

const MODULE_NAV_ITEMS: readonly ModuleNavItem[] = [
  { href: "/dashboard/modules/osint", label: "OSINT Identitas", tag: "OSINT", icon: "osint" },
  { href: "/dashboard/modules/phishing", label: "Phishing & Email", tag: "EMAIL", icon: "phishing" },
  { href: "/dashboard/qr-phising", label: "QR Phising", tag: "QR", icon: "qr" },
  { href: "/dashboard/modules/malware-scan", label: "Malware & Forensics", tag: "DFIR", icon: "malware" },
  { href: "/dashboard/modules/web-security", label: "Web Security Scan", tag: "WEB", icon: "web" },
  { href: "/dashboard/modules/os-hardening", label: "OS Hardening & DFIR", tag: "CIS+", icon: "os" },
  { href: "/dashboard/modules/data-breach", label: "Data Breach", tag: "LEAK", icon: "breach" },
  {
    href: "/dashboard/modules/ss7",
    label: "SS7 Security Scan",
    tag: "SOON",
    icon: "ss7",
    comingSoon: true,
  },
];

const RAIL_EASE = "duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";

interface RailTooltipState {
  label: string;
  sublabel?: string;
  meta?: string;
  active?: boolean;
  top: number;
  left: number;
  tone?: "default" | "warn" | "danger";
}

function getAnalystInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "AN";
  if (parts.length === 1) return (parts[0] ?? "AN").slice(0, 2).toUpperCase();
  return `${parts[0]?.[0] ?? ""}${parts[parts.length - 1]?.[0] ?? ""}`.toUpperCase();
}

function ChevronRailIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={14}
      height={14}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={`transition-transform ${RAIL_EASE} ${collapsed ? "rotate-180" : ""}`}
    >
      <path
        d="M10 3.5L5.5 8L10 12.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

function SignOutIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={17}
      height={17}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M8 3.5H4.5C3.95 3.5 3.5 3.95 3.5 4.5V15.5C3.5 16.05 3.95 16.5 4.5 16.5H8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M12.5 6.5L16 10L12.5 13.5M15.5 10H7.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface SocShellProps {
  session: AnalystSession;
  children: ReactNode;
}

export function SocShell({ session, children }: SocShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [railTooltip, setRailTooltip] = useState<RailTooltipState | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [paused3D, setPaused3D] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPaused3D(true);
    }
  }, []);

  function toggleSidebarCollapsed() {
    setRailTooltip(null);
    setSidebarCollapsed((prev) => !prev);
  }

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== "b") return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      toggleSidebarCollapsed();
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(() => {
    setRailTooltip(null);
  }, [pathname]);

  useEffect(() => {
    if (!railTooltip) return;
    function dismiss() {
      setRailTooltip(null);
    }
    window.addEventListener("blur", dismiss);
    window.addEventListener("resize", dismiss);
    return () => {
      window.removeEventListener("blur", dismiss);
      window.removeEventListener("resize", dismiss);
    };
  }, [railTooltip]);

  useEffect(() => {
    if (!drawerOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setDrawerOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [drawerOpen]);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      startGuardianPageLoader();
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  function isActiveLink(href: string, exact = false): boolean {
    if (exact) {
      return pathname === href;
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  function showTooltip(
    event: MouseEvent<HTMLElement> | FocusEvent<HTMLElement>,
    opts: Omit<RailTooltipState, "top" | "left">,
  ) {
    const rect = event.currentTarget.getBoundingClientRect();
    const clampedTop = Math.max(28, Math.min(window.innerHeight - 28, rect.top + rect.height / 2));
    setRailTooltip({
      ...opts,
      top: clampedTop,
      left: rect.right + 12,
    });
  }

  function hideTooltip() {
    setRailTooltip(null);
  }

  const analystInitials = getAnalystInitials(session.fullName);
  const roleLabel = session.role === "admin" ? "Admin SOC" : "SOC Analyst";
  const visibleCoreNavItems =
    session.role === "admin" ? [...CORE_NAV_ITEMS, ...ADMIN_NAV_ITEMS] : CORE_NAV_ITEMS;

  function renderSidebarContent(compact: boolean) {
    return (
      <div className="flex h-full flex-col border-r border-hairline bg-surface text-ink">
        {/* Brand Header: fixed 47px icon slot keeps Monolith G-Shield centered at x=35.5px */}
        <div className="flex h-[68px] shrink-0 items-center overflow-hidden border-b border-hairline px-3">
          <Link
            href="/"
            aria-label="Beranda GUARDIANS"
            onMouseEnter={
              compact
                ? (e) =>
                    showTooltip(e, {
                      label: "GUARDIANS",
                      sublabel: "Hybrid SOC Command",
                      meta: "Beranda",
                    })
                : undefined
            }
            onMouseLeave={compact ? hideTooltip : undefined}
            onFocus={
              compact
                ? (e) =>
                    showTooltip(e, {
                      label: "GUARDIANS",
                      sublabel: "Hybrid SOC Command",
                      meta: "Beranda",
                    })
                : undefined
            }
            onBlur={compact ? hideTooltip : undefined}
            className="group flex min-h-11 w-full items-center overflow-hidden rounded-md transition hover:opacity-90"
          >
            <span className="flex w-[47px] shrink-0 items-center justify-center">
              <GuardiansLogoMark
                size={28}
                decorative
                className="transition-transform duration-200 group-hover:scale-105"
              />
            </span>
            <span
              aria-hidden={compact}
              className={`flex flex-col overflow-hidden leading-none whitespace-nowrap transition-all ${RAIL_EASE} ${
                compact
                  ? "max-w-0 -translate-x-2 opacity-0"
                  : "max-w-[180px] translate-x-0 pl-0.5 opacity-100"
              }`}
            >
              <span className="text-sm font-bold tracking-[0.22em] text-ink uppercase">
                GUARDIANS
              </span>
              <span className="font-mono-data mt-1 text-[10px] font-medium tracking-[0.14em] text-stone uppercase">
                Hybrid SOC Command
              </span>
            </span>
          </Link>
        </div>

        {/* Navigation Rail: zero-width scrollbar keeps every icon centered at x=35.5px */}
        <nav
          aria-label="Navigasi utama SOC"
          onScroll={compact ? hideTooltip : undefined}
          className={`soc-sidebar-scroll overscroll-contain flex-1 overflow-x-hidden overflow-y-auto px-3 py-4 ${
            compact ? "space-y-3" : "space-y-5"
          }`}
        >
          {/* Group 1: Operasi Utama */}
          <div>
            <div
              aria-hidden={compact}
              className={`overflow-hidden transition-[max-height,margin,opacity] ${RAIL_EASE} ${
                compact
                  ? "pointer-events-none mb-0 max-h-0 opacity-0"
                  : "mb-2 max-h-6 opacity-100"
              }`}
            >
              <div className="flex h-5 w-full items-center justify-between px-2.5 whitespace-nowrap">
                <p className="font-mono-data text-[10px] font-semibold tracking-[0.2em] text-stone uppercase">
                  Operasi Utama
                </p>
                <span className="font-mono-data tabular-nums text-[10px] text-stone/80">
                  {visibleCoreNavItems.length}
                </span>
              </div>
            </div>

            <ul className="space-y-1">
              {visibleCoreNavItems.map((item) => {
                const active = isActiveLink(item.href, item.exact);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => {
                        setDrawerOpen(false);
                        hideTooltip();
                      }}
                      onMouseEnter={
                        compact
                          ? (e) =>
                              showTooltip(e, {
                                label: item.label,
                                meta: item.code,
                                active,
                              })
                          : undefined
                      }
                      onMouseLeave={compact ? hideTooltip : undefined}
                      onFocus={
                        compact
                          ? (e) =>
                              showTooltip(e, {
                                label: item.label,
                                meta: item.code,
                                active,
                              })
                          : undefined
                      }
                      onBlur={compact ? hideTooltip : undefined}
                      aria-current={active ? "page" : undefined}
                      aria-label={compact ? item.label : undefined}
                      className={`group relative flex h-11 items-center overflow-hidden rounded-md border text-sm font-medium transition-colors duration-150 ${
                        active
                          ? "border-[var(--accent-tint-border)] bg-[var(--accent-tint-bg)] font-semibold text-[var(--accent-tint-text)]"
                          : "border-transparent text-ink hover:border-hairline hover:bg-tag"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute top-2 bottom-2 left-0 w-[3px] rounded-r bg-terracotta transition-transform duration-200 ${
                          !compact && active ? "scale-y-100" : "scale-y-0"
                        }`}
                      />

                      <span className="flex w-[45px] shrink-0 items-center justify-center">
                        <SocNavIcon
                          name={item.icon}
                          className={`transition-transform duration-150 group-hover:scale-105 ${
                            active
                              ? "text-[var(--accent-tint-text)]"
                              : "text-stone group-hover:text-ink"
                          }`}
                        />
                      </span>

                      <span
                        aria-hidden={compact}
                        className={`flex min-w-0 flex-1 items-center justify-between gap-2 overflow-hidden whitespace-nowrap transition-all ${RAIL_EASE} ${
                          compact
                            ? "max-w-0 -translate-x-2 pr-0 opacity-0"
                            : "max-w-[190px] translate-x-0 pr-2.5 opacity-100"
                        }`}
                      >
                        <span className="truncate">{item.label}</span>
                        <span
                          className={`font-mono-data shrink-0 text-[10px] ${
                            active ? "text-[var(--accent-tint-text)]" : "text-stone"
                          }`}
                        >
                          {item.code}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Group 2: 8 Modul Sensor */}
          <div className={`border-t border-hairline ${compact ? "pt-3" : "pt-4"}`}>
            <div
              aria-hidden={compact}
              className={`overflow-hidden transition-[max-height,margin,opacity] ${RAIL_EASE} ${
                compact
                  ? "pointer-events-none mb-0 max-h-0 opacity-0"
                  : "mb-2 max-h-6 opacity-100"
              }`}
            >
              <div className="flex h-5 w-full items-center justify-between px-2.5 whitespace-nowrap">
                <p className="font-mono-data text-[10px] font-semibold tracking-[0.2em] text-stone uppercase">
                  8 Modul Sensor
                </p>
                <span className="font-mono-data tabular-nums text-[10px] text-stone/80">
                  7+1
                </span>
              </div>
            </div>

            <ul className="space-y-1">
              {MODULE_NAV_ITEMS.map((item) => {
                const active = isActiveLink(item.href, false);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => {
                        setDrawerOpen(false);
                        hideTooltip();
                      }}
                      onMouseEnter={
                        compact
                          ? (e) =>
                              showTooltip(e, {
                                label: item.label,
                                meta: item.comingSoon ? "Segera" : item.tag,
                                active,
                                tone: item.comingSoon ? "warn" : "default",
                              })
                          : undefined
                      }
                      onMouseLeave={compact ? hideTooltip : undefined}
                      onFocus={
                        compact
                          ? (e) =>
                              showTooltip(e, {
                                label: item.label,
                                meta: item.comingSoon ? "Segera" : item.tag,
                                active,
                                tone: item.comingSoon ? "warn" : "default",
                              })
                          : undefined
                      }
                      onBlur={compact ? hideTooltip : undefined}
                      aria-current={active ? "page" : undefined}
                      aria-label={compact ? item.label : undefined}
                      className={`group relative flex h-11 items-center overflow-hidden rounded-md border text-sm font-medium transition-colors duration-150 ${
                        active
                          ? "border-[var(--accent-tint-border)] bg-[var(--accent-tint-bg)] font-semibold text-[var(--accent-tint-text)]"
                          : item.comingSoon
                            ? compact
                              ? "border-transparent text-[var(--status-warn-text)] opacity-85 hover:border-[var(--status-warn-border)] hover:bg-[var(--status-warn-bg)] hover:opacity-100"
                              : "border-dashed border-hairline text-stone hover:border-[var(--status-warn-border)] hover:bg-tag hover:text-ink"
                            : "border-transparent text-ink hover:border-hairline hover:bg-tag"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute top-2 bottom-2 left-0 w-[3px] rounded-r bg-terracotta transition-transform duration-200 ${
                          !compact && active ? "scale-y-100" : "scale-y-0"
                        }`}
                      />

                      <span className="relative flex w-[45px] shrink-0 items-center justify-center">
                        <SocNavIcon
                          name={item.icon}
                          className={`transition-transform duration-150 group-hover:scale-105 ${
                            item.comingSoon
                              ? "text-[var(--status-warn-text)]"
                              : active
                                ? "text-[var(--accent-tint-text)]"
                                : "text-stone group-hover:text-ink"
                          }`}
                        />
                        {compact && item.comingSoon ? (
                          <span
                            aria-hidden="true"
                            className="absolute top-2 right-2 h-1.5 w-1.5 rounded-full bg-[var(--status-warn-text)]"
                          />
                        ) : null}
                      </span>

                      <span
                        aria-hidden={compact}
                        className={`flex min-w-0 flex-1 items-center justify-between gap-2 overflow-hidden whitespace-nowrap transition-all ${RAIL_EASE} ${
                          compact
                            ? "max-w-0 -translate-x-2 pr-0 opacity-0"
                            : "max-w-[190px] translate-x-0 pr-2.5 opacity-100"
                        }`}
                      >
                        <span className="truncate">{item.label}</span>
                        <span
                          className={`font-mono-data shrink-0 rounded px-1.5 py-0.5 text-[10px] ${
                            item.comingSoon
                              ? "border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] font-semibold text-[var(--status-warn-text)]"
                              : active
                                ? "border border-[var(--accent-tint-border)] bg-surface text-[var(--accent-tint-text)]"
                                : "bg-tag text-stone"
                          }`}
                        >
                          {item.tag}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </nav>

        {/* Analyst Profile & Sign Out: also locked to the exact x=36px vertical axis */}
        <div className="shrink-0 space-y-1.5 overflow-hidden border-t border-hairline px-3 py-3">
          <div
            tabIndex={compact ? 0 : -1}
            onMouseEnter={
              compact
                ? (e) =>
                    showTooltip(e, {
                      label: session.fullName,
                      sublabel: session.email,
                      meta: roleLabel,
                    })
                : undefined
            }
            onMouseLeave={compact ? hideTooltip : undefined}
            onFocus={
              compact
                ? (e) =>
                    showTooltip(e, {
                      label: session.fullName,
                      sublabel: session.email,
                      meta: roleLabel,
                    })
                : undefined
            }
            onBlur={compact ? hideTooltip : undefined}
            className={`flex items-center overflow-hidden rounded-md border transition-all ${RAIL_EASE} ${
              compact
                ? "h-11 border-transparent bg-transparent py-0"
                : "border-hairline bg-canvas py-2.5"
            }`}
          >
            <span className="flex w-[45px] shrink-0 items-center justify-center">
              <span
                aria-hidden="true"
                className="font-mono-data flex h-9 w-9 items-center justify-center rounded-md border border-[var(--accent-tint-border)] bg-[var(--accent-tint-bg)] text-xs font-bold text-[var(--accent-tint-text)] select-none"
              >
                {analystInitials}
              </span>
            </span>

            <div
              aria-hidden={compact}
              className={`min-w-0 flex-1 overflow-hidden whitespace-nowrap transition-all ${RAIL_EASE} ${
                compact
                  ? "h-0 max-w-0 -translate-x-2 pr-0 opacity-0"
                  : "max-h-24 max-w-[185px] translate-x-0 pr-2.5 opacity-100"
              }`}
            >
              <p className="truncate text-xs font-bold text-ink">{session.fullName}</p>
              <p className="truncate text-[11px] text-stone">{session.email}</p>
              <span className="font-mono-data mt-1 inline-flex rounded border border-hairline bg-tag px-1.5 py-0.5 text-[10px] font-semibold text-ink">
                {roleLabel}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            onMouseEnter={
              compact
                ? (e) =>
                    showTooltip(e, {
                      label: "Keluar Sesi",
                      tone: "danger",
                    })
                : undefined
            }
            onMouseLeave={compact ? hideTooltip : undefined}
            onFocus={
              compact
                ? (e) =>
                    showTooltip(e, {
                      label: "Keluar Sesi",
                      tone: "danger",
                    })
                : undefined
            }
            onBlur={compact ? hideTooltip : undefined}
            data-assistant="off"
            disabled={signingOut}
            aria-label="Keluar Sesi"
            className={`soc-signout-btn group flex h-11 w-full items-center overflow-hidden rounded-md border text-xs font-semibold tracking-wider uppercase transition-colors duration-150 disabled:opacity-60 ${
              compact
                ? "border-transparent bg-transparent text-stone"
                : "border-hairline bg-surface text-ink"
            }`}
          >
            <span className="flex w-[45px] shrink-0 items-center justify-center text-stone transition-colors group-hover:text-[var(--status-danger-text)]">
              <SignOutIcon />
            </span>
            <span
              aria-hidden={compact}
              className={`overflow-hidden whitespace-nowrap transition-all ${RAIL_EASE} ${
                compact
                  ? "max-w-0 -translate-x-2 pr-0 opacity-0"
                  : "max-w-[180px] translate-x-0 pr-3 opacity-100"
              }`}
            >
              {signingOut ? "Mengakhiri Sesi..." : "Keluar Sesi"}
            </span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative isolate min-h-screen bg-canvas text-ink">
      {/* Subtle Architectural 3D Perspective Backdrop */}
      <DashboardAmbientCanvas paused={paused3D} />

      {/* Desktop Fixed Zero-Shift Collapsible Rail (never scrolls with page) */}
      <aside
        id="guardians-desktop-sidebar"
        className={`soc-sidebar-rail group/rail fixed inset-y-0 left-0 z-30 hidden lg:block ${
          sidebarCollapsed ? "w-[72px]" : "w-[264px]"
        }`}
      >
        <div className="relative h-full">
          {renderSidebarContent(sidebarCollapsed)}

          {/* Subtle Interactive Vertical Seam Highlight + Clickable Toggle Edge */}
          <div
            aria-hidden="true"
            onClick={toggleSidebarCollapsed}
            className="group/seam absolute inset-y-0 -right-[3px] z-30 w-[6px] cursor-ew-resize"
          >
            <div className="mx-auto h-full w-[2px] bg-transparent transition-colors duration-200 group-hover/seam:bg-terracotta/55" />
          </div>

          {/* Tactile Seam Collapse/Expand Handle */}
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            onMouseEnter={(e) =>
              showTooltip(e, {
                label: sidebarCollapsed ? "Bentangkan Sidebar" : "Lipat Sidebar",
                meta: "Ctrl+B",
              })
            }
            onMouseLeave={hideTooltip}
            onFocus={(e) =>
              showTooltip(e, {
                label: sidebarCollapsed ? "Bentangkan Sidebar" : "Lipat Sidebar",
                meta: "Ctrl+B",
              })
            }
            onBlur={hideTooltip}
            aria-expanded={!sidebarCollapsed}
            aria-controls="guardians-desktop-sidebar"
            aria-label={
              sidebarCollapsed ? "Bentangkan sidebar (Ctrl+B)" : "Lipat sidebar (Ctrl+B)"
            }
            className="soc-seam-btn absolute top-[20px] -right-3.5 z-40 inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-strong)] bg-surface text-stone transition-all duration-150 after:absolute after:-inset-2 active:scale-95"
          >
            <ChevronRailIcon collapsed={sidebarCollapsed} />
          </button>
        </div>
      </aside>

      {/* Instant Caret-Pointed Floating Editorial Tooltip */}
      {railTooltip ? (
        <div
          role="tooltip"
          style={{
            top: railTooltip.top,
            left: railTooltip.left,
          }}
          className="soc-rail-tooltip pointer-events-none fixed z-50 hidden -translate-y-1/2 items-center rounded-md border border-[var(--border-strong)] bg-surface px-3 py-2 text-xs text-ink lg:inline-flex"
        >
          <span
            aria-hidden="true"
            className="absolute top-1/2 -left-[5px] h-2.5 w-2.5 -translate-y-1/2 rotate-45 border-b border-l border-[var(--border-strong)] bg-surface"
          />
          <div className="relative flex items-center gap-2.5">
            {railTooltip.active ? (
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-terracotta"
              />
            ) : null}
            <div className="flex flex-col leading-tight">
              <span
                className={`font-semibold ${
                  railTooltip.tone === "danger"
                    ? "text-[var(--status-danger-text)]"
                    : railTooltip.tone === "warn"
                      ? "text-[var(--status-warn-text)]"
                      : "text-ink"
                }`}
              >
                {railTooltip.label}
              </span>
              {railTooltip.sublabel ? (
                <span className="mt-0.5 text-[11px] font-normal text-stone">
                  {railTooltip.sublabel}
                </span>
              ) : null}
            </div>
            {railTooltip.meta ? (
              <span
                className={`font-mono-data rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                  railTooltip.tone === "warn"
                    ? "border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]"
                    : "border border-hairline bg-tag text-stone"
                }`}
              >
                {railTooltip.meta}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Mobile Drawer Overlay */}
      {drawerOpen ? (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi SOC"
        >
          <div className="relative z-10 flex w-72 max-w-[85vw] flex-col">
            <div className="flex items-center justify-end border-r border-b border-hairline bg-surface px-3 py-2">
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Tutup menu navigasi"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-hairline bg-canvas px-3 text-xs font-semibold tracking-wider text-ink uppercase hover:bg-tag"
              >
                Tutup
              </button>
            </div>
            <div className="flex-1 overflow-hidden">{renderSidebarContent(false)}</div>
          </div>
          <button
            type="button"
            aria-label="Tutup latar menu"
            onClick={() => setDrawerOpen(false)}
            className="editorial-scrim flex-1"
          />
        </div>
      ) : null}

      <div
        className={`soc-main-shell relative z-10 flex min-h-screen min-w-0 flex-col ${
          sidebarCollapsed ? "lg:pl-[72px]" : "lg:pl-[264px]"
        }`}
      >
        {/* Minimalist Hairline Topbar */}
        <header className="sticky top-0 z-20 flex h-[68px] items-center justify-between gap-3 border-b border-hairline bg-surface px-4 sm:px-6">
          <div className="flex items-center gap-3 lg:pl-5">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-expanded={drawerOpen}
              aria-label="Buka menu navigasi"
              className="inline-flex min-h-11 items-center rounded-md border border-hairline bg-canvas px-3 text-sm font-semibold text-ink hover:border-terracotta lg:hidden"
            >
              Menu SOC
            </button>
            <div className="hidden items-center gap-2.5 sm:flex">
              <GuardiansLogoMark size={18} decorative />
              <span className="font-mono-data text-xs font-semibold tracking-[0.16em] text-stone uppercase">
                Perimeter Aktif // GUARDIANS SOC Engine
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle compact />
            <button
              type="button"
              onClick={() => setPaused3D((prev) => !prev)}
              aria-pressed={paused3D}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-hairline bg-surface px-3.5 text-xs font-semibold tracking-[0.14em] text-ink uppercase transition hover:border-terracotta hover:bg-tag"
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  paused3D ? "bg-stone" : "bg-terracotta"
                }`}
              />
              <span>{paused3D ? "3D Jeda" : "3D Aktif"}</span>
            </button>

            <Link
              href="/"
              className="hidden min-h-11 items-center rounded-full border border-hairline bg-surface px-3.5 text-xs font-semibold tracking-[0.14em] text-stone uppercase transition hover:border-terracotta hover:bg-tag hover:text-ink sm:inline-flex"
            >
              Beranda
            </Link>
          </div>
        </header>

        {session.isSimulation ? (
          <div
            role="status"
            className="border-b border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-4 py-2.5 text-xs font-medium text-[var(--status-warn-text)] sm:px-6"
          >
            <strong className="font-bold">[MODE SIMULASI LOKAL]</strong>{" "}
            Data disimpan persisten di{" "}
            <code className="font-mono-data rounded border border-[var(--status-warn-border)] bg-surface px-1.5 py-0.5 text-ink">
              .data/sim-store.json
            </code>{" "}
            karena kredensial Supabase pada{" "}
            <code className="font-mono-data rounded border border-[var(--status-warn-border)] bg-surface px-1.5 py-0.5 text-ink">
              .env.local
            </code>{" "}
            belum diatur. Mode ini diblokir otomatis di produksi.
          </div>
        ) : null}

        {session.adminPendingMfa ? <MfaPendingBanner enrolled={session.mfa.enrolled} /> : null}

        <main
          className={`mx-auto w-full flex-1 px-4 py-6 transition-[max-width] ${RAIL_EASE} sm:px-6 lg:px-8 ${
            sidebarCollapsed ? "max-w-7xl" : "max-w-6xl"
          }`}
        >
          {children}
        </main>
      </div>
      <AiAssistant signedIn />
    </div>
  );
}
