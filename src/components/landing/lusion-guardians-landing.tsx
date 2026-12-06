"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { GuardiansLogo } from "@/components/brand/guardians-logo";
import {
  FloatingMenuPopover,
  type FloatingMenuLinkItem,
} from "@/components/landing/floating-menu-popover";
import { ScrollReveal3D } from "@/components/landing/scroll-reveal";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { LusionStageCanvas } from "@/components/three/lusion-stage-canvas";
import { scrollFraction } from "@/components/three/scene-math";

export interface LandingQueueNames {
  osint_phishing: string;
  malware_scan: string;
  web_security: string;
  os_hardening: string;
  network_anomaly?: string;
}

export interface SocRegulationLink {
  id: string;
  label: string;
  summary: string;
  href: string;
}

export const SOC_ANALYST_REGULATIONS: readonly SocRegulationLink[] = [
  {
    id: "uu-ite",
    label: "UU ITE (UU No. 1 Tahun 2024)",
    summary: "Mengatur legalitas akses sistem elektronik dan penanganan bukti digital saat investigasi insiden.",
    href: "https://peraturan.bpk.go.id/Details/274494/uu-no-1-tahun-2024",
  },
  {
    id: "uu-pdp",
    label: "UU PDP (UU No. 27 Tahun 2022)",
    summary: "Mewajibkan pelaporan dan penanganan insiden kebocoran data maksimal 3x24 jam.",
    href: "https://peraturan.bpk.go.id/Details/229798/uu-no-27-tahun-2022",
  },
  {
    id: "pp-pste",
    label: "PP No. 71 Tahun 2019 (PP PSTE)",
    summary: "Mengatur kewajiban tata kelola keamanan informasi dan rekam jejak audit penyelenggara sistem elektronik.",
    href: "https://peraturan.bpk.go.id/Details/122030/pp-no-71-tahun-2019",
  },
  {
    id: "perban-bssn-csirt",
    label: "Peraturan BSSN No. 1 Tahun 2024 (CSIRT)",
    summary: "Mengatur mekanisme koordinasi respons insiden siber dan Tim Tanggap Insiden Siber (CSIRT).",
    href: "https://peraturan.bpk.go.id/Details/291240/peraturan-bssn-no-1-tahun-2024",
  },
  {
    id: "kepmenaker-skkni-soc",
    label: "Kepmenaker No. 391 Tahun 2020 (SKKNI SOC)",
    summary: "Menetapkan SKKNI Bidang Security Operations Center yang memuat 20 unit kompetensi utama.",
    href: "https://jdih.kemnaker.go.id/peraturan/detail/1991/keputusan-menteri-ketenagakerjaan-nomor-391-tahun-2020",
  },
  {
    id: "perban-bssn-kkni-soc",
    label: "Peraturan BSSN No. 2 Tahun 2026",
    summary: "Merinci KKNI dan skema sertifikasi Analis Security Operation Center Tingkat 1 (L1 SOC Analyst).",
    href: "https://peraturan.bpk.go.id/Details/353767/peraturan-bssn-no-2-tahun-2026",
  },
  {
    id: "sertifikasi-bnsp",
    label: "Sertifikasi BNSP",
    summary: "Uji kompetensi resmi melalui Lembaga Sertifikasi Profesi (LSP) berlisensi BNSP untuk SOC Analyst.",
    href: "https://bnsp.go.id",
  },
];

interface FeaturedModuleCard {
  slug: string;
  href: string;
  code: string;
  tags: string;
  title: string;
  subtitle: string;
  queueKey?: keyof LandingQueueNames;
  queueLabel?: string;
  accentHex: string;
  policyLabel: string;
  comingSoon?: boolean;
}

