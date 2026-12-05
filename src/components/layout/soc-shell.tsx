"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { startGuardianPageLoader } from "@/components/theme/guardian-loader-script";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { DashboardAmbientCanvas } from "@/components/three/dashboard-ambient-canvas";
import type { AnalystSession } from "@/lib/auth/session";
import { AiAssistant } from "@/components/assistant/ai-assistant";

const CORE_NAV_ITEMS = [
  { href: "/dashboard", label: "Ringkasan SOC", code: "01", exact: true },
  { href: "/dashboard/incidents", label: "Insiden Keamanan", code: "02", exact: false },
  { href: "/dashboard/approvals", label: "Persetujuan HITL", code: "03", exact: false },
  { href: "/dashboard/audit-logs", label: "Log Audit", code: "04", exact: false },
  { href: "/dashboard/telegram", label: "Telegram Bot", code: "05", exact: false },
  { href: "/dashboard/mcp", label: "Akses MCP", code: "06", exact: false },
] as const;

interface ModuleNavItem {
  href: string;
  label: string;
  tag: string;
  comingSoon?: boolean;
}

const MODULE_NAV_ITEMS: readonly ModuleNavItem[] = [
  { href: "/dashboard/modules/osint", label: "OSINT Identitas", tag: "OSINT" },
  { href: "/dashboard/modules/phishing", label: "Phishing & Email", tag: "EMAIL" },
  { href: "/dashboard/qr-phising", label: "QR Phising", tag: "QR" },
  { href: "/dashboard/modules/malware-scan", label: "Malware & Forensics", tag: "DFIR" },
  { href: "/dashboard/modules/web-security", label: "Web Security Scan", tag: "WEB" },
  { href: "/dashboard/modules/os-hardening", label: "OS Hardening & DFIR", tag: "CIS+" },
  { href: "/dashboard/modules/data-breach", label: "Data Breach", tag: "LEAK" },
  {
    href: "/dashboard/modules/ss7",
    label: "SS7 Security Scan",
    tag: "SOON",
    comingSoon: true,
  },
];

interface SocShellProps {
  session: AnalystSession;
  children: ReactNode;
}

export function SocShell({ session, children }: SocShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [paused3D, setPaused3D] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPaused3D(true);
    }
  }, []);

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

  const sidebarContent = (
    <div className="flex h-full flex-col border-r border-hairline bg-surface text-ink">
      <div className="border-b border-hairline px-5 py-5">
        <Link href="/" className="inline-flex items-center gap-3">
          <span className="font-mono-data inline-flex h-7 w-7 items-center justify-center rounded-md border border-terracotta bg-terracotta text-xs font-bold text-terracotta-fg">
            G
          </span>
          <div>
            <p className="text-xs font-bold tracking-[0.22em] text-ink uppercase">
              GUARDIANS
            </p>
            <p className="font-mono-data text-[10px] tracking-[0.14em] text-stone uppercase">
              Hybrid SOC Command
            </p>
          </div>
        </Link>
      </div>

      <nav
        aria-label="Navigasi utama SOC"
        className="flex-1 space-y-6 overflow-y-auto px-3 py-5"
      >
        <div>
          <p className="font-mono-data px-3 text-[10px] font-semibold tracking-[0.2em] text-stone uppercase">
            Operasi Utama
          </p>
          <ul className="mt-2.5 space-y-1">
            {CORE_NAV_ITEMS.map((item) => {
              const active = isActiveLink(item.href, item.exact);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => setDrawerOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-11 items-center justify-between rounded-md px-3 text-sm font-medium transition ${
                      active
                        ? "border border-[var(--accent-tint-border)] border-l-2 border-l-terracotta bg-[var(--accent-tint-bg)] font-semibold text-[var(--accent-tint-text)]"
                        : "border border-transparent text-ink hover:border-hairline hover:bg-tag"
                    }`}
                  >
                    <span>{item.label}</span>
                    <span
                      className={`font-mono-data text-[10px] ${
                        active ? "text-[var(--accent-tint-text)]" : "text-stone"
                      }`}
                    >
                      {item.code}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="border-t border-hairline pt-5">
          <p className="font-mono-data px-3 text-[10px] font-semibold tracking-[0.2em] text-stone uppercase">
            8 Modul Sensor
          </p>
          <ul className="mt-2.5 space-y-1">
            {MODULE_NAV_ITEMS.map((item) => {
              const active = isActiveLink(item.href, true);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => setDrawerOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-11 items-center justify-between gap-2 rounded-md px-3 text-sm font-medium transition ${
                      active
                        ? "border border-[var(--accent-tint-border)] border-l-2 border-l-terracotta bg-[var(--accent-tint-bg)] font-semibold text-[var(--accent-tint-text)]"
                        : item.comingSoon
                          ? "border border-dashed border-hairline text-stone hover:border-[var(--status-warn-border)] hover:bg-tag hover:text-ink"
                          : "border border-transparent text-ink hover:border-hairline hover:bg-tag"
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
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>

      <div className="border-t border-hairline p-4">
        <div className="min-w-0 rounded-md border border-hairline bg-canvas p-3">
          <p className="truncate text-sm font-semibold text-ink">{session.fullName}</p>
          <p className="truncate text-xs text-stone">{session.email}</p>
          <span className="font-mono-data mt-2 inline-flex rounded border border-hairline bg-tag px-2 py-0.5 text-[11px] font-semibold text-ink">
            {session.role === "admin" ? "Peran: Admin SOC" : "Peran: SOC Analyst"}
          </span>
        </div>

        <button
          type="button"
          onClick={handleSignOut}
          data-assistant="off"
          disabled={signingOut}
          className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-md border border-hairline bg-surface px-3 py-2 text-sm font-semibold text-ink transition hover:border-[var(--status-danger-border)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-text)] disabled:opacity-60"
        >
          {signingOut ? "Mengakhiri Sesi..." : "Keluar Sesi"}
        </button>
      </div>
    </div>
  );

  return (
    <div className="relative isolate min-h-screen bg-canvas text-ink lg:flex">
      {/* Subtle Architectural 3D Perspective Backdrop */}
      <DashboardAmbientCanvas paused={paused3D} />

      {/* Desktop Fixed Rail */}
      <aside className="relative z-20 hidden w-64 shrink-0 lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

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
            <div className="flex-1 overflow-hidden">{sidebarContent}</div>
          </div>
          <button
            type="button"
            aria-label="Tutup latar menu"
            onClick={() => setDrawerOpen(false)}
            className="editorial-scrim flex-1"
          />
        </div>
      ) : null}

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        {/* Minimalist Hairline Topbar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-hairline bg-surface px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-3">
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
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-terracotta"
              />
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

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
      <AiAssistant signedIn />

    </div>
  );
}
