"use client";

import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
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
    code: "01",
    tags: "DNS • RDAP • URLHAUS • VIRUSTOTAL • SSRF GUARD",
    title: "Threat OSINT Intelligence",
    subtitle:
      "Investigasi reputasi domain, IP publik, dan URL dari 90+ vendor keamanan beserta catatan DNS & registrasi RDAP.",
    queueKey: "osint_phishing",
    accentHex: "#38bdf8",
    policyLabel: "OSINT + VIRUSTOTAL + AI SOC",
  },
  {
    slug: "phishing",
    code: "02",
    tags: "TYPOSQUATTING • SPF/DKIM/DMARC • REPLY-TO CHECK",
    title: "Phising & Email Detector",
    subtitle:
      "Deteksi tautan tiruan instansi, spoofing pengirim email, dan evaluasi kegagalan autentikasi header email phising.",
    queueLabel: "guardians-phising",
    accentHex: "#38bdf8",
    policyLabel: "EMAIL AUTH + LOOKALIKE GUARD",
  },
  {
    slug: "malware-scan",
    code: "03",
    tags: "BINARY INSPECTOR • SHA-256 • MALWAREBAZAAR • VIRUSTOTAL",
    title: "Malware & File Scan",
    subtitle:
      "Unggah berkas aman (tanpa eksekusi) untuk deteksi spoofing ekstensi, entropi, MalwareBazaar, dan 70+ engine VirusTotal.",
    queueKey: "malware_scan",
    accentHex: "#38bdf8",
    policyLabel: "SAFE BINARY SCAN + 70+ AV",
  },
  {
    slug: "web-security",
    code: "04",
    tags: "HTTP HEADERS • TLS AUDIT • URLSCAN.IO",
    title: "Web Security Scan",
    subtitle:
      "Audit pasif keamanan HTTP header (Grade A–F) & sertifikat SSL/TLS, plus gerbang persetujuan HITL untuk active scan.",
    queueKey: "web_security",
    accentHex: "#38bdf8",
    policyLabel: "ACTIVE SCAN WAJIB APPROVED",
  },
  {
    slug: "os-hardening",
    code: "05",
    tags: "CIS BENCHMARK • LINUX/WIN • OSV.DEV CVE • HITL",
    title: "OS Hardening Audit",
    subtitle:
      "Audit konfigurasi Linux & Windows Server terhadap standar CIS Benchmark secara deterministik plus cek CVE nyata via OSV.dev.",
    queueKey: "os_hardening",
    accentHex: "#38bdf8",
    policyLabel: "CIS BENCHMARK + REMEDIASI HITL",
  },
  {
    slug: "ss7",
    code: "06",
    tags: "SS7 SIGNALING • MAP/CAP AUDIT • TELECOM DEFENSE",
    title: "SS7 Security Scan",
    subtitle:
      "Analisis anomali trafik signaling telekomunikasi SS7 untuk deteksi pelacakan lokasi, intersepsi SMS/OTP, dan spoofing jaringan.",
    queueLabel: "guardians-ss7",
    accentHex: "#f59e0b",
    policyLabel: "COMING SOON · DALAM PENGEMBANGAN",
    comingSoon: true,
  },
];

const FLOATING_MENU_LINKS = [
  { href: "/", label: "Beranda" },
  { href: "/dashboard", label: "Ruang Komando SOC" },
  { href: "/dashboard/incidents", label: "Insiden Keamanan" },
  { href: "/dashboard/approvals", label: "Persetujuan HITL" },
  { href: "/dashboard/audit-logs", label: "Log Audit" },
  { href: "/login", label: "Portal Autentikasi" },
] as const;

const SCROLL_CHAPTERS = [
  { id: "act-hero", label: "01 PERIMETER" },
  { id: "act-manifesto", label: "02 KEDAULATAN" },
  { id: "act-modules", label: "03 6 MODUL" },
  { id: "act-command", label: "04 SOC Operations" },
] as const;

const TICKER_ITEMS = [
  "OLLAMA LOCAL FAIL-CLOSED",
  "RFC1918 SOVEREIGN GUARD",
  "LANGGRAPH.JS HITL WORKFLOW",
  "BULLMQ ISOLATED SANDBOX",
  "SUPABASE ROW-LEVEL SECURITY",
  "ZERO SHELL EXEC FROM LLM",
] as const;

