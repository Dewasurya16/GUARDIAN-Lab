"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { GuardiansCrest } from "@/components/editorial/guardians-crest";
import { ThemeToggle } from "@/components/theme/theme-toggle";

export const EDITORIAL_PRIMARY_NAV = [
  { href: "/", code: "01", label: "Beranda" },
  { href: "/dashboard", code: "02", label: "Ruang Komando" },
  { href: "/dashboard/incidents", code: "03", label: "Insiden SOC" },
  { href: "/dashboard/approvals", code: "04", label: "Gerbang HITL" },
  { href: "/dashboard/audit-logs", code: "05", label: "Log Audit" },
  { href: "/login", code: "06", label: "Autentikasi" },
] as const;

export const EDITORIAL_MODULE_NAV = [
  {
    href: "/dashboard/modules/osint",
    code: "M01",
    tag: "OSINT",
    label: "Threat OSINT Intelligence",
    desc: "DNS, RDAP, URLhaus, VirusTotal & SSRF Guard",
  },
  {
    href: "/dashboard/modules/phishing",
    code: "M02",
    tag: "PHISH",
    label: "Phishing & Email Detector",
    desc: "Typosquatting, SPF/DKIM/DMARC & Spoofing",
  },
  {
    href: "/dashboard/modules/malware-scan",
    code: "M03",
    tag: "FILE",
    label: "Malware & File Scan",
    desc: "Binary Inspector, Entropi, YARA & 70+ AV",
  },
  {
    href: "/dashboard/modules/web-security",
    code: "M04",
    tag: "WEB",
    label: "Web Security Scan",
    desc: "HTTP Header Grade A-F, TLS & urlscan.io",
  },
  {
    href: "/dashboard/modules/os-hardening",
    code: "M05",
    tag: "CIS",
    label: "OS Hardening Audit",
    desc: "Linux/Windows CIS Benchmark & OSV.dev CVE",
  },
] as const;

interface EditorialBurgerButtonProps {
  open: boolean;
  onToggle: () => void;
  controlsId?: string;
  label?: string;
}

/**
 * Animated two-line burger-to-close editorial button with 44x44px hit target
 * and vertical bottom-to-top wipe feedback.
 */
export function EditorialBurgerButton({
  open,
  onToggle,
  controlsId = "guardians-editorial-menu",
  label,
}: EditorialBurgerButtonProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={controlsId}
      aria-label={open ? "Tutup menu navigasi penuh" : "Buka menu navigasi penuh"}
      className="ui-wipe-btn group inline-flex min-h-11 min-w-11 items-center gap-2.5 rounded-[3px] border border-slate-700/85 bg-[#060c18]/80 px-3 text-xs font-semibold tracking-[0.18em] text-white uppercase focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400"
    >
      <span
        aria-hidden="true"
        className="relative flex h-4 w-5 flex-col items-center justify-center"
      >
        <span
          className={`absolute h-[1.5px] w-5 bg-current transition-transform duration-300 ease-out ${
            open ? "translate-y-0 rotate-45" : "-translate-y-1.5"
          }`}
        />
        <span
          className={`absolute h-[1.5px] w-5 bg-current transition-all duration-200 ease-out ${
            open ? "scale-x-0 opacity-0" : "scale-x-100 opacity-100"
          }`}
        />
        <span
          className={`absolute h-[1.5px] w-5 bg-current transition-transform duration-300 ease-out ${
            open ? "translate-y-0 -rotate-45" : "translate-y-1.5"
          }`}
        />
      </span>
      <span className="ui-wipe-label hidden sm:inline">
        {label ?? (open ? "Tutup" : "Menu")}
      </span>
    </button>
  );
}

interface EditorialMegaMenuProps {
  open: boolean;
  onClose: () => void;
  sessionSummary?: {
    fullName: string;
    email: string;
    roleLabel: string;
  };
  onSignOut?: () => void;
  signingOut?: boolean;
}

