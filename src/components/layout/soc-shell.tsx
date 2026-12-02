"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  EditorialBurgerButton,
  EditorialMegaMenu,
} from "@/components/editorial/editorial-mega-menu";
import { GuardiansCrest } from "@/components/editorial/guardians-crest";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { DashboardAmbientCanvas } from "@/components/three/dashboard-ambient-canvas";
import type { AnalystSession } from "@/lib/auth/session";

const CORE_NAV_ITEMS = [
  { href: "/dashboard", label: "Ringkasan SOC", code: "01", exact: true },
  { href: "/dashboard/incidents", label: "Insiden Keamanan", code: "02", exact: false },
  { href: "/dashboard/approvals", label: "Persetujuan HITL", code: "03", exact: false },
  { href: "/dashboard/audit-logs", label: "Log Audit", code: "04", exact: false },
] as const;

const MODULE_NAV_ITEMS = [
  { href: "/dashboard/modules/osint", label: "Threat OSINT", tag: "OSINT" },
  { href: "/dashboard/modules/phishing", label: "Phishing & Email", tag: "PHISH" },
  { href: "/dashboard/modules/malware-scan", label: "Malware & File Scan", tag: "FILE" },
  { href: "/dashboard/modules/web-security", label: "Web Security Scan", tag: "WEB" },
  { href: "/dashboard/modules/os-hardening", label: "OS Hardening Audit", tag: "CIS" },
] as const;

interface SocShellProps {
  session: AnalystSession;
  children: ReactNode;
}