function RegistrationCrosses({ count = 4 }: { count?: number }) {
  return (
    <div
      aria-hidden="true"
      className="flex w-full items-center justify-between text-slate-600 select-none"
    >
      {Array.from({ length: count }).map((_, index) => (
        <span key={index} className="font-mono text-xs leading-none">
          +
        </span>
      ))}
    </div>
  );
}

function Tilt3DCard({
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
  const [transform, setTransform] = useState(
    "perspective(1000px) rotateX(0deg) rotateY(0deg) translateZ(0px)",
  );
  const [glowPos, setGlowPos] = useState({ x: 50, y: 50, active: false });

  function handleMove(event: MouseEvent<HTMLAnchorElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const px = (event.clientX - rect.left) / rect.width;
    const py = (event.clientY - rect.top) / rect.height;
    const rotY = (px - 0.5) * 12;
    const rotX = (0.5 - py) * 12;
    setTransform(
      `perspective(1000px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) translateZ(8px)`,
    );
    setGlowPos({ x: px * 100, y: py * 100, active: true });
  }

  function handleEnter() {
    onActivateAccent();
    setGlowPos((prev) => ({ ...prev, active: true }));
  }

  function handleLeave() {
    onResetAccent();
    setTransform("perspective(1000px) rotateX(0deg) rotateY(0deg) translateZ(0px)");
    setGlowPos((prev) => ({ ...prev, active: false }));
  }

  return (
    <Link
      href={href}
      onMouseEnter={handleEnter}
      onFocus={handleEnter}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{
        transform,
        transition: glowPos.active
          ? "transform 85ms ease-out, border-color 180ms ease"
          : "transform 380ms cubic-bezier(0.16, 1, 0.3, 1), border-color 180ms ease",
      }}
      className={`group relative flex h-full flex-col justify-between overflow-hidden rounded-2xl border bg-[#08101f]/90 p-6 backdrop-blur-md focus-visible:outline-2 focus-visible:outline-sky-300/80 ${
        comingSoon
          ? "border-dashed border-slate-700/90 hover:border-amber-400/50"
          : "border-slate-800 hover:border-sky-400/45"
      }`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-200"
        style={{
          opacity: glowPos.active ? 1 : 0,
          background: comingSoon
            ? `radial-gradient(280px circle at ${glowPos.x}% ${glowPos.y}%, rgba(245, 158, 11, 0.11), transparent 70%)`
            : `radial-gradient(280px circle at ${glowPos.x}% ${glowPos.y}%, rgba(56, 189, 248, 0.11), transparent 70%)`,
        }}
      />
      <div className="relative z-10 flex h-full flex-col justify-between">{children}</div>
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
  const [activeAccent, setActiveAccent] = useState("#14b8a6");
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
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Smooth hero scroll-exit parallax (subtle upward lift + gentle scale/fade as Act 2 arrives)
  const heroExitProgress = Math.min(1, scrollY / 520);
  const heroParallaxStyle = {
    transform: `translate3d(0, ${(-heroExitProgress * 42).toFixed(1)}px, 0) scale(${(
      1 -
      heroExitProgress * 0.04
    ).toFixed(4)})`,
    opacity: Math.max(0.15, 1 - heroExitProgress * 0.72),
    willChange: "transform, opacity" as const,
  };

  const activeChapterIndex =
    scrollProgress < 0.22 ? 0 : scrollProgress < 0.52 ? 1 : scrollProgress < 0.8 ? 2 : 3;

  return (
    <div className="relative isolate min-h-screen bg-[#040710] text-slate-100 selection:bg-slate-200 selection:text-slate-950">
      {/* 4-Act Scroll-Choreographed 3D Stage (Ferrofluid + Exploded View + 18-Ring Warp Tunnel + Horizon Grid) */}
      <LusionStageCanvas
        paused={paused3D}
        accentHex={activeAccent}
        pulseSignal={pulseSignal}
      />

      {/* Directional contrast scrim */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[1] bg-gradient-to-r from-[#040710]/92 via-[#040710]/52 to-transparent"
      />

      {/* Right-Edge Interactive Chapter & Scroll Progress Rail */}
      <aside
        aria-label="Indikator progres scroll"
        className="fixed top-1/2 right-4 z-30 hidden -translate-y-1/2 flex-col items-end gap-3 xl:flex"
      >
        <span className="tabular-nums font-mono-data text-[10px] font-semibold tracking-widest text-sky-300/90">
          {String(Math.round(scrollProgress * 100)).padStart(2, "0")}%
        </span>

        <div className="h-28 w-[3px] overflow-hidden rounded-full bg-slate-800/90">
          <div
            className="w-full rounded-full bg-sky-400/80 transition-transform duration-100"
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
                className={`font-mono-data rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wider transition ${
                  active
                    ? "border border-sky-400/35 bg-sky-500/15 text-sky-200"
                    : "text-slate-500 hover:text-slate-200"
                }`}
              >
                {chap.label}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Frosted Floating Header */}
      <header className="fixed inset-x-0 top-0 z-40 border-b border-slate-800/70 bg-[#040710]/78 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-8">
          <Link
            href="/"
            aria-label="Beranda GUARDIANS"
            className="inline-flex min-h-11 items-center gap-2.5 text-sm font-bold tracking-[0.2em] text-white uppercase focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-300/80"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-sky-400/40 bg-sky-500/15 font-mono text-xs font-bold text-sky-300">
              G
            </span>
            <span>GUARDIANS</span>
          </Link>

          <div className="flex items-center gap-2 sm:gap-2.5">
            <ThemeToggle compact />
            <button
              type="button"
              onClick={() => triggerPulse()}
              className="hidden min-h-11 items-center gap-1.5 rounded-full border border-sky-500/35 bg-sky-950/45 px-3.5 text-xs font-semibold tracking-wider text-sky-200 uppercase transition hover:border-sky-400/70 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-300/80 md:inline-flex"
            >
              <span>Picu Sonar 3D</span>
            </button>

            <button
              type="button"
              onClick={() => setPaused3D((prev) => !prev)}
              aria-pressed={paused3D}
              aria-label={paused3D ? "Aktifkan animasi 3D" : "Jeda animasi 3D"}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-700 bg-slate-900/90 px-3.5 text-xs font-semibold tracking-wider text-slate-200 uppercase transition hover:border-sky-400/50 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-300/80"
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  paused3D ? "bg-amber-400" : "bg-emerald-400"
                }`}
              />
              <span className="hidden sm:inline">{paused3D ? "3D Jeda" : "3D Aktif"}</span>
            </button>

            <Link
              href="/dashboard"
              className="btn-editorial-primary group hidden min-h-11 items-center gap-2 rounded-full px-4 text-xs font-bold tracking-wider uppercase transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300/80 sm:inline-flex"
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
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-700 bg-slate-900/90 px-4 text-xs font-bold tracking-wider text-slate-100 uppercase transition hover:border-sky-400/50 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-300/80"
            >
              <span>{menuOpen ? "Tutup" : "Menu"}</span>
              <span aria-hidden="true" className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-slate-200" />
                <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
              </span>
            </button>
          </div>
        </div>

        {/* Floating Menu Panel */}
        {menuOpen ? (
          <div
            id="guardians-floating-menu"
            role="dialog"
            aria-label="Menu navigasi GUARDIANS"
            className="mx-auto max-w-6xl px-4 pb-4 sm:px-8"
          >
            <div className="ml-auto w-full max-w-sm rounded-2xl border border-slate-700 bg-[#0b1220]/95 p-4 shadow-2xl backdrop-blur-xl">
              <ul className="space-y-1">
                {FLOATING_MENU_LINKS.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setMenuOpen(false)}
                      className="group flex min-h-11 items-center justify-between rounded-xl px-4 py-2 text-sm font-semibold text-slate-100 transition hover:bg-slate-800 hover:text-white"
                    >
                      <span>{item.label}</span>
                      <span
                        aria-hidden="true"
                        className="text-slate-400 group-hover:text-white"
                      >
                        &rarr;
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>

              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-800 pt-3">
                <Link
                  href="/dashboard/modules/osint"
                  onClick={() => setMenuOpen(false)}
                  className="btn-editorial-primary flex min-h-11 items-center justify-center rounded-xl px-3 text-xs font-bold tracking-wide uppercase transition"
                >
                  Scanner OSINT
                </Link>
                <a
                  href="/api/health"
                  className="flex min-h-11 items-center justify-center rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-bold tracking-wide text-slate-200 uppercase transition hover:border-slate-500 hover:text-white"
                >
                  Health API
                </a>
              </div>
            </div>
          </div>
        ) : null}
      </header>

      <main className="relative z-10">
        {/* ACT 1: ASYMMETRIC LIVING 3D HERO WITH SCROLL PARALLAX */}
        <section
          id="act-hero"
          className="mx-auto flex min-h-screen max-w-6xl flex-col justify-between px-4 pt-28 pb-8 sm:px-8"
        >
          <div
            style={heroParallaxStyle}
            className="my-auto grid items-center gap-10 py-8 lg:grid-cols-12"
          >
            <div className="max-w-xl space-y-6 lg:col-span-6">
              <p className="font-mono-data inline-flex items-center gap-2 rounded-md border border-sky-500/35 bg-sky-950/50 px-3 py-1 text-[11px] font-semibold tracking-[0.18em] text-sky-200 uppercase">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-sky-300" />
                Act 01 // Sovereign Hybrid Perimeter
              </p>

              <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-[3.3rem] lg:leading-[1.1]">
                Pusat Deteksi Ancaman dan Forensik Siber Terpadu
              </h1>

              <p className="text-base leading-relaxed text-slate-300 sm:text-lg">
                Analisis tautan mencurigakan, periksa berkas berisiko tanpa eksekusi, dan evaluasi
                keamanan server dari satu layar. Dirancang dengan kendali penuh atas privasi data
                dan persetujuan berlapis.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href="/dashboard"
                  className="btn-editorial-primary group inline-flex min-h-11 items-center gap-2.5 rounded-full px-6 py-3 text-sm font-bold tracking-wide uppercase transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300/80"
                >
                  <span>Buka Panel Keamanan</span>
                  <span aria-hidden="true" className="transition-transform group-hover:translate-x-1">
                    &rarr;
                  </span>
                </Link>

                <Link
                  href="/login"
                  className="inline-flex min-h-11 items-center rounded-full border border-slate-700 bg-slate-900/90 px-6 py-3 text-sm font-semibold tracking-wide text-slate-200 uppercase transition hover:border-sky-400/50 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-300/80"
                >
                  Autentikasi Analis
                </Link>
              </div>
            </div>

            <div className="hidden lg:col-span-6 lg:flex lg:flex-col lg:items-end lg:justify-end">
              <div className="mt-80 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => triggerPulse("#38bdf8")}
                  className="font-mono-data inline-flex min-h-11 items-center gap-2 rounded-full border border-sky-500/35 bg-[#060d1b]/85 px-3.5 text-[11px] font-semibold text-sky-200 backdrop-blur-md transition hover:border-sky-400/70 hover:text-white"
                >
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                  Inti Ollama Lokal
                </button>
                <button
                  type="button"
                  onClick={() => triggerPulse("#38bdf8")}
                  className="font-mono-data inline-flex min-h-11 items-center gap-2 rounded-full border border-sky-500/35 bg-[#060d1b]/85 px-3.5 text-[11px] font-semibold text-sky-200 backdrop-blur-md transition hover:border-sky-400/70 hover:text-white"
                >
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                  Sensor OSINT
                </button>
                <button
                  type="button"
                  onClick={() => triggerPulse("#f59e0b")}
                  className="font-mono-data inline-flex min-h-11 items-center gap-2 rounded-full border border-amber-500/35 bg-[#060d1b]/85 px-3.5 text-[11px] font-semibold text-amber-200 backdrop-blur-md transition hover:border-amber-400/70 hover:text-white"
                >
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                  Gerbang HITL
                </button>
              </div>
            </div>
          </div>

          {/* Animated Scroll-Down Light-Beam Cue (clickable smooth-scroll to Act 2) */}
          <div className="space-y-3 pt-4">
            <RegistrationCrosses count={4} />
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => scrollToSection("act-manifesto")}
                className="group inline-flex min-h-11 flex-col items-center gap-2 px-4 py-1 text-slate-300 transition hover:text-sky-200 focus-visible:outline-2 focus-visible:outline-sky-300/80"
              >
                <span className="font-mono-data text-[11px] font-semibold tracking-[0.26em] uppercase">
                  Scroll untuk Eksplorasi 3D
                </span>
                <span
                  aria-hidden="true"
                  className="relative h-8 w-[2px] overflow-hidden rounded-full bg-slate-800"
                >
                  <span className="animate-scroll-beam absolute inset-x-0 top-0 h-4 rounded-full bg-gradient-to-b from-transparent via-sky-400 to-white" />
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* ACT 2: EXPLODED-VIEW REACTOR & ARCHITECTURAL MANIFESTO */}
        <section id="act-manifesto" className="mx-auto max-w-6xl px-4 py-24 sm:px-8">
          <ScrollReveal3D direction="up">
            <div className="rounded-2xl border border-slate-800/90 bg-[#070e1c]/86 p-6 shadow-2xl backdrop-blur-xl sm:p-10">
              <div className="grid items-start gap-8 lg:grid-cols-12">
                <div className="lg:col-span-5">
                  <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-sky-300/90 uppercase">
                    Act 02 // Exploded 3D Architecture
                  </p>
                  <h2 className="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl sm:leading-[1.12]">
                    Kedaulatan Data,
                    <br />
                    <span className="text-sky-300">Tanpa Kompromi</span>
                  </h2>
                </div>

                <div className="space-y-5 lg:col-span-7">
                  <p className="text-base leading-relaxed text-slate-300">
                    Saat Anda melakukan scroll, cincin pelindung 3D di latar belakang mekar
                    memperlihatkan inti lokal Ollama. Setiap indikator jaringan privat RFC1918,
                    log SIEM internal, dan artefak sensitif terkunci di dalam perimeter lokal
                    instansi tanpa pernah keluar ke cloud.
                  </p>

                  <div className="flex flex-wrap gap-3">
                    <Link
                      href="/dashboard/audit-logs"
                      className="btn-editorial-primary inline-flex min-h-11 items-center gap-2 rounded-full px-5 py-2 text-xs font-bold tracking-wider uppercase transition"
                    >
                      <span>Inspeksi Jejak Audit</span>
                      <span aria-hidden="true">&rarr;</span>
                    </Link>
                    <Link
                      href="/dashboard/approvals"
                      className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-700 bg-slate-900 px-5 py-2 text-xs font-bold tracking-wider text-slate-200 uppercase transition hover:border-sky-400/50 hover:text-white"
                    >
                      <span>Antrean HITL Approvals</span>
                    </Link>
                  </div>
                </div>
              </div>

              <div className="my-8">
                <RegistrationCrosses count={5} />
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <ScrollReveal3D delayMs={0}>
                  <div className="h-full rounded-xl border border-slate-800 bg-[#050a14]/90 p-4 transition hover:-translate-y-1 hover:border-sky-500/40">
                    <p className="font-mono-data text-3xl font-bold text-sky-300">4</p>
                    <p className="mt-1.5 text-sm font-semibold text-white">Antrean BullMQ</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">
                      Worker terisolasi untuk OSINT, Malware, Web, dan SIEM.
                    </p>
                  </div>
                </ScrollReveal3D>
                <ScrollReveal3D delayMs={90}>
                  <div className="h-full rounded-xl border border-slate-800 bg-[#050a14]/90 p-4 transition hover:-translate-y-1 hover:border-sky-500/40">
                    <p className="font-mono-data text-3xl font-bold text-sky-300">6</p>
                    <p className="mt-1.5 text-sm font-semibold text-white">Tabel RLS Supabase</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">
                      Kontrol akses peran soc_analyst &amp; admin di level basis data.
                    </p>
                  </div>
                </ScrollReveal3D>
                <ScrollReveal3D delayMs={180}>
                  <div className="h-full rounded-xl border border-slate-800 bg-[#050a14]/90 p-4 transition hover:-translate-y-1 hover:border-amber-500/40">
                    <p className="font-mono-data text-3xl font-bold text-amber-300">HITL</p>
                    <p className="mt-1.5 text-sm font-semibold text-white">Persetujuan Atomik</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">
                      Active scan &amp; blokir wajib alasan terverifikasi dan anti-duplikasi.
                    </p>
                  </div>
                </ScrollReveal3D>
                <ScrollReveal3D delayMs={270}>
                  <div className="h-full rounded-xl border border-slate-800 bg-[#050a14]/90 p-4 transition hover:-translate-y-1 hover:border-sky-500/40">
                    <p className="font-mono-data text-3xl font-bold text-sky-300">0</p>
                    <p className="mt-1.5 text-sm font-semibold text-white">Shell Exec LLM</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">
                      Seluruh tool divalidasi Zod tanpa perintah shell mentah.
                    </p>
                  </div>
                </ScrollReveal3D>
              </div>
            </div>
          </ScrollReveal3D>
        </section>

        {/* KINETIC TACTICAL MARQUEE RIBBON (Lusion-style horizontal motion divider) */}
        <div
          aria-hidden="true"
          className="overflow-x-clip border-y border-slate-800/80 bg-[#050a14]/85 py-3.5 backdrop-blur-md"
        >
          <div className="animate-marquee-slow flex w-max items-center gap-8 whitespace-nowrap">
            {[...TICKER_ITEMS, ...TICKER_ITEMS].map((item, idx) => (
              <span
                key={`${item}-${idx}`}
                className="font-mono-data inline-flex items-center gap-8 text-xs font-semibold tracking-[0.22em] text-slate-400 uppercase"
              >
                <span>{item}</span>
                <span className="text-sky-400/70">+</span>
              </span>
            ))}
          </div>
        </div>

        {/* ACT 3: 3D WARP TUNNEL & STAGGERED 3D-TILT MODULE CARDS */}
        <section id="act-modules" className="mx-auto max-w-6xl px-4 py-24 sm:px-8">
          <ScrollReveal3D direction="up">
            <div className="flex flex-col gap-3 border-b border-slate-800 pb-6 md:flex-row md:items-end md:justify-between">
              <div>
                <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-sky-300/90 uppercase">
                  Act 03 // Warp Tunnel &amp; 6 Sensor Modules
                </p>
                <h2 className="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">
                  6 Modul Keamanan Utama
                </h2>
              </div>
            </div>
          </ScrollReveal3D>

          <div className="mt-8 grid gap-6 md:grid-cols-2">
            {FEATURED_MODULES.map((mod, idx) => {
              const queueBadgeText =
                mod.queueLabel ?? (mod.queueKey ? queueNames[mod.queueKey] : undefined);
              return (
                <ScrollReveal3D
                  key={mod.slug}
                  direction={idx % 2 === 0 ? "left" : "right"}
                  delayMs={idx * 90}
                >
                  <Tilt3DCard
                    href={`/dashboard/modules/${mod.slug}`}
                    comingSoon={mod.comingSoon}
                    onActivateAccent={() => triggerPulse(mod.accentHex)}
                    onResetAccent={() => setActiveAccent("#38bdf8")}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`font-mono-data text-2xl font-bold tracking-tight ${
                              mod.comingSoon ? "text-amber-300" : "text-sky-300"
                            }`}
                          >
                            {mod.code}
                          </span>
                          {mod.comingSoon ? (
                            <span className="font-mono-data rounded-full border border-amber-500/40 bg-amber-950/50 px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-amber-200 uppercase">
                              Coming Soon
                            </span>
                          ) : null}
                        </div>
                        {queueBadgeText ? (
                          <span className="font-mono-data rounded-md border border-slate-700/80 bg-slate-950/90 px-2.5 py-1 text-[11px] font-medium text-slate-300">
                            {queueBadgeText}
                          </span>
                        ) : null}
                      </div>

                      <span
                        className={`font-mono-data mt-4 inline-block rounded border px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase ${
                          mod.comingSoon
                            ? "border-amber-500/35 bg-amber-950/40 text-amber-200"
                            : "border-sky-500/25 bg-sky-950/40 text-sky-200"
                        }`}
                      >
                        {mod.policyLabel}
                      </span>

                      <h3 className="mt-3 text-xl font-bold text-white transition group-hover:text-sky-200">
                        {mod.title}
                      </h3>

                      <p className="mt-2 text-sm leading-relaxed text-slate-300">
                        {mod.subtitle}
                      </p>
                    </div>

                    <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-800 pt-4">
                      <p className="font-mono-data truncate text-[11px] tracking-wider text-slate-400">
                        {mod.tags}
                      </p>
                      {mod.comingSoon ? (
                        <span className="font-mono-data inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-950/45 px-3 text-[10px] font-semibold tracking-wider text-amber-200 uppercase transition group-hover:border-amber-400/70">
                          <span>Segera</span>
                          <span aria-hidden="true">&rarr;</span>
                        </span>
                      ) : (
                        <span
                          aria-hidden="true"
                          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-700 text-sm text-slate-200 transition group-hover:translate-x-1 group-hover:border-sky-400/60 group-hover:bg-sky-500/20 group-hover:text-sky-200"
                        >
                          &rarr;
                        </span>
                      )}
                    </div>
                  </Tilt3DCard>
                </ScrollReveal3D>
              );
            })}
          </div>
        </section>

        {/* ACT 4: COMMAND CONVERGENCE CTA */}
        <section id="act-command" className="mx-auto max-w-6xl px-4 py-24 sm:px-8">
          <ScrollReveal3D direction="up">
            <div className="rounded-2xl border border-slate-800/90 bg-[#070e1c]/86 px-6 py-16 text-center shadow-2xl backdrop-blur-xl sm:px-12">
              <RegistrationCrosses count={5} />

              <p className="font-mono-data mt-8 text-xs font-semibold tracking-[0.22em] text-sky-300/85 uppercase">
                Act 04 // Ready to Start SOC Operations?
              </p>

              <h2 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-5xl">
                Mulai Pantau Keamanan Sistem Anda
              </h2>

              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <Link
                  href="/dashboard"
                  className="btn-editorial-primary inline-flex min-h-12 items-center gap-2.5 rounded-full px-7 py-3 text-sm font-bold tracking-wider uppercase transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300/80"
                >
                  <span>Buka Dashboard SOC</span>
                  <span aria-hidden="true">&rarr;</span>
                </Link>
                <Link
                  href="/dashboard/incidents"
                  className="inline-flex min-h-12 items-center rounded-full border border-slate-700 bg-slate-900 px-6 py-3 text-sm font-semibold tracking-wider text-slate-200 uppercase transition hover:border-slate-500 hover:text-white"
                >
                  Lihat Daftar Insiden
                </Link>
              </div>
            </div>
          </ScrollReveal3D>
        </section>
      </main>

      {/* CLEAN INSTITUTIONAL FOOTER */}
      <footer className="relative z-10 border-t border-slate-800 bg-[#040710]/94 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-8">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-sm font-bold tracking-[0.2em] text-white uppercase">
                GUARDIANS
              </p>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                Super App Operasi Keamanan Siber Hybrid
              </p>
            </div>

            <div>
              <p className="font-mono-data text-xs font-semibold tracking-wider text-slate-300 uppercase">
                Ruang Kerja
              </p>
              <ul className="mt-3 space-y-2 text-sm text-slate-400">
                <li>
                  <Link href="/dashboard" className="hover:text-white">
                    Ringkasan SOC
                  </Link>
                </li>
                <li>
                  <Link href="/dashboard/incidents" className="hover:text-white">
                    Insiden Keamanan
                  </Link>
                </li>
                <li>
                  <Link href="/dashboard/approvals" className="hover:text-white">
                    Persetujuan HITL
                  </Link>
                </li>
                <li>
                  <Link href="/dashboard/audit-logs" className="hover:text-white">
                    Log Audit Read-Only
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <p className="font-mono-data text-xs font-semibold tracking-wider text-slate-300 uppercase">
                6 Modul Sensor
              </p>
              <ul className="mt-3 space-y-2 text-sm text-slate-400">
                {FEATURED_MODULES.map((mod) => (
                  <li key={mod.slug}>
                    <Link
                      href={`/dashboard/modules/${mod.slug}`}
                      className="inline-flex items-center gap-2 hover:text-white"
                    >
                      <span>{mod.title}</span>
                      {mod.comingSoon ? (
                        <span className="font-mono-data rounded border border-amber-500/40 bg-amber-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200 uppercase">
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
                <p className="font-mono-data text-xs font-semibold tracking-wider text-slate-300 uppercase">
                  Diagnostik Gateway
                </p>
                <a
                  href="/api/health"
                  className="font-mono-data mt-3 inline-block text-sm text-sky-300 hover:text-sky-200 hover:underline"
                >
                  GET /api/health &rarr;
                </a>
              </div>

              <button
                type="button"
                onClick={scrollToTop}
                aria-label="Kembali ke atas halaman"
                className="inline-flex min-h-11 w-fit items-center gap-2 rounded-full border border-slate-700 bg-slate-900 px-4 text-xs font-semibold tracking-wider text-slate-200 uppercase transition hover:border-slate-500 hover:text-white"
              >
                <span>Ke Atas</span>
                <span aria-hidden="true">&uarr;</span>
              </button>
            </div>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-6 text-xs text-slate-500">
            <p>Hak Cipta &copy; 2026 Kejaksaan Republik Indonesia</p>
            <p className="font-mono-data">&bull; Kelompok 1 IT Bootcamp 2026</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