const FEATURED_MODULES: FeaturedModuleCard[] = [
  {
    slug: "osint",
    href: "/dashboard/modules/osint",
    code: "01",
    tags: "AKUN · EMAIL · TELEPON · OSINT",
    title: "OSINT Identitas",
    subtitle:
      "Telusuri akun media sosial, email, dan nomor telepon serta tinjau keterkaitannya dalam satu grafik.",
    queueKey: "osint_phishing",
    accentHex: "#9e3d2f",
    policyLabel: "BUKTI PUBLIK + GRAFIK KETERKAITAN",
  },
  {
    slug: "phishing",
    href: "/dashboard/modules/phishing",
    code: "02",
    tags: "TYPOSQUATTING · SPF/DKIM/DMARC · REPLY-TO CHECK",
    title: "Phising & Email Detector",
    subtitle:
      "Deteksi tautan tiruan instansi, spoofing pengirim email, dan evaluasi kegagalan autentikasi header email phising.",
    queueLabel: "guardians-phising",
    accentHex: "#9e3d2f",
    policyLabel: "EMAIL AUTH + LOOKALIKE GUARD",
  },
  {
    slug: "qr-phising",
    href: "/dashboard/qr-phising",
    code: "03",
    tags: "QRIS EMV · KAMERA · GAMBAR & PDF · CEK REPUTASI",
    title: "QR Phising & QRIS Inspector",
    subtitle:
      "Pindai kode QR dan QRIS dari kamera, gambar, atau PDF di browser tanpa membuka tautan, verifikasi nama merchant, serta cek reputasi domain tujuan.",
    queueLabel: "guardians-qr-phising",
    accentHex: "#9e3d2f",
    policyLabel: "QRIS MERCHANT + SAFE DECODE",
  },
  {
    slug: "malware-scan",
    href: "/dashboard/modules/malware-scan",
    code: "04",
    tags: "BINARY INSPECTOR · SHA-256 · MALWAREBAZAAR · VIRUSTOTAL",
    title: "Malware & File Scan",
    subtitle:
      "Unggah berkas aman (tanpa eksekusi) untuk deteksi spoofing ekstensi, entropi, MalwareBazaar, dan 70+ engine VirusTotal.",
    queueKey: "malware_scan",
    accentHex: "#9e3d2f",
    policyLabel: "SAFE BINARY SCAN + 70+ AV",
  },
  {
    slug: "web-security",
    href: "/dashboard/modules/web-security",
    code: "05",
    tags: "OWASP TOP 10 · HTTP HEADERS · TLS & CAA · HTML/SRI",
    title: "Web Security Scan",
    subtitle:
      "Audit pasif berbasis OWASP & ASVS untuk HTTP header (Grade A-F), sertifikat SSL/TLS & cipher, isolasi COOP/CORP, dan reputasi ancaman.",
    queueKey: "web_security",
    accentHex: "#9e3d2f",
    policyLabel: "OWASP PASSIVE AUDIT & THREAT INTEL",
  },
  {
    slug: "os-hardening",
    href: "/dashboard/modules/os-hardening",
    code: "06",
    tags: "CIS BENCHMARK · LINUX/WIN · OSV.DEV CVE · SKRIP PERBAIKAN",
    title: "OS Hardening Audit",
    subtitle:
      "Audit konfigurasi Linux & Windows Server terhadap standar CIS Benchmark secara deterministik plus cek CVE nyata via OSV.dev.",
    queueKey: "os_hardening",
    accentHex: "#9e3d2f",
    policyLabel: "CIS BENCHMARK + SKRIP PERBAIKAN",
  },
  {
    slug: "data-breach",
    href: "/dashboard/modules/data-breach",
    code: "07",
    tags: "OSINTCAT · LUNAR INFOSTEALER · MASKED CREDENTIAL · PDF",
    title: "Data Breach Monitor",
    subtitle:
      "Telusuri kebocoran kredensial dan eksposur infostealer pada domain instansi dengan penyamaran kata sandi otomatis serta ekspor laporan audit cetak.",
    queueLabel: "guardians-data-breach",
    accentHex: "#9e3d2f",
    policyLabel: "LEAK INTEL + LAPORAN PDF",
  },
  {
    slug: "ss7",
    href: "/dashboard/modules/ss7",
    code: "08",
    tags: "SS7 SIGNALING · MAP/CAP AUDIT · TELECOM DEFENSE",
    title: "SS7 Security Scan",
    subtitle:
      "Analisis anomali trafik signaling telekomunikasi SS7 untuk deteksi pelacakan lokasi, intersepsi SMS/OTP, dan spoofing jaringan.",
    queueLabel: "guardians-ss7",
    accentHex: "#9c6b27",
    policyLabel: "COMING SOON · DALAM PENGEMBANGAN",
    comingSoon: true,
  },
];

