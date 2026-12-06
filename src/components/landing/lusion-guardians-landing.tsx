"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { GuardiansLogo } from "@/components/brand/guardians-logo";
import { ScrollReveal3D } from "@/components/landing/scroll-reveal";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { LusionStageCanvas } from "@/components/three/lusion-stage-canvas";

export interface LandingQueueNames {
  osint_phishing: string;
  malware_scan: string;
  web_security: string;
  os_hardening: string;
  network_anomaly?: string;
}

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

const FLOATING_MENU_LINKS = [
  { href: "/", label: "Beranda" },
  { href: "/dashboard", label: "Ruang Komando SOC" },
  { href: "/dashboard/audit-logs", label: "Log Audit" },
  { href: "/login", label: "Portal Autentikasi" },
  { href: "/login?mode=register", label: "Daftar Akun" },
] as const;

const SCROLL_CHAPTERS = [
  { id: "act-hero", label: "01 PERIMETER" },
  { id: "act-manifesto", label: "02 KEDAULATAN" },
  { id: "act-modules", label: "03 8 MODUL" },
  { id: "act-command", label: "04 SOC OPS" },
] as const;

const TICKER_ITEMS = [
  "OLLAMA LOCAL FAIL-CLOSED",
  "RFC1918 SOVEREIGN GUARD",
  "ZERO ACTIVE SCAN FROM AI",
  "BULLMQ ISOLATED SANDBOX",
  "SUPABASE ROW-LEVEL SECURITY",
  "ZERO SHELL EXEC FROM LLM",
] as const;

function RegistrationCrosses({ count = 4 }: { count?: number }) {
  return (
    <div
      aria-hidden="true"
      className="flex w-full items-center justify-between text-stone opacity-70 select-none"
    >
      {Array.from({ length: count }).map((_, index) => (
        <span key={index} className="font-mono-data text-xs leading-none">
          +
        </span>
      ))}
    </div>
  );
}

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

