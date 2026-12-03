"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { DashboardAmbientCanvas } from "@/components/three/dashboard-ambient-canvas";
import type { AnalystSession } from "@/lib/auth/session";

const CORE_NAV_ITEMS = [
  { href: "/dashboard", label: "Ringkasan SOC", code: "01", exact: true },
  { href: "/dashboard/incidents", label: "Insiden Keamanan", code: "02", exact: false },
  { href: "/dashboard/approvals", label: "Persetujuan HITL", code: "03", exact: false },
  { href: "/dashboard/audit-logs", label: "Log Audit", code: "04", exact: false },
] as const;

interface ModuleNavItem {
  href: string;
  label: string;
  tag: string;
  comingSoon?: boolean;
}

const MODULE_NAV_ITEMS: readonly ModuleNavItem[] = [
  { href: "/dashboard/modules/osint", label: "Threat OSINT", tag: "OSINT" },
  { href: "/dashboard/modules/phishing", label: "Phishing & Email", tag: "PHISH" },
  { href: "/dashboard/modules/malware-scan", label: "Malware & Forensics", tag: "DFIR" },
  { href: "/dashboard/modules/web-security", label: "Web Security Scan", tag: "WEB" },
  { href: "/dashboard/modules/os-hardening", label: "OS Hardening & DFIR", tag: "CIS+" },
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
    <div className="flex h-full flex-col border-r border-slate-800/90 bg-[#060b16]/95 text-slate-100 backdrop-blur-xl">
      <div className="border-b border-slate-800/90 px-5 py-5">
        <Link href="/" className="inline-flex items-center gap-2.5">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-teal-400/50 bg-teal-500/15 font-mono text-xs font-bold text-teal-300">
            G
          </span>
          <div>
            <p className="text-xs font-extrabold tracking-[0.2em] text-white uppercase">
              GUARDIANS
            </p>
            <p className="font-mono-data text-[10px] text-teal-400 uppercase">
              Hybrid SOC Command
            </p>
          </div>
        </Link>
      </div>

      <nav
        aria-label="Navigasi utama SOC"
        className="flex-1 space-y-6 overflow-y-auto px-3 py-4"
      >
        <div>
          <p className="font-mono-data px-3 text-[10px] font-semibold tracking-widest text-slate-500 uppercase">
            Operasi Utama
          </p>
          <ul className="mt-2 space-y-1">
            {CORE_NAV_ITEMS.map((item) => {
              const active = isActiveLink(item.href, item.exact);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => setDrawerOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-11 items-center justify-between rounded-lg px-3 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400 ${
                      active
                        ? "border border-teal-400/40 bg-teal-500/15 text-teal-200"
                        : "border border-transparent text-slate-300 hover:bg-slate-800/70 hover:text-white"
                    }`}
                  >
                    <span>{item.label}</span>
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

        <div>
          <p className="font-mono-data px-3 text-[10px] font-semibold tracking-widest text-slate-500 uppercase">
            6 Modul Sensor
          </p>
          <ul className="mt-2 space-y-1">
            {MODULE_NAV_ITEMS.map((item) => {
              const active = isActiveLink(item.href, true);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => setDrawerOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-11 items-center justify-between gap-2 rounded-lg px-3 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400 ${
                      active
                        ? "border border-teal-400/40 bg-teal-500/15 text-teal-200"
                        : item.comingSoon
                          ? "border border-dashed border-slate-800/80 text-slate-400 hover:border-amber-500/40 hover:bg-slate-800/50 hover:text-slate-200"
                          : "border border-transparent text-slate-300 hover:bg-slate-800/70 hover:text-white"
                    }`}
                  >
                    <span className="truncate">{item.label}</span>
                    <span
                      className={`font-mono-data shrink-0 rounded px-1.5 py-0.5 text-[10px] ${
                        item.comingSoon
                          ? "border border-amber-500/40 bg-amber-950/60 font-semibold text-amber-300"
                          : active
                            ? "bg-teal-500/25 text-teal-200"
                            : "bg-slate-900 text-slate-400"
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

      <div className="border-t border-slate-800/90 p-4">
        <div className="min-w-0 rounded-lg border border-slate-800 bg-[#0b1220] p-3">
          <p className="truncate text-sm font-semibold text-white">{session.fullName}</p>
          <p className="truncate text-xs text-slate-400">{session.email}</p>
          <span className="mt-2 inline-flex rounded border border-teal-500/40 bg-teal-950/70 px-2 py-0.5 text-[11px] font-semibold text-teal-300">
            {session.role === "admin" ? "Peran: Admin SOC" : "Peran: SOC Analyst"}
          </span>
        </div>

        <button
          type="button"
          onClick={handleSignOut}
          disabled={signingOut}
          className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-200 transition hover:border-red-400/60 hover:bg-red-950/50 hover:text-red-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400 disabled:opacity-60"
        >
          {signingOut ? "Mengakhiri Sesi..." : "Keluar Sesi"}
        </button>
      </div>
    </div>
  );

  return (
    <div className="relative isolate min-h-screen bg-[#040710] text-slate-100 lg:flex">
      {/* Subtle 3D Ambient Perspective Backdrop behind all dashboard views */}
      <DashboardAmbientCanvas paused={paused3D} />

      {/* Desktop Fixed Command Rail */}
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
          <div className="relative z-10 flex w-72 max-w-[85vw] flex-col shadow-2xl">
            <div className="flex items-center justify-end border-r border-slate-800 bg-[#060b16] px-3 pt-3">
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Tutup menu navigasi"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-sm font-semibold text-slate-200 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-teal-400"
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
            className="flex-1 bg-slate-950/75 backdrop-blur-xs"
          />
        </div>
      ) : null}

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        {/* Unified Command Topbar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-800/90 bg-[#060b16]/85 px-4 py-2.5 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-expanded={drawerOpen}
              aria-label="Buka menu navigasi"
              className="inline-flex min-h-11 items-center rounded-md border border-slate-700 bg-slate-900 px-3 text-sm font-semibold text-slate-100 hover:border-teal-400 lg:hidden"
            >
              Menu SOC
            </button>
            <div className="hidden items-center gap-2 sm:flex">
              <span
                aria-hidden="true"
                className="h-2 w-2 animate-pulse rounded-full bg-teal-400"
              />
              <span className="font-mono-data text-xs font-semibold tracking-wider text-slate-300 uppercase">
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
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-700 bg-slate-900/90 px-3.5 text-xs font-semibold tracking-wider text-slate-200 uppercase transition hover:border-teal-400 hover:text-white"
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  paused3D ? "bg-amber-400" : "bg-teal-400"
                }`}
              />
              <span>{paused3D ? "3D Jeda" : "3D Aktif"}</span>
            </button>

            <Link
              href="/"
              className="hidden min-h-11 items-center rounded-full border border-slate-700 bg-slate-900/90 px-3.5 text-xs font-semibold tracking-wider text-slate-300 uppercase transition hover:border-slate-500 hover:text-white sm:inline-flex"
            >
              Beranda 3D
            </Link>
          </div>
        </header>

        {session.isSimulation ? (
          <div
            role="status"
            className="border-b border-amber-500/35 bg-amber-950/55 px-4 py-2.5 text-xs font-medium text-amber-100 backdrop-blur-md sm:px-6"
          >
            <strong className="font-bold text-amber-300">[MODE SIMULASI LOKAL]</strong>{" "}
            Data disimpan persisten di{" "}
            <code className="font-mono-data rounded bg-amber-900/60 px-1 text-amber-200">
              .data/sim-store.json
            </code>{" "}
            karena kredensial Supabase pada{" "}
            <code className="font-mono-data rounded bg-amber-900/60 px-1 text-amber-200">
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