export function EditorialMegaMenu({
  open,
  onClose,
  sessionSummary,
  onSignOut,
  signingOut = false,
}: EditorialMegaMenuProps) {
  const pathname = usePathname();

  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      id="guardians-editorial-menu"
      role="dialog"
      aria-modal="true"
      aria-label="Navigasi Editorial Penuh GUARDIANS"
      className="editorial-mega-overlay fixed inset-0 z-50 flex flex-col overflow-y-auto"
    >
      {/* Top Overlay Header matching the Centered-Crest Shell */}
      <div className="editorial-header-bar sticky top-0 z-20">
        <div className="mx-auto grid max-w-7xl grid-cols-3 items-center px-4 py-3 sm:px-8">
          <div className="flex items-center justify-start">
            <EditorialBurgerButton open={true} onToggle={onClose} label="Tutup" />
          </div>
          <div className="flex items-center justify-center">
            <GuardiansCrest href="/" onClick={onClose} subtitle="Editorial Index" />
          </div>
          <div className="flex items-center justify-end gap-2">
            <ThemeToggle compact />
          </div>
        </div>
      </div>

      {/* Main Split Editorial Grid */}
      <div className="mx-auto grid w-full max-w-7xl flex-1 items-center gap-12 px-5 py-10 sm:px-10 lg:grid-cols-12 lg:py-12">
        {/* Left: Huge Condensed Uppercase Primary Links */}
        <nav aria-label="Menu utama layar penuh" className="lg:col-span-7">
          <p className="font-mono-data mb-5 text-[11px] font-semibold tracking-[0.24em] text-teal-400 uppercase">
            Navigasi Utama // Perimeter SOC
          </p>
          <ul className="flex flex-col gap-2 sm:gap-3">
            {EDITORIAL_PRIMARY_NAV.map((item, idx) => {
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <li
                  key={item.href}
                  style={{ animationDelay: `${idx * 45}ms` }}
                  className="animate-editorial-menu-item"
                >
                  <Link
                    href={item.href}
                    onClick={onClose}
                    aria-current={active ? "page" : undefined}
                    className={`group inline-flex min-h-12 items-baseline gap-4 transition focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-400 ${
                      active ? "text-teal-400" : "text-white hover:text-teal-300"
                    }`}
                  >
                    <span className="font-mono-data text-xs font-semibold tracking-widest text-slate-500 transition group-hover:text-teal-400">
                      {item.code}
                    </span>
                    <span className="font-editorial text-4xl font-bold leading-[0.96] tracking-tight sm:text-6xl lg:text-[4.4rem]">
                      {item.label}
                    </span>
                    <span
                      aria-hidden="true"
                      className="text-xl text-teal-400 opacity-0 transition-all duration-300 group-hover:translate-x-2 group-hover:opacity-100 sm:text-3xl"
                    >
                      &rarr;
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Right: Structured 1px-Divided 5 Sensor Modules Directory */}
        <aside className="space-y-6 lg:col-span-5">
          <div className="border-t border-slate-800 pt-5">
            <div className="flex items-center justify-between">
              <p className="font-mono-data text-[11px] font-semibold tracking-[0.22em] text-teal-400 uppercase">
                5 Modul Sensor Keamanan
              </p>
              <span className="font-mono-data text-[11px] text-slate-400">
                ESC UNTUK TUTUP
              </span>
            </div>

            <ul className="mt-4 divide-y divide-slate-800 border-y border-slate-800">
              {EDITORIAL_MODULE_NAV.map((mod, idx) => {
                const active = pathname === mod.href;
                return (
                  <li
                    key={mod.href}
                    style={{ animationDelay: `${160 + idx * 45}ms` }}
                    className="animate-editorial-menu-item"
                  >
                    <Link
                      href={mod.href}
                      onClick={onClose}
                      data-active={active ? "true" : "false"}
                      className="ui-wipe-btn group flex min-h-14 items-center justify-between gap-4 px-3 py-3 focus-visible:outline-2 focus-visible:outline-teal-400"
                    >
                      <div className="ui-wipe-label min-w-0">
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono-data text-[10px] font-bold text-teal-400">
                            {mod.code}
                          </span>
                          <span className="truncate text-sm font-bold text-white">
                            {mod.label}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-slate-400">
                          {mod.desc}
                        </p>
                      </div>
                      <span className="font-mono-data shrink-0 rounded-[3px] border border-slate-700 bg-slate-900/90 px-2 py-0.5 text-[10px] font-semibold text-teal-300">
                        {mod.tag}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>

          {sessionSummary ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border border-slate-800 bg-[#0b1220] p-4">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-white">
                  {sessionSummary.fullName}
                </p>
                <p className="truncate text-xs text-slate-400">
                  {sessionSummary.email} &bull; {sessionSummary.roleLabel}
                </p>
              </div>
              {onSignOut ? (
                <button
                  type="button"
                  onClick={onSignOut}
                  disabled={signingOut}
                  className="ui-wipe-btn inline-flex min-h-11 items-center rounded-[3px] border border-slate-700 px-3.5 text-xs font-bold tracking-wider text-slate-200 uppercase hover:border-red-400/60 hover:text-red-200 disabled:opacity-60"
                >
                  <span className="ui-wipe-label">
                    {signingOut ? "Keluar..." : "Keluar Sesi"}
                  </span>
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <a
              href="/api/health"
              className="ui-wipe-btn inline-flex min-h-11 items-center gap-2 rounded-[3px] border border-slate-700 px-4 text-xs font-semibold tracking-wider text-slate-200 uppercase focus-visible:outline-2 focus-visible:outline-teal-400"
            >
              <span className="ui-wipe-label">Diagnostik GET /api/health &rarr;</span>
            </a>
            <p className="font-mono-data text-[11px] text-slate-500">
              OLLAMA LOCAL FAIL-CLOSED &bull; RLS ACTIVE
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