export function LusionGuardiansLanding({
  queueNames,
}: {
  queueNames: LandingQueueNames;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [paused3D, setPaused3D] = useState(false);
  const [activeAccent, setActiveAccent] = useState("#9e3d2f");
  const [pulseSignal, setPulseSignal] = useState(0);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [scrollY, setScrollY] = useState(0);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setPaused3D(true);
    }
  }, []);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      const maxScroll = Math.max(
        document.documentElement.scrollHeight - window.innerHeight,
        1,
      );
      setScrollY(y);
      setScrollProgress(Math.max(0, Math.min(1, y / maxScroll)));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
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

  const showBackToTop = scrollY > 360 && !menuOpen && scrollProgress < 0.96;
  const scrollPercent = Math.round(scrollProgress * 100);

  const heroExitProgress = Math.min(1, scrollY / 560);
  const heroParallaxStyle = {
    transform: `translate3d(0, ${(-heroExitProgress * 28).toFixed(1)}px, 0)`,
    opacity: Math.max(0.2, 1 - heroExitProgress * 0.65),
    willChange: "transform, opacity" as const,
  };

  const activeChapterIndex =
    scrollProgress < 0.22 ? 0 : scrollProgress < 0.52 ? 1 : scrollProgress < 0.8 ? 2 : 3;

  return (
    <div className="relative isolate min-h-screen bg-canvas text-ink">
      {/* Architectural 3D Wireframe Stage */}
      <LusionStageCanvas
        paused={paused3D}
        accentHex={activeAccent}
        pulseSignal={pulseSignal}
      />

      {/* Matte directional readability scrim */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[1] bg-gradient-to-r from-[#040710]/92 via-[#040710]/52 to-transparent"
      />

      {/* Right-Edge Editorial Chapter Index */}
      <aside
        aria-label="Indikator progres scroll"
        className="fixed top-1/2 right-4 z-30 hidden -translate-y-1/2 flex-col items-end gap-3 xl:flex"
      >
        <span className="tabular-nums font-mono-data text-[10px] font-semibold tracking-[0.18em] text-terracotta">
          {String(Math.round(scrollProgress * 100)).padStart(2, "0")}%
        </span>

        <div className="h-28 w-[3px] overflow-hidden rounded-full bg-hairline">
          <div
            className="w-full rounded-full bg-terracotta transition-transform duration-100"
            style={{
              height: "100%",
              transform: `scaleY(${Math.max(0.06, scrollProgress)})`,
              transformOrigin: "top",
            }}
          />
        </div>

        <nav className="flex flex-col items-end gap-1.5">
          {SCROLL_CHAPTERS.map((chap, idx) => {
            const active = idx === activeChapterIndex;
            return (
              <button
                key={chap.id}
                type="button"
                onClick={() => scrollToSection(chap.id)}
                className={`font-mono-data rounded px-2 py-0.5 text-[10px] font-semibold tracking-[0.14em] transition ${
                  active
                    ? "border border-[var(--accent-tint-border)] bg-[var(--accent-tint-bg)] text-[var(--accent-tint-text)]"
                    : "text-stone hover:text-ink"
                }`}
              >
                {chap.label}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Architectural Hairline Header */}
      <header className="fixed inset-x-0 top-0 z-40 border-b border-hairline bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-8">
          <Link
            href="/"
            aria-label="Beranda GUARDIANS"
            className="inline-flex min-h-11 items-center"
          >
            <GuardiansLogo size="md" />
          </Link>

          <div className="flex items-center gap-2">
            <ThemeToggle compact />
            <button
              type="button"
              onClick={() => triggerPulse("#9e3d2f")}
              className="hidden min-h-11 items-center gap-1.5 rounded-full border border-hairline bg-canvas px-3.5 text-xs font-semibold tracking-[0.14em] text-ink uppercase transition hover:border-terracotta hover:bg-tag md:inline-flex"
            >
              <span>Picu Sonar</span>
            </button>

            <button
              type="button"
              onClick={() => setPaused3D((prev) => !prev)}
              aria-pressed={paused3D}
              aria-label={paused3D ? "Aktifkan animasi 3D" : "Jeda animasi 3D"}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-hairline bg-surface px-3.5 text-xs font-semibold tracking-[0.14em] text-ink uppercase transition hover:border-terracotta hover:bg-tag"
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  paused3D ? "bg-stone" : "bg-terracotta"
                }`}
              />
              <span className="hidden sm:inline">{paused3D ? "3D Jeda" : "3D Aktif"}</span>
            </button>

            <Link
              href="/dashboard"
              className="btn-editorial-primary group hidden min-h-11 items-center gap-2 rounded-full px-4 text-xs font-bold tracking-[0.14em] uppercase transition sm:inline-flex"
            >
              <span>Buka SOC</span>
              <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">
                &rarr;
              </span>
            </Link>

            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-controls="guardians-floating-menu"
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-hairline bg-surface px-4 text-xs font-bold tracking-[0.14em] text-ink uppercase transition hover:border-terracotta hover:bg-tag"
            >
              <span>{menuOpen ? "Tutup" : "Menu"}</span>
              <span aria-hidden="true" className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-stone" />
                <span className="h-1.5 w-1.5 rounded-full bg-terracotta" />
              </span>
            </button>
          </div>
        </div>

        {/* Floating Architectural Menu Drawer */}
        {menuOpen ? (
          <div
            id="guardians-floating-menu"
            role="dialog"
            aria-label="Menu navigasi GUARDIANS"
            className="mx-auto max-w-6xl px-4 pb-4 sm:px-8"
          >
            <div className="ml-auto w-full max-w-sm rounded-lg border border-hairline bg-surface p-4">
              <ul className="space-y-1">
                {FLOATING_MENU_LINKS.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setMenuOpen(false)}
                      className="group flex min-h-11 items-center justify-between rounded-md px-3.5 py-2 text-sm font-semibold text-ink transition hover:bg-tag"
                    >
                      <span>{item.label}</span>
                      <span aria-hidden="true" className="text-stone group-hover:text-ink">
                        &rarr;
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>

              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-hairline pt-3">
                <Link
                  href="/dashboard/modules/osint"
                  onClick={() => setMenuOpen(false)}
                  className="btn-editorial-primary flex min-h-11 items-center justify-center rounded-md px-3 text-xs font-bold tracking-[0.12em] uppercase transition"
                >
                  OSINT Identitas
                </Link>
                <a
                  href="/api/health"
                  className="flex min-h-11 items-center justify-center rounded-md border border-hairline bg-canvas px-3 text-xs font-bold tracking-[0.12em] text-ink uppercase transition hover:border-terracotta hover:bg-tag"
                >
                  Health API
                </a>
              </div>
            </div>
          </div>
        ) : null}
      </header>

      <main className="relative z-10">
        {/* ACT 1: ARCHITECTURAL EDITORIAL HERO */}
        <section
          id="act-hero"
          className="mx-auto flex min-h-screen max-w-6xl flex-col justify-between px-4 pt-28 pb-8 sm:px-8"
        >
          <div
            style={heroParallaxStyle}
            className="my-auto grid items-center gap-10 py-8 lg:grid-cols-12"
          >
            <div className="max-w-xl space-y-6 lg:col-span-6">
              <p className="font-mono-data inline-flex items-center gap-2 rounded border border-hairline bg-tag px-3 py-1 text-[11px] font-semibold tracking-[0.2em] text-stone uppercase">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-terracotta" />
                Act 01 // Sovereign Hybrid Perimeter
              </p>

              <h1 className="text-4xl font-bold tracking-tight text-ink sm:text-5xl lg:text-[3.35rem] lg:leading-[1.08]">
                Pusat Deteksi Ancaman dan Forensik Siber Terpadu
              </h1>

              <p className="max-w-[60ch] text-base leading-relaxed text-stone sm:text-lg">
                Analisis tautan mencurigakan, periksa berkas berisiko tanpa eksekusi, dan evaluasi
                keamanan server dari satu ruang kerja terstruktur. Dirancang dengan kendali penuh
                atas privasi data dan jejak audit untuk setiap aksi.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href="/dashboard"
                  className="btn-editorial-primary group inline-flex min-h-11 items-center gap-2.5 rounded-full px-6 py-3 text-xs font-bold tracking-[0.14em] uppercase transition"
                >
                  <span>Buka Panel Keamanan</span>
                  <span aria-hidden="true" className="transition-transform group-hover:translate-x-1">
                    &rarr;
                  </span>
                </Link>

                <Link
                  href="/login"
                  className="inline-flex min-h-11 items-center rounded-full border border-hairline bg-surface px-6 py-3 text-xs font-semibold tracking-[0.14em] text-ink uppercase transition hover:border-terracotta hover:bg-tag"
                >
                  Autentikasi Analis
                </Link>
              </div>
            </div>

            <div className="hidden lg:col-span-6 lg:flex lg:flex-col lg:items-end lg:justify-end">
              <div className="mt-80 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => triggerPulse("#9e3d2f")}
                  className="font-mono-data inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full border border-hairline bg-surface px-3.5 text-[11px] font-semibold text-ink transition hover:border-terracotta hover:bg-tag"
                >
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-terracotta" />
                  Inti Ollama Lokal
                </button>
                <button
                  type="button"
                  onClick={() => triggerPulse("#6b6359")}
                  className="font-mono-data inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full border border-hairline bg-surface px-3.5 text-[11px] font-semibold text-ink transition hover:border-terracotta hover:bg-tag"
                >
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-stone" />
                  Sensor OSINT
                </button>
                <button
                  type="button"
                  onClick={() => triggerPulse("#9c6b27")}
                  className="font-mono-data inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full border border-[var(--status-warn-border)] bg-surface px-3.5 text-[11px] font-semibold text-[var(--status-warn-text)] transition hover:border-terracotta hover:bg-tag"
                >
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--status-warn-text)]" />
                  Jejak Audit
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-4">
            <RegistrationCrosses count={4} />
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => scrollToSection("act-manifesto")}
                className="group inline-flex min-h-11 flex-col items-center gap-2 px-4 py-1 text-stone transition hover:text-ink"
              >
                <span className="font-mono-data text-[11px] font-semibold tracking-[0.24em] uppercase">
                  Scroll untuk Eksplorasi Arsitektur
                </span>
                <span
                  aria-hidden="true"
                  className="relative h-8 w-[2px] overflow-hidden rounded-full bg-hairline"
                >
                  <span className="animate-scroll-beam absolute inset-x-0 top-0 h-4 rounded-full bg-terracotta" />
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* ACT 2: ARCHITECTURAL MANIFESTO */}
        <section id="act-manifesto" className="mx-auto max-w-6xl px-4 py-24 sm:px-8">
          <ScrollReveal3D direction="up">
            <div className="rounded-lg border border-hairline bg-surface p-6 sm:p-10">
              <div className="grid items-start gap-8 lg:grid-cols-12">
                <div className="lg:col-span-5">
                  <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-terracotta uppercase">
                    Act 02 // Sovereign Architecture
                  </p>
                  <h2 className="mt-2 text-3xl font-bold tracking-tight text-ink sm:text-4xl sm:leading-[1.12]">
                    Kedaulatan Data,
                    <br />
                    <span className="text-terracotta">Tanpa Kompromi</span>
                  </h2>
                </div>

                <div className="space-y-5 lg:col-span-7">
                  <p className="max-w-[65ch] text-base leading-relaxed text-stone">
                    Setiap indikator jaringan privat RFC1918, log SIEM internal, dan artefak
                    sensitif terkunci di dalam perimeter lokal instansi melalui Ollama fail-closed
                    tanpa pernah keluar ke cloud publik.
                  </p>

                  <div className="flex flex-wrap gap-3">
                    <Link
                      href="/dashboard/audit-logs"
                      className="btn-editorial-primary inline-flex min-h-11 items-center gap-2 rounded-full px-5 py-2 text-xs font-bold tracking-[0.14em] uppercase transition"
                    >
                      <span>Inspeksi Jejak Audit</span>
                      <span aria-hidden="true">&rarr;</span>
                    </Link>
                  </div>
                </div>
              </div>

              <div className="my-8 border-t border-hairline pt-4">
                <RegistrationCrosses count={5} />
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <ScrollReveal3D delayMs={0}>
                  <div className="h-full rounded-md border border-hairline bg-canvas p-5 transition hover:border-terracotta">
                    <p className="font-mono-data text-3xl font-bold text-terracotta">4</p>
                    <p className="mt-2 text-sm font-semibold text-ink">Antrean BullMQ</p>
                    <p className="mt-1 text-xs leading-relaxed text-stone">
                      Worker terisolasi untuk OSINT, Malware, Web, dan SIEM.
                    </p>
                  </div>
                </ScrollReveal3D>
                <ScrollReveal3D delayMs={90}>
                  <div className="h-full rounded-md border border-hairline bg-canvas p-5 transition hover:border-terracotta">
                    <p className="font-mono-data text-3xl font-bold text-terracotta">6</p>
                    <p className="mt-2 text-sm font-semibold text-ink">Tabel RLS Supabase</p>
                    <p className="mt-1 text-xs leading-relaxed text-stone">
                      Kontrol akses peran soc_analyst &amp; admin di level basis data.
                    </p>
                  </div>
                </ScrollReveal3D>
                <ScrollReveal3D delayMs={180}>
                  <div className="h-full rounded-md border border-hairline bg-canvas p-5 transition hover:border-terracotta">
                    <p className="font-mono-data text-3xl font-bold text-[var(--status-warn-text)]">
                      0
                    </p>
                    <p className="mt-2 text-sm font-semibold text-ink">Aksi Berdampak oleh AI</p>
                    <p className="mt-1 text-xs leading-relaxed text-stone">
                      Asisten AI menolak pemindaian aktif; analis menjalankannya sendiri dari halaman modul.
                    </p>
                  </div>
                </ScrollReveal3D>
                <ScrollReveal3D delayMs={270}>
                  <div className="h-full rounded-md border border-hairline bg-canvas p-5 transition hover:border-terracotta">
                    <p className="font-mono-data text-3xl font-bold text-terracotta">0</p>
                    <p className="mt-2 text-sm font-semibold text-ink">Shell Exec LLM</p>
                    <p className="mt-1 text-xs leading-relaxed text-stone">
                      Seluruh tool divalidasi Zod tanpa perintah shell mentah.
                    </p>
                  </div>
                </ScrollReveal3D>
              </div>
            </div>
          </ScrollReveal3D>
        </section>

        {/* EDITORIAL ARCHITECTURAL MARQUEE RULE */}
        <div
          aria-hidden="true"
          className="overflow-x-clip border-y border-hairline bg-surface py-3.5"
        >
          <div className="animate-marquee-slow flex w-max items-center gap-8 whitespace-nowrap">
            {[...TICKER_ITEMS, ...TICKER_ITEMS].map((item, idx) => (
              <span
                key={`${item}-${idx}`}
                className="font-mono-data inline-flex items-center gap-8 text-xs font-semibold tracking-[0.22em] text-stone uppercase"
              >
                <span>{item}</span>
                <span className="text-terracotta">+</span>
              </span>
            ))}
          </div>
        </div>

        {/* ACT 3: 8 MODUL KEAMANAN UTAMA */}
        <section id="act-modules" className="mx-auto max-w-6xl px-4 py-24 sm:px-8">
          <ScrollReveal3D direction="up">
            <div className="flex flex-col gap-3 border-b border-hairline pb-6 md:flex-row md:items-end md:justify-between">
              <div>
                <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-terracotta uppercase">
                  Act 03 // 8 Sensor Modules
                </p>
                <h2 className="mt-2 text-3xl font-bold tracking-tight text-ink sm:text-4xl">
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

        {/* ACT 4: COMMAND CONVERGENCE CTA */}
        <section id="act-command" className="mx-auto max-w-6xl px-4 py-24 sm:px-8">
          <ScrollReveal3D direction="up">
            <div className="rounded-lg border border-hairline bg-surface px-6 py-16 text-center sm:px-12">
              <RegistrationCrosses count={5} />

              <p className="font-mono-data mt-8 text-xs font-semibold tracking-[0.22em] text-terracotta uppercase">
                Act 04 // Operational Command
              </p>

              <h2 className="mt-3 text-3xl font-bold tracking-tight text-ink sm:text-5xl">
                Mulai Pantau Keamanan Sistem Anda
              </h2>

              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <Link
                  href="/dashboard"
                  className="btn-editorial-primary inline-flex min-h-12 items-center gap-2.5 rounded-full px-7 py-3 text-xs font-bold tracking-[0.16em] uppercase transition"
                >
                  <span>Buka Dashboard SOC</span>
                  <span aria-hidden="true">&rarr;</span>
                </Link>
                <Link
                  href="/dashboard/modules/web-security"
                  className="inline-flex min-h-12 items-center rounded-full border border-hairline bg-canvas px-6 py-3 text-xs font-semibold tracking-[0.16em] text-ink uppercase transition hover:border-terracotta hover:bg-tag"
                >
                  Periksa Keamanan Situs
                </Link>
              </div>
            </div>
          </ScrollReveal3D>
        </section>
      </main>

      {/* EDITORIAL ARCHITECTURAL FOOTER */}
      <footer className="relative z-10 border-t border-hairline bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-8">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <GuardiansLogo size="md" />
              <p className="mt-2.5 text-xs leading-relaxed text-stone">
                Super App Operasi Keamanan Siber Hybrid
              </p>
            </div>

            <div>
              <p className="font-mono-data text-xs font-semibold tracking-[0.16em] text-ink uppercase">
                Ruang Kerja
              </p>
              <ul className="mt-3 space-y-2 text-sm text-stone">
                <li>
                  <Link href="/dashboard" className="hover:text-terracotta">
                    Ringkasan SOC
                  </Link>
                </li>
                <li>
                  <Link href="/dashboard/audit-logs" className="hover:text-terracotta">
                    Log Audit Read-Only
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <p className="font-mono-data text-xs font-semibold tracking-[0.16em] text-ink uppercase">
                8 Modul Sensor
              </p>
              <ul className="mt-3 space-y-2 text-sm text-stone">
                {FEATURED_MODULES.map((mod) => (
                  <li key={mod.slug}>
                    <Link
                      href={mod.href}
                      className="inline-flex items-center gap-2 hover:text-terracotta"
                    >
                      <span>{mod.title}</span>
                      {mod.comingSoon ? (
                        <span className="font-mono-data rounded border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--status-warn-text)] uppercase">
                          Soon
                        </span>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col justify-between gap-4">
              <div>
                <p className="font-mono-data text-xs font-semibold tracking-[0.16em] text-ink uppercase">
                  Diagnostik Gateway
                </p>
                <a
                  href="/api/health"
                  className="font-mono-data mt-3 inline-block text-sm text-terracotta hover:underline"
                >
                  GET /api/health &rarr;
                </a>
                <p className="mt-2 text-xs leading-relaxed text-stone">
                  Status gateway API, konektivitas basis data, dan kesiapan worker secara langsung.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-hairline pt-6 text-xs text-stone">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p>Hak Cipta &copy; 2026 Kejaksaan Republik Indonesia</p>
              <span aria-hidden="true" className="text-hairline">|</span>
              <p className="font-mono-data">Kelompok 1 IT Bootcamp 2026</p>
            </div>

            <button
              type="button"
              onClick={scrollToTop}
              aria-label="Kembali ke puncak halaman"
              className="group inline-flex min-h-11 items-center gap-2 rounded-md border border-hairline bg-canvas px-3.5 text-xs font-semibold tracking-[0.14em] text-ink uppercase transition hover:border-terracotta hover:bg-tag"
            >
              <span className="font-mono-data">Kembali ke Atas</span>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width={14}
                height={14}
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
                className="text-terracotta transition-transform duration-200 group-hover:-translate-y-0.5"
              >
                <path
                  d="M8 13V3.5M4 7.5L8 3.5L12 7.5"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="square"
                  strokeLinejoin="miter"
                />
              </svg>
            </button>
          </div>
        </div>
      </footer>

      {/* Floating Architectural Back-to-Top Control (bottom-left to avoid AI assistant at bottom-right) */}
      <button
        type="button"
        onClick={scrollToTop}
        aria-label="Kembali ke atas halaman"
        aria-hidden={!showBackToTop}
        tabIndex={showBackToTop ? 0 : -1}
        className={`group fixed bottom-4 left-4 z-40 inline-flex min-h-11 min-w-11 items-center justify-center gap-2.5 rounded-md border border-hairline bg-surface px-2 py-2 text-ink transition-all duration-200 hover:border-terracotta hover:bg-tag sm:bottom-6 sm:left-6 sm:px-3 ${
          showBackToTop
            ? "translate-y-0 opacity-100"
            : "pointer-events-none translate-y-3 opacity-0"
        }`}
      >
        <span className="relative inline-flex h-7 w-7 shrink-0 items-center justify-center">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width={28}
            height={28}
            viewBox="0 0 28 28"
            fill="none"
            aria-hidden="true"
            className="absolute inset-0"
          >
            <rect
              x="1.5"
              y="1.5"
              width="25"
              height="25"
              rx="4.5"
              stroke="var(--border-hairline)"
              strokeWidth="1.5"
            />
            <rect
              x="1.5"
              y="1.5"
              width="25"
              height="25"
              rx="4.5"
              stroke="var(--accent-primary)"
              strokeWidth="1.75"
              pathLength={100}
              strokeDasharray={100}
              strokeDashoffset={Math.max(0, 100 - scrollPercent)}
              className="transition-[stroke-dashoffset] duration-150"
            />
          </svg>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width={14}
            height={14}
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

        <span className="hidden flex-col items-start leading-none sm:flex">
          <span className="font-mono-data text-[10px] font-bold tracking-[0.16em] text-ink uppercase">
            Ke Atas
          </span>
          <span className="font-mono-data tabular-nums mt-0.5 text-[10px] text-stone">
            {String(scrollPercent).padStart(2, "0")}%
          </span>
        </span>
      </button>
    </div>
  );
}