const FLOATING_MENU_LINKS: ReadonlyArray<FloatingMenuLinkItem> = [
  { href: "/", label: "Beranda", icon: "home" },
  { href: "/dashboard", label: "Ruang Komando SOC", icon: "shield" },
  { href: "/dashboard/kasus", label: "Manajemen Kasus", icon: "alert" },
  { href: "/dashboard/riwayat", label: "Riwayat Pindai", icon: "check" },
  { href: "/dashboard/audit-logs", label: "Log Audit", icon: "file" },
  { href: "/login", label: "Portal Autentikasi", icon: "key" },
  { href: "/login?mode=register", label: "Daftar Akun", icon: "key" },
];

const FOOTER_WORKSPACE_LINKS = [
  { href: "/dashboard", label: "Ringkasan SOC" },
  { href: "/dashboard/riwayat", label: "Riwayat Scan" },
  { href: "/dashboard/kasus", label: "Manajemen Kasus" },
  { href: "/dashboard/audit-logs", label: "Log Audit" },
  { href: "/login", label: "Portal Masuk" },
] as const;

function ArchitecturalModuleCard({
  href,
  comingSoon = false,
  onActivateAccent,
  onResetAccent,
  children,
}: {
  href: string;
  comingSoon?: boolean;
  onActivateAccent: () => void;
  onResetAccent: () => void;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      onMouseEnter={onActivateAccent}
      onFocus={onActivateAccent}
      onMouseLeave={onResetAccent}
      className={`group relative flex h-full flex-col justify-between rounded-lg border bg-surface p-6 transition hover:-translate-y-0.5 ${
        comingSoon
          ? "border-dashed border-hairline hover:border-[var(--status-warn-border)]"
          : "border-hairline hover:border-terracotta"
      }`}
    >
      <div className="flex h-full flex-col justify-between">{children}</div>
    </Link>
  );
}

// Constant identity so React never re-applies it over the values the scroll effect writes.
const HERO_PARALLAX_INITIAL_STYLE = {
  transform: "translate3d(0, 0, 0)",
  willChange: "transform, opacity",
} as const;