export function SocShell({ session, children }: SocShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [megaMenuOpen, setMegaMenuOpen] = useState(false);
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

  const roleLabel = session.role === "admin" ? "Admin SOC" : "SOC Analyst";

  const sidebarContent = (
    <div className="editorial-drawer-panel flex h-full flex-col border-r border-slate-800/90 bg-[#060c18]/96 text-slate-100 backdrop-blur-xl">
      <div className="border-b border-slate-800/90 px-5 py-4">
        <GuardiansCrest href="/" compact subtitle="Hybrid SOC Command" />
      </div>

      <nav
        aria-label="Navigasi utama SOC"
        className="flex-1 space-y-6 overflow-y-auto px-3 py-5"
      >
        <div>
          <p className="font-mono-data px-3 text-[10px] font-semibold tracking-[0.22em] text-slate-500 uppercase">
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
                    data-active={active ? "true" : "false"}
                    className={`ui-wipe-btn flex min-h-11 items-center justify-between rounded-[3px] border px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400 ${
                      active
                        ? "border-teal-400/50 border-l-2 border-l-teal-400 text-teal-200"
                        : "border-transparent text-slate-300 hover:border-slate-800 hover:text-white"
                    }`}
                  >
                    <span className="ui-wipe-label truncate">{item.label}</span>
                    <span
                      className={`font-mono-data text-[10px] ${
                        active ? "text-teal-300" : "text-slate-500"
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

        <div className="border-t border-slate-800/80 pt-5">
          <p className="font-mono-data px-3 text-[10px] font-semibold tracking-[0.22em] text-slate-500 uppercase">
            5 Modul Sensor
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
                    data-active={active ? "true" : "false"}
                    className={`ui-wipe-btn flex min-h-11 items-center justify-between gap-2 rounded-[3px] border px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400 ${
                      active
                        ? "border-teal-400/50 border-l-2 border-l-teal-400 text-teal-200"
                        : "border-transparent text-slate-300 hover:border-slate-800 hover:text-white"
                    }`}
                  >
                    <span className="ui-wipe-label truncate">{item.label}</span>
                    <span
                      className={`font-mono-data shrink-0 rounded-[3px] border px-1.5 py-0.5 text-[10px] ${
                        active
                          ? "border-teal-400/50 bg-teal-500/20 text-teal-200"
                          : "border-slate-800 bg-slate-900 text-slate-400"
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

      {/* Sticky Editorial Operator Footer */}
      <div className="border-t border-slate-800/90 p-4">
        <div className="min-w-0 rounded-[3px] border border-slate-800 bg-[#0b1220] p-3">
          <p className="truncate text-sm font-bold text-white">{session.fullName}</p>
          <p className="truncate text-xs text-slate-400">{session.email}</p>
          <span className="font-mono-data mt-2 inline-flex rounded-[3px] border border-teal-500/40 bg-teal-950/70 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-teal-300 uppercase">
            Peran: {roleLabel}
          </span>
        </div>

        <button
          type="button"
          onClick={handleSignOut}
          disabled={signingOut}
          className="ui-wipe-btn mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-[3px] border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold tracking-[0.16em] text-slate-200 uppercase hover:border-red-400/60 hover:text-red-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400 disabled:opacity-60"
        >
          <span className="ui-wipe-label">
            {signingOut ? "Mengakhiri Sesi..." : "Keluar Sesi"}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="relative isolate min-h-screen bg-[#040710] text-slate-100 lg:flex">
      {/* Subtle 3D Ambient Perspective Backdrop behind all dashboard views */}
      <DashboardAmbientCanvas paused={paused3D} />

      {/* Desktop Fixed Editorial Command Rail */}
      <aside className="relative z-20 hidden w-68 shrink-0 lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Slide-Out Editorial Drawer Overlay */}
      {drawerOpen ? (
        <div
          id="soc-mobile-drawer"
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi SOC"
        >
          <div className="animate-editorial-drawer-left relative z-10 flex w-80 max-w-[88vw] flex-col shadow-2xl">
            <div className="flex items-center justify-between border-r border-b border-slate-800 bg-[#060c18] px-4 py-3">
              <span className="font-mono-data text-[10px] font-semibold tracking-[0.2em] text-teal-400 uppercase">
                Navigasi SOC
              </span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Tutup menu navigasi"
                className="ui-wipe-btn inline-flex min-h-11 min-w-11 items-center justify-center rounded-[3px] border border-slate-700 px-3 text-xs font-bold tracking-wider text-slate-200 uppercase focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                <span className="ui-wipe-label">Tutup</span>
              </button>
            </div>
            <div className="flex-1 overflow-hidden">{sidebarContent}</div>
          </div>
          <button
            type="button"
            aria-label="Tutup latar menu"
            onClick={() => setDrawerOpen(false)}
            className="flex-1 bg-slate-950/70 backdrop-blur-xs"
          />
        </div>
      ) : null}

      {/* Full-Screen Editorial Mega-Menu Overlay (Available from Dashboard Topbar) */}
      <EditorialMegaMenu
        open={megaMenuOpen}
        onClose={() => setMegaMenuOpen(false)}
        sessionSummary={{
          fullName: session.fullName,
          email: session.email,
          roleLabel,
        }}
        onSignOut={handleSignOut}
        signingOut={signingOut}
      />

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        {/* Unified Editorial Topbar */}
        <header className="editorial-header-bar sticky top-0 z-30">
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
            <div className="flex items-center gap-2.5">
              {/* Mobile opens Slide-Out Drawer */}
              <div className="lg:hidden">
                <EditorialBurgerButton
                  open={drawerOpen}
                  onToggle={() => setDrawerOpen((prev) => !prev)}
                  controlsId="soc-mobile-drawer"
                  label="Menu"
                />
              </div>

              {/* Desktop opens Full-Screen Editorial Index Overlay */}
              <div className="hidden lg:block">
                <EditorialBurgerButton
                  open={megaMenuOpen}
                  onToggle={() => setMegaMenuOpen((prev) => !prev)}
                  label="Indeks"
                />
              </div>

              <div className="hidden items-center gap-2 border-l border-slate-800 pl-3 sm:flex">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 animate-pulse rounded-full bg-teal-400"
                />
                <span className="font-mono-data text-[11px] font-semibold tracking-[0.18em] text-slate-300 uppercase">
                  Perimeter Aktif // 5 Modul SOC
                </span>
              </div>
            </div>

            {/* Centered Crest on Mobile/Tablet */}
            <div className="flex items-center justify-center lg:hidden">
              <GuardiansCrest href="/dashboard" compact />
            </div>

            <div className="flex items-center gap-2">
              <ThemeToggle compact />
              <button
                type="button"
                onClick={() => setPaused3D((prev) => !prev)}
                aria-pressed={paused3D}
                className="ui-wipe-btn hidden min-h-11 items-center gap-2 rounded-[3px] border border-slate-700/85 bg-[#060c18]/85 px-3 text-xs font-semibold tracking-[0.16em] text-slate-200 uppercase hover:border-teal-400 hover:text-white focus-visible:outline-2 focus-visible:outline-teal-400 sm:inline-flex"
              >
                <span className="ui-wipe-label inline-flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 rounded-full ${
                      paused3D ? "bg-amber-400" : "bg-teal-400"
                    }`}
                  />
                  <span>{paused3D ? "3D Jeda" : "3D Aktif"}</span>
                </span>
              </button>

              <Link
                href="/"
                className="ui-wipe-btn hidden min-h-11 items-center rounded-[3px] border border-slate-700/85 bg-[#060c18]/85 px-3.5 text-xs font-semibold tracking-[0.16em] text-slate-300 uppercase hover:border-teal-400 hover:text-white focus-visible:outline-2 focus-visible:outline-teal-400 md:inline-flex"
              >
                <span className="ui-wipe-label">Beranda 3D</span>
              </Link>
            </div>
          </div>
        </header>

        {session.isSimulation ? (
          <div
            role="status"
            className="border-b border-amber-500/35 bg-amber-950/55 px-4 py-2.5 text-xs font-medium text-amber-100 backdrop-blur-md sm:px-6"
          >
            <strong className="font-bold text-amber-300">[MODE SIMULASI LOKAL]</strong>{" "}
            Data disimpan persisten di{" "}
            <code className="font-mono-data rounded-[3px] bg-amber-900/60 px-1 text-amber-200">
              .data/sim-store.json
            </code>{" "}
            karena kredensial Supabase pada{" "}
            <code className="font-mono-data rounded-[3px] bg-amber-900/60 px-1 text-amber-200">
              .env.local
            </code>{" "}
            belum diatur. Mode ini diblokir otomatis di produksi.
          </div>
        ) : null}

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