export function LusionGuardiansLanding({
  queueNames,
  initialMenuOpen = false,
}: {
  queueNames: LandingQueueNames;
  initialMenuOpen?: boolean;
}) {
  const pathname = usePathname() ?? "/";
  const [menuOpen, setMenuOpen] = useState(initialMenuOpen);
  const [paused3D, setPaused3D] = useState(false);
  const [activeAccent, setActiveAccent] = useState("#9e3d2f");
  const [pulseSignal, setPulseSignal] = useState(0);
  const heroRef = useRef<HTMLDivElement | null>(null);
  const progressRingRef = useRef<SVGRectElement | null>(null);
  const progressLabelRef = useRef<HTMLSpanElement | null>(null);
  const menuWrapperRef = useRef<HTMLDivElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setPaused3D(true);
    }
  }, []);

  // Scroll used to set two pieces of state per scroll event, re-rendering the whole landing tree
  // (12-17 fps on throttled phones). Now one update per animation frame writes the hero parallax and
  // the back-to-top progress straight to the DOM, so scrolling never re-renders React.
  useEffect(() => {
    let maxScroll = 0;
    let frame = 0;
    let shownPercent = -1;
    const measure = () => {
      maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    };
    const apply = () => {
      frame = 0;
      const y = window.scrollY;
      const hero = heroRef.current;
      if (hero) {
        const exit = Math.min(1, Math.max(0, y) / 560);
        hero.style.transform = `translate3d(0, ${(-exit * 28).toFixed(1)}px, 0)`;
        hero.style.opacity = String(Math.max(0.2, 1 - exit * 0.65));
      }
      const percent = Math.round(scrollFraction(y, maxScroll) * 100);
      if (percent !== shownPercent) {
        shownPercent = percent;
        progressRingRef.current?.setAttribute("stroke-dashoffset", String(100 - percent));
        if (progressLabelRef.current) {
          progressLabelRef.current.textContent = String(percent).padStart(2, "0");
        }
      }
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(apply);
    };
    const onResize = () => {
      measure();
      schedule();
    };
    const pageSizeObserver = new ResizeObserver(onResize);
    pageSizeObserver.observe(document.body);
    measure();
    apply();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      window.cancelAnimationFrame(frame);
      pageSizeObserver.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        menuWrapperRef.current &&
        !menuWrapperRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);
  function triggerPulse(accent?: string) {
    if (accent) setActiveAccent(accent);
    setPulseSignal((prev) => prev + 1);
  }

  function scrollToSection(id: string) {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function scrollToTop() {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: prefersReduced ? "auto" : "smooth" });
  }

  return (
    <div className="relative isolate min-h-screen bg-canvas text-ink">
      {/* Architectural 3D Wireframe Stage (click the 3D orb directly to fire sonar) */}
      <LusionStageCanvas
        paused={paused3D}
        accentHex={activeAccent}
        pulseSignal={pulseSignal}
        onReactorClick={() => {
          setActiveAccent("#9e3d2f");
          setPaused3D(false);
        }}
      />

      {/* Matte directional readability scrim */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[1] bg-gradient-to-r from-[#040710]/92 via-[#040710]/52 to-transparent"
      />

      {/* Architectural Hairline Header */}
      <header className="fixed inset-x-0 top-0 z-40 border-b border-hairline bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-3 py-3 sm:px-8">
          <Link
            href="/"
            aria-label="Beranda GUARDIANS"
            className="inline-flex min-h-11 items-center"
          >
            {/* Smaller lockup on phones so the header row still fits a 320px screen. */}
            <span className="sm:hidden">
              <GuardiansLogo size="sm" />
            </span>
            <span className="hidden sm:block">
              <GuardiansLogo size="md" />
            </span>
          </Link>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <ThemeToggle
              compact
              scene3D={{
                paused: paused3D,
                onToggle: () => setPaused3D((prev) => !prev),
              }}
            />

            {/* Hidden on phones: the row overflowed and pushed Menu off-screen; the menu links to /dashboard. */}
            <Link
              href="/dashboard"
              className="group hidden min-h-11 items-center gap-2 rounded-full border border-hairline bg-surface px-3.5 text-xs font-bold tracking-[0.12em] text-ink uppercase transition hover:border-terracotta hover:bg-tag sm:inline-flex md:px-4"
            >
              <span className="md:hidden">Panel Keamanan</span>
              <span className="hidden md:inline">Buka Panel Keamanan</span>
              <span
                aria-hidden="true"
                className="text-terracotta transition-transform duration-150 group-hover:translate-x-0.5"
              >
                &rarr;
              </span>
            </Link>

            <Link
              href="/login"
              className="btn-editorial-primary inline-flex min-h-11 items-center rounded-full px-3.5 text-xs font-bold tracking-[0.14em] uppercase transition sm:px-4"
            >
              Login
            </Link>

            <div ref={menuWrapperRef} className="relative">
              <button
                ref={menuButtonRef}
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-expanded={menuOpen}
                aria-controls="guardians-floating-menu"
                className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full border border-hairline bg-surface px-3 text-xs font-bold tracking-[0.14em] text-ink uppercase transition hover:border-terracotta hover:bg-tag sm:px-4 ${
                  menuOpen ? "floating-menu-trigger-open" : ""
                }`}
              >
                <span className="sr-only sm:not-sr-only">{menuOpen ? "Tutup" : "Menu"}</span>
                <span aria-hidden="true" className="flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-stone" />
                  <span className="h-1.5 w-1.5 rounded-full bg-terracotta" />
                </span>
              </button>

              {menuOpen ? (
                <FloatingMenuPopover
                  id="guardians-floating-menu"
                  links={FLOATING_MENU_LINKS}
                  currentPath={pathname}
                  onClose={() => setMenuOpen(false)}
                />
              ) : null}
            </div>
          </div>
        </div>
      </header>

      <main className="relative z-10">
        {/* ACT 1: ARCHITECTURAL EDITORIAL HERO */}
        <section
          id="act-hero"
          className="mx-auto flex min-h-[88vh] max-w-6xl items-center px-4 pt-28 pb-12 sm:px-8"
        >
          <div
            ref={heroRef}
            style={HERO_PARALLAX_INITIAL_STYLE}
            className="grid w-full items-center gap-10 py-8 lg:grid-cols-12"
          >
            <div className="max-w-xl space-y-6 lg:col-span-6">
              <h1 className="text-4xl font-bold tracking-tight text-ink sm:text-5xl lg:text-[3.35rem] lg:leading-[1.08]">
                Pusat Deteksi Ancaman dan Forensik Siber Terpadu
              </h1>

              <p className="max-w-[60ch] text-base leading-relaxed text-stone sm:text-lg">
                Analisis tautan mencurigakan, periksa berkas berisiko tanpa eksekusi, dan evaluasi
                keamanan server dari satu ruang kerja terstruktur. Dirancang dengan kendali penuh
                atas privasi data dan jejak audit untuk setiap aksi.
              </p>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => scrollToSection("act-modules")}
                  aria-label="Gulir ke bagian 8 Modul Keamanan Utama"
                  className="group inline-flex min-h-11 items-center gap-2.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 py-2.5 text-ink transition hover:border-terracotta hover:bg-[var(--badge-bg)]"
                >
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full bg-terracotta"
                  />
                  <span className="font-mono-data text-xs font-semibold tracking-[0.14em] uppercase">
                    Jelajahi 8 Modul
                  </span>
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width={14}
                    height={14}
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                    className="shrink-0 text-terracotta transition-transform duration-200 group-hover:translate-y-0.5"
                  >
                    <path
                      d="M8 3.5V12.5M4.5 9L8 12.5L11.5 9"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="square"
                      strokeLinejoin="miter"
                    />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* 8 MODUL KEAMANAN UTAMA */}
        <section id="act-modules" className="mx-auto max-w-6xl px-4 pt-14 pb-12 sm:px-8 sm:pt-16 sm:pb-14">
          <ScrollReveal3D direction="up">
            <div className="flex flex-col gap-3 border-b border-hairline pb-6 md:flex-row md:items-end md:justify-between">
              <div>
                <h2 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
                  8 Modul Keamanan Utama
                </h2>
              </div>
              <p className="font-mono-data text-xs tracking-[0.14em] text-stone uppercase">
                7 Aktif · 1 Terjadwal
              </p>
            </div>
          </ScrollReveal3D>

          <div className="mt-8 grid gap-5 md:grid-cols-2">
            {FEATURED_MODULES.map((mod, idx) => {
              const queueBadgeText =
                mod.queueLabel ?? (mod.queueKey ? queueNames[mod.queueKey] : undefined);
              return (
                <ScrollReveal3D
                  key={mod.slug}
                  direction={idx % 2 === 0 ? "left" : "right"}
                  delayMs={idx * 70}
                >
                  <ArchitecturalModuleCard
                    href={mod.href}
                    comingSoon={mod.comingSoon}
                    onActivateAccent={() => triggerPulse(mod.accentHex)}
                    onResetAccent={() => setActiveAccent("#9e3d2f")}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`font-mono-data text-2xl font-bold tracking-tight ${
                              mod.comingSoon ? "text-[var(--status-warn-text)]" : "text-terracotta"
                            }`}
                          >
                            {mod.code}
                          </span>
                          {mod.comingSoon ? (
                            <span className="font-mono-data rounded-full border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-[var(--status-warn-text)] uppercase">
                              Coming Soon
                            </span>
                          ) : null}
                        </div>
                        {queueBadgeText ? (
                          <span className="font-mono-data rounded border border-hairline bg-tag px-2.5 py-1 text-[11px] font-medium text-ink">
                            {queueBadgeText}
                          </span>
                        ) : null}
                      </div>

                      <span
                        className={`font-mono-data mt-4 inline-block rounded border px-2 py-0.5 text-[10px] font-semibold tracking-[0.14em] uppercase ${
                          mod.comingSoon
                            ? "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]"
                            : "border-hairline bg-tag text-stone"
                        }`}
                      >
                        {mod.policyLabel}
                      </span>

                      <h3 className="mt-3 text-xl font-bold text-ink transition group-hover:text-terracotta">
                        {mod.title}
                      </h3>

                      <p className="mt-2 text-sm leading-relaxed text-stone">
                        {mod.subtitle}
                      </p>
                    </div>

                    <div className="mt-6 flex items-center justify-between gap-3 border-t border-hairline pt-4">
                      <p className="font-mono-data truncate text-[11px] tracking-[0.12em] text-stone">
                        {mod.tags}
                      </p>
                      {mod.comingSoon ? (
                        <span className="font-mono-data inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 text-[10px] font-semibold tracking-wider text-[var(--status-warn-text)] uppercase">
                          <span>Segera</span>
                          <span aria-hidden="true">&rarr;</span>
                        </span>
                      ) : (
                        <span
                          aria-hidden="true"
                          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-hairline bg-canvas text-sm text-ink transition group-hover:translate-x-0.5 group-hover:border-terracotta group-hover:bg-terracotta group-hover:text-terracotta-fg"
                        >
                          &rarr;
                        </span>
                      )}
                    </div>
                  </ArchitecturalModuleCard>
                </ScrollReveal3D>
              );
            })}
          </div>
        </section>

        {/* ARCHITECTURAL BACK-TO-TOP HORIZON DIVIDER */}
        <div className="mx-auto max-w-6xl px-4 pb-12 sm:px-8 sm:pb-14">
          <div className="flex items-center gap-4 sm:gap-6">
            <span
              aria-hidden="true"
              className="h-px flex-1 bg-gradient-to-r from-transparent via-[var(--border-hairline)] to-[var(--border-strong)]"
            />
            <button
              type="button"
              onClick={scrollToTop}
              aria-label="Kembali ke puncak halaman"
              className="group inline-flex min-h-12 shrink-0 items-center gap-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2 text-ink transition hover:border-terracotta hover:bg-[var(--badge-bg)] sm:px-5"
            >
              <span className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width={32}
                  height={32}
                  viewBox="0 0 32 32"
                  fill="none"
                  aria-hidden="true"
                  className="absolute inset-0"
                >
                  <rect
                    x="1.5"
                    y="1.5"
                    width="29"
                    height="29"
                    rx="5"
                    stroke="var(--border-hairline)"
                    strokeWidth="1.5"
                  />
                  <rect
                    x="1.5"
                    y="1.5"
                    width="29"
                    height="29"
                    rx="5"
                    stroke="var(--accent-primary)"
                    strokeWidth="1.75"
                    pathLength={100}
                    strokeDasharray={100}
                    ref={progressRingRef}
                    strokeDashoffset={100}
                    className="transition-[stroke-dashoffset] duration-150"
                  />
                </svg>
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width={15}
                  height={15}
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                  className="relative text-terracotta transition-transform duration-200 group-hover:-translate-y-0.5"
                >
                  <path
                    d="M8 12.5V3.5M4.25 7.25L8 3.5L11.75 7.25"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="square"
                    strokeLinejoin="miter"
                  />
                </svg>
              </span>

              <span className="flex flex-col items-start leading-none text-left">
                <span className="font-mono-data text-[11px] font-bold tracking-[0.16em] text-ink uppercase">
                  Kembali ke Atas
                </span>
                <span className="font-mono-data tabular-nums mt-1 text-[10px] tracking-[0.1em] text-stone uppercase">
                  <span ref={progressLabelRef}>00</span>% · Puncak Halaman
                </span>
              </span>
            </button>
            <span
              aria-hidden="true"
              className="h-px flex-1 bg-gradient-to-l from-transparent via-[var(--border-hairline)] to-[var(--border-strong)]"
            />
          </div>
        </div>
      </main>

      {/* EDITORIAL ARCHITECTURAL FOOTER (Public-Safe Institutional & Legal Information Only) */}
      <footer className="relative z-10 border-t border-hairline bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-8">
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-12">
            {/* Column 1: Brand & Authorized Use Governance Notice */}
            <div className="lg:col-span-3">
              <GuardiansLogo size="md" />
              <p className="mt-3 text-xs leading-relaxed text-stone">
                Platform terpadu untuk deteksi ancaman, pemeriksaan keamanan pasif, dan dokumentasi
                insiden siber secara terstruktur.
              </p>
              <div className="mt-4 rounded-md border border-hairline bg-[var(--bg-base)] p-3">
                <p className="font-mono-data text-[10px] font-semibold tracking-[0.14em] text-ink uppercase">
                  Akses &amp; Penggunaan Sah
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-stone">
                  Diperuntukkan bagi personel berwenang pada aset yang sah. Seluruh aktivitas
                  pemeriksaan dicatat dalam jejak audit.
                </p>
              </div>
            </div>

            {/* Column 2: Workspace Navigation & SOC Regulations */}
            <div className="lg:col-span-4">
              <p className="font-mono-data text-[11px] font-semibold tracking-[0.16em] text-ink uppercase">
                Navigasi
              </p>
              <ul className="mt-3.5 space-y-2.5 text-sm text-stone">
                {FOOTER_WORKSPACE_LINKS.map((item) => (
                  <li key={item.href}>
                    <Link href={item.href} className="transition hover:text-terracotta">
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>

              <p className="font-mono-data mt-8 text-xs font-semibold tracking-[0.16em] text-ink uppercase">
                Dasar Regulasi SOC Analyst
              </p>
              <ul className="mt-3 space-y-2 text-sm text-stone">
                {SOC_ANALYST_REGULATIONS.map((reg) => (
                  <li key={reg.id}>
                    <a
                      href={reg.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={reg.summary}
                      className="group inline-flex items-baseline gap-1.5 leading-snug transition hover:text-terracotta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta"
                    >
                      <span>{reg.label}</span>
                      <span
                        aria-hidden="true"
                        className="font-mono-data shrink-0 text-[11px] opacity-60 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-terracotta group-hover:opacity-100"
                      >
                        &#8599;
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            {/* Column 3: 8 Security Modules (balanced 2x4 grid) */}
            <div className="lg:col-span-5">
              <p className="font-mono-data text-[11px] font-semibold tracking-[0.16em] text-ink uppercase">
                8 Modul Keamanan
              </p>
              <ul className="mt-3.5 grid gap-x-6 gap-y-2.5 text-sm text-stone sm:grid-cols-2">
                {FEATURED_MODULES.map((mod) => (
                  <li key={mod.slug}>
                    <Link
                      href={mod.href}
                      className="inline-flex items-center gap-2 transition hover:text-terracotta"
                    >
                      <span>{mod.title}</span>
                      {mod.comingSoon ? (
                        <span className="font-mono-data rounded border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--status-warn-text)] uppercase">
                          Soon
                        </span>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-hairline pt-6 text-xs text-stone">
            <p className="font-mono-data">Kelompok 1 IT Bootcamp 2026</p>
            <p className="font-mono-data text-[11px] text-stone">
              Penggunaan Resmi · Pemeriksaan Pasif Terkontrol
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
