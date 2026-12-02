"use client";

import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
import {
  EditorialBurgerButton,
  EditorialMegaMenu,
} from "@/components/editorial/editorial-mega-menu";
import {
  EditorialModuleDrawer,
  type EditorialModuleSpec,
} from "@/components/editorial/editorial-module-drawer";
import { EditorialPreloader } from "@/components/editorial/editorial-preloader";
import { GuardiansCrest } from "@/components/editorial/guardians-crest";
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
  shortLabel: string;
  tags: string;
  title: string;
  subtitle: string;
  queueKey: keyof LandingQueueNames;
  accentHex: string;
  policyLabel: string;
  category: "intelligence" | "forensics" | "hardening";
}

const FEATURED_MODULES: FeaturedModuleCard[] = [
  {
    slug: "osint",
    code: "01",
    shortLabel: "OSINT",
    tags: "DNS • RDAP • URLHAUS • VIRUSTOTAL • SSRF GUARD",
    title: "Threat OSINT Intelligence",
    subtitle:
      "Investigasi reputasi domain, IP publik, dan URL dari 90+ vendor keamanan beserta catatan DNS & registrasi RDAP.",
    queueKey: "osint_phishing",
    accentHex: "#38bdf8",
    policyLabel: "OSINT + VIRUSTOTAL + AI SOC",
    category: "intelligence",
  },
  {
    slug: "phishing",
    code: "02",
    shortLabel: "PHISHING",
    tags: "TYPOSQUATTING • SPF/DKIM/DMARC • REPLY-TO CHECK",
    title: "Phishing & Email Detector",
    subtitle:
      "Deteksi tautan tiruan instansi, spoofing pengirim email, dan evaluasi kegagalan autentikasi header email phishing.",
    queueKey: "osint_phishing",
    accentHex: "#f43f5e",
    policyLabel: "EMAIL AUTH + LOOKALIKE GUARD",
    category: "intelligence",
  },
  {
    slug: "malware-scan",
    code: "03",
    shortLabel: "MALWARE",
    tags: "BINARY INSPECTOR • SHA-256 • MALWAREBAZAAR • YARA • 70+ AV",
    title: "Malware & File Scan",
    subtitle:
      "Unggah berkas aman (tanpa eksekusi) untuk deteksi spoofing ekstensi, entropi 32-segmen, MITRE ATT&CK, YARA, MalwareBazaar, dan 70+ engine VirusTotal.",
    queueKey: "malware_scan",
    accentHex: "#f59e0b",
    policyLabel: "SAFE BINARY SCAN + 70+ AV",
    category: "forensics",
  },
  {
    slug: "web-security",
    code: "04",
    shortLabel: "WEB SEC",
    tags: "HTTP HEADERS • TLS AUDIT • URLSCAN.IO • HITL GATE",
    title: "Web Security Scan",
    subtitle:
      "Audit pasif keamanan HTTP header (Grade A-F) & sertifikat SSL/TLS, plus gerbang persetujuan HITL untuk active scan.",
    queueKey: "web_security",
    accentHex: "#fb923c",
    policyLabel: "ACTIVE SCAN WAJIB APPROVED",
    category: "hardening",
  },
  {
    slug: "os-hardening",
    code: "05",
    shortLabel: "OS CIS",
    tags: "CIS BENCHMARK • LINUX/WIN • OSV.DEV CVE • HITL",
    title: "OS Hardening Audit",
    subtitle:
      "Audit konfigurasi Linux & Windows Server terhadap standar CIS Benchmark secara deterministik plus cek CVE nyata via OSV.dev.",
    queueKey: "os_hardening",
    accentHex: "#14b8a6",
    policyLabel: "CIS BENCHMARK + REMEDIASI HITL",
    category: "hardening",
  },
];

const SCROLL_CHAPTERS = [
  { id: "act-hero", label: "01 PERIMETER" },
  { id: "act-manifesto", label: "02 KEDAULATAN" },
  { id: "act-modules", label: "03 5 MODUL" },
  { id: "act-command", label: "04 KOMANDO" },
] as const;

const TICKER_ITEMS = [
  "OLLAMA LOCAL FAIL-CLOSED",
  "RFC1918 SOVEREIGN GUARD",
  "LANGGRAPH.JS HITL WORKFLOW",
  "5 MODUL SENSOR SOC",
  "MALWAREBAZAAR + VIRUSTOTAL",
  "CIS BENCHMARK + OSV.DEV CVE",
  "SUPABASE ROW-LEVEL SECURITY",
  "ZERO SHELL EXEC FROM LLM",
] as const;

function EditorialRuleCrosses({ count = 4 }: { count?: number }) {
  return (
    <div
      aria-hidden="true"
      className="flex w-full items-center justify-between text-slate-600 select-none"
    >
      {Array.from({ length: count }).map((_, index) => (
        <span key={index} className="font-mono-data text-xs leading-none">
          +
        </span>
      ))}
    </div>
  );
}

function EditorialTiltCard({
  href,
  accentHex,
  onActivateAccent,
  onResetAccent,
  children,
}: {
  href: string;
  accentHex: string;
  onActivateAccent: () => void;
  onResetAccent: () => void;
  children: ReactNode;
}) {
  const [transform, setTransform] = useState(
    "perspective(1100px) rotateX(0deg) rotateY(0deg) translateZ(0px)",
  );
  const [glowPos, setGlowPos] = useState({ x: 50, y: 50, active: false });

  function handleMove(event: MouseEvent<HTMLAnchorElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const px = (event.clientX - rect.left) / rect.width;
    const py = (event.clientY - rect.top) / rect.height;
    const rotY = (px - 0.5) * 9;
    const rotX = (0.5 - py) * 9;
    setTransform(
      `perspective(1100px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) translateZ(6px)`,
    );
    setGlowPos({ x: px * 100, y: py * 100, active: true });
  }

  function handleEnter() {
    onActivateAccent();
    setGlowPos((prev) => ({ ...prev, active: true }));
  }

  function handleLeave() {
    onResetAccent();
    setTransform("perspective(1100px) rotateX(0deg) rotateY(0deg) translateZ(0px)");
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
          ? "transform 90ms ease-out, border-color 180ms ease"
          : "transform 420ms cubic-bezier(0.23, 1, 0.32, 1), border-color 180ms ease",
      }}
      className="group relative flex h-full flex-col justify-between overflow-hidden rounded-[6px] border border-slate-800 bg-[#08101f]/90 p-6 backdrop-blur-md hover:border-teal-400/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-200"
        style={{
          opacity: glowPos.active ? 1 : 0,
          background: `radial-gradient(300px circle at ${glowPos.x}% ${glowPos.y}%, ${accentHex}24, transparent 70%)`,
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
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [paused3D, setPaused3D] = useState(false);
  const [activeAccent, setActiveAccent] = useState("#14b8a6");
  const [focusedSlug, setFocusedSlug] = useState<string | null>(null);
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

  const moduleSpecs: EditorialModuleSpec[] = FEATURED_MODULES.map((mod) => ({
    slug: mod.slug,
    code: mod.code,
    shortLabel: mod.shortLabel,
    tags: mod.tags,
    title: mod.title,
    subtitle: mod.subtitle,
    queueName: queueNames[mod.queueKey] ?? "soc-worker",
    accentHex: mod.accentHex,
    policyLabel: mod.policyLabel,
    category: mod.category,
  }));

  const focusedModule =
    moduleSpecs.find((item) => item.slug === focusedSlug) ?? null;

  function triggerPulse(accent?: string, slug: string | null = null) {
    if (accent) setActiveAccent(accent);
    setFocusedSlug(slug);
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

  const heroExitProgress = Math.min(1, scrollY / 520);
  const heroParallaxStyle = {
    transform: `translate3d(0, ${(-heroExitProgress * 36).toFixed(1)}px, 0) scale(${(
      1 -
      heroExitProgress * 0.03
    ).toFixed(4)})`,
    opacity: Math.max(0.18, 1 - heroExitProgress * 0.72),
    willChange: "transform, opacity" as const,
  };

  const activeChapterIndex =
    scrollProgress < 0.22 ? 0 : scrollProgress < 0.52 ? 1 : scrollProgress < 0.8 ? 2 : 3;

  return (
    <div className="relative isolate min-h-screen bg-[#040710] text-slate-100 selection:bg-teal-400 selection:text-slate-950">
      {/* Minimal Brand Preloader (once per tab session, honors reduced motion) */}
      <EditorialPreloader />

      {/* Full-Viewport 4-Act Interactive 3D Stage */}
      <LusionStageCanvas
        paused={paused3D}
        accentHex={activeAccent}
        pulseSignal={pulseSignal}
      />

      {/* Directional Readability Scrim */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[1] bg-gradient-to-r from-[#040710]/90 via-[#040710]/48 to-transparent"
      />

      {/* Minimal Architectural Corner Viewfinder Brackets (Desktop Showcase Frame) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-4 z-20 hidden lg:block"
      >
        <span className="absolute top-16 left-0 h-5 w-5 border-t border-l border-slate-700/80" />
        <span className="absolute top-16 right-0 h-5 w-5 border-t border-r border-slate-700/80" />
        <span className="absolute bottom-0 left-0 h-5 w-5 border-b border-l border-slate-700/80" />
        <span className="absolute right-0 bottom-0 h-5 w-5 border-r border-b border-slate-700/80" />
      </div>

      {/* Right-Edge Minimal Chapter & Scroll Progress Rail */}
      <aside
        aria-label="Indikator progres scroll"
        className="fixed top-1/2 right-5 z-30 hidden -translate-y-1/2 flex-col items-end gap-3 xl:flex"
      >
        <span className="tabular-nums font-mono-data text-[10px] font-bold tracking-widest text-teal-300">
          {String(Math.round(scrollProgress * 100)).padStart(2, "0")}%
        </span>

        <div className="h-28 w-[2px] overflow-hidden bg-slate-800/90">
          <div
            className="w-full bg-teal-400 transition-transform duration-100"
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
                className={`font-mono-data rounded-[3px] px-1.5 py-0.5 text-[10px] font-semibold tracking-wider transition ${
                  active
                    ? "bg-teal-500/20 text-teal-300"
                    : "text-slate-500 hover:text-slate-200"
                }`}
              >
                {chap.label}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Editorial Floating Centered-Crest Header (.common-header architecture) */}
      <header className="editorial-header-bar fixed inset-x-0 top-0 z-40">
        <div className="mx-auto grid max-w-7xl grid-cols-3 items-center px-4 py-3 sm:px-8">
          {/* Left: Animated Burger-to-Close + Quick Catalog Drawer */}
          <div className="flex items-center justify-start gap-2">
            <EditorialBurgerButton
              open={menuOpen}
              onToggle={() => setMenuOpen((prev) => !prev)}
            />
            <button
              type="button"
              onClick={() => setCatalogOpen(true)}
              className="ui-wipe-btn hidden min-h-11 items-center gap-2 rounded-[3px] border border-slate-700/85 bg-[#060c18]/80 px-3.5 text-xs font-semibold tracking-[0.16em] text-slate-200 uppercase hover:border-teal-400 hover:text-white focus-visible:outline-2 focus-visible:outline-teal-400 md:inline-flex"
            >
              <span className="ui-wipe-label">5 Modul</span>
            </button>
          </div>

          {/* Center: Precision GUARDIANS Crest */}
          <div className="flex items-center justify-center">
            <GuardiansCrest href="/" subtitle="Sovereign SOC" />
          </div>

          {/* Right: Theme Toggle, 3D Control & Solid Wipe CTA */}
          <div className="flex items-center justify-end gap-2">
            <ThemeToggle compact />

            <button
              type="button"
              onClick={() => setPaused3D((prev) => !prev)}
              aria-pressed={paused3D}
              aria-label={paused3D ? "Aktifkan animasi 3D" : "Jeda animasi 3D"}
              className="ui-wipe-btn hidden min-h-11 items-center gap-2 rounded-[3px] border border-slate-700/85 bg-[#060c18]/80 px-3 text-xs font-semibold tracking-[0.16em] text-slate-200 uppercase hover:border-teal-400 hover:text-white focus-visible:outline-2 focus-visible:outline-teal-400 lg:inline-flex"
            >
              <span className="ui-wipe-label inline-flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${
                    paused3D ? "bg-amber-400" : "animate-pulse bg-teal-400"
                  }`}
                />
                <span>{paused3D ? "3D Jeda" : "3D Aktif"}</span>
              </span>
            </button>

            <Link
              href="/dashboard"
              className="editorial-solid-cta ui-wipe-btn ui-wipe-primary hidden min-h-11 items-center gap-2 rounded-[3px] border border-teal-400 bg-teal-400 px-4 text-xs font-bold tracking-[0.16em] text-slate-950 uppercase focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300 sm:inline-flex"
            >
              <span className="ui-wipe-label inline-flex items-center gap-2">
                <span>Buka SOC</span>
                <span aria-hidden="true">&rarr;</span>
              </span>
            </Link>
          </div>
        </div>
      </header>

      {/* Full-Screen Editorial Mega-Menu Overlay */}
      <EditorialMegaMenu open={menuOpen} onClose={() => setMenuOpen(false)} />

      {/* Slide-Out Editorial Module Filter & Spec Drawer */}
      <EditorialModuleDrawer
        open={catalogOpen}
        onClose={() => setCatalogOpen(false)}
        modules={moduleSpecs}
        selectedSlug={focusedSlug}
        onSelectModule={(mod) => triggerPulse(mod.accentHex, mod.slug)}
      />

      <main className="relative z-10">
        {/* ACT 1: EDITORIAL FULL-VIEWPORT 3D SHOWCASE HERO */}
        <section
          id="act-hero"
          className="mx-auto flex min-h-screen max-w-7xl flex-col justify-between px-4 pt-24 pb-6 sm:px-8"
        >
          <div
            style={heroParallaxStyle}
            className="my-auto grid items-center gap-10 py-6 lg:grid-cols-12"
          >
            <div className="max-w-2xl space-y-6 lg:col-span-7">
              <div className="inline-flex items-center gap-3 border-l-2 border-teal-400 pl-3">
                <span className="font-mono-data text-[11px] font-semibold tracking-[0.22em] text-teal-300 uppercase">
                  Act 01 // Sovereign Hybrid Perimeter
                </span>
              </div>

              <h1 className="font-editorial text-5xl font-bold leading-[0.94] tracking-tight text-white sm:text-7xl lg:text-[5.25rem]">
                Pertahanan Siber Instansi dengan Kendali Model Lokal
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">
                Orkestrasi AI LangGraph.js yang mengunci data sensitif internal ke Ollama lokal
                (fail-closed), mempercepat intelijen ancaman publik melalui 5 modul sensor, serta
                dilindungi antrean worker BullMQ dan Supabase Row-Level Security.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href="/dashboard"
                  className="editorial-solid-cta ui-wipe-btn ui-wipe-primary inline-flex min-h-12 items-center gap-3 rounded-[3px] border border-teal-400 bg-teal-400 px-6 py-3 text-xs font-bold tracking-[0.18em] text-slate-950 uppercase focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300"
                >
                  <span className="ui-wipe-label inline-flex items-center gap-2.5">
                    <span>Masuk Ruang Komando</span>
                    <span aria-hidden="true">&rarr;</span>
                  </span>
                </Link>

                <button
                  type="button"
                  onClick={() => setCatalogOpen(true)}
                  className="ui-wipe-btn inline-flex min-h-12 items-center gap-2.5 rounded-[3px] border border-slate-600 bg-[#060c18]/85 px-6 py-3 text-xs font-bold tracking-[0.18em] text-slate-100 uppercase hover:border-teal-400 hover:text-white focus-visible:outline-2 focus-visible:outline-teal-400"
                >
                  <span className="ui-wipe-label">Jelajahi Katalog 5 Modul</span>
                </button>

                <Link
                  href="/login"
                  className="ui-wipe-btn inline-flex min-h-12 items-center rounded-[3px] border border-slate-800 bg-transparent px-5 py-3 text-xs font-semibold tracking-[0.18em] text-slate-300 uppercase hover:border-slate-500 hover:text-white focus-visible:outline-2 focus-visible:outline-teal-400"
                >
                  <span className="ui-wipe-label">Autentikasi</span>
                </Link>
              </div>
            </div>

            {/* Right Showcase Readout Panel Floating Over 3D Stage */}
            <div className="hidden lg:col-span-5 lg:flex lg:flex-col lg:items-end lg:justify-end">
              <div className="mt-56 w-full max-w-xs border border-slate-800/90 bg-[#060c18]/80 p-4 backdrop-blur-md">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                  <span className="font-mono-data text-[10px] font-semibold tracking-[0.2em] text-teal-400 uppercase">
                    Fokus Reaktor 3D
                  </span>
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: activeAccent }}
                  />
                </div>
                <p className="font-editorial mt-3 text-2xl font-bold leading-none text-white">
                  {focusedModule ? focusedModule.title : "Inti Ollama Lokal"}
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  {focusedModule
                    ? focusedModule.subtitle
                    : "Zona privat RFC1918 dan log SIEM terkunci otomatis di perimeter lokal tanpa keluar ke cloud."}
                </p>
                <div className="mt-3 flex items-center justify-between border-t border-slate-800 pt-2.5">
                  <span className="font-mono-data text-[10px] text-slate-400 uppercase">
                    {focusedModule ? focusedModule.policyLabel : "FAIL-CLOSED CORE"}
                  </span>
                  {focusedModule ? (
                    <Link
                      href={`/dashboard/modules/${focusedModule.slug}`}
                      className="font-mono-data text-[11px] font-bold text-teal-400 hover:underline"
                    >
                      Buka &rarr;
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => triggerPulse("#14b8a6", null)}
                      className="font-mono-data text-[11px] font-bold text-teal-400 hover:underline"
                    >
                      Picu Sonar &rarr;
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Editorial Bottom 3D Stage Toolbar (.ui-toolbar inspired) */}
          <div className="space-y-3 pt-4">
            <div className="editorial-dock mx-auto w-full max-w-5xl rounded-[6px] p-1.5 shadow-2xl">
              <div
                role="toolbar"
                aria-label="Kontrol fokus panggung 3D GUARDIANS"
                className="grid grid-cols-3 divide-x divide-y divide-slate-800/80 sm:grid-cols-6 sm:divide-y-0"
              >
                <button
                  type="button"
                  data-active={focusedSlug === null ? "true" : "false"}
                  onClick={() => triggerPulse("#14b8a6", null)}
                  className={`ui-wipe-btn flex min-h-12 flex-col items-center justify-center px-2 py-2 text-center focus-visible:outline-2 focus-visible:outline-teal-400 ${
                    focusedSlug === null ? "text-teal-300" : "text-slate-300 hover:text-white"
                  }`}
                >
                  <span className="ui-wipe-label flex flex-col items-center">
                    <span className="font-mono-data text-[9px] text-slate-500">00</span>
                    <span className="text-[11px] font-bold tracking-[0.14em] uppercase">
                      PERIMETER
                    </span>
                  </span>
                </button>

                {moduleSpecs.map((mod) => {
                  const active = focusedSlug === mod.slug;
                  return (
                    <button
                      key={mod.slug}
                      type="button"
                      data-active={active ? "true" : "false"}
                      onClick={() => triggerPulse(mod.accentHex, mod.slug)}
                      className={`ui-wipe-btn flex min-h-12 flex-col items-center justify-center px-2 py-2 text-center focus-visible:outline-2 focus-visible:outline-teal-400 ${
                        active ? "text-teal-300" : "text-slate-300 hover:text-white"
                      }`}
                    >
                      <span className="ui-wipe-label flex flex-col items-center">
                        <span
                          className="font-mono-data text-[9px] font-bold"
                          style={{ color: mod.accentHex }}
                        >
                          {mod.code}
                        </span>
                        <span className="text-[11px] font-bold tracking-[0.14em] uppercase">
                          {mod.shortLabel}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Minimal Scroll Cue */}
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => scrollToSection("act-manifesto")}
                className="group inline-flex min-h-11 items-center gap-3 px-4 py-1 text-slate-300 transition hover:text-teal-300 focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                <span className="font-mono-data text-[10px] font-semibold tracking-[0.26em] uppercase">
                  Gulir untuk Arsitektur 3D
                </span>
                <span
                  aria-hidden="true"
                  className="relative h-6 w-[2px] overflow-hidden bg-slate-800"
                >
                  <span className="animate-scroll-beam absolute inset-x-0 top-0 h-3 bg-gradient-to-b from-transparent via-teal-400 to-white" />
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* ACT 2: EDITORIAL ARCHITECTURAL MANIFESTO */}
        <section id="act-manifesto" className="mx-auto max-w-7xl px-4 py-24 sm:px-8">
          <ScrollReveal3D direction="up">
            <div className="rounded-[6px] border border-slate-800/90 bg-[#070e1c]/88 p-6 shadow-2xl backdrop-blur-xl sm:p-10">
              <div className="grid items-start gap-8 lg:grid-cols-12">
                <div className="lg:col-span-5">
                  <p className="font-mono-data text-xs font-semibold tracking-[0.22em] text-teal-400 uppercase">
                    Act 02 // Exploded 3D Architecture
                  </p>
                  <h2 className="font-editorial mt-2 text-4xl font-bold leading-[0.96] tracking-tight text-white sm:text-6xl">
                    Kedaulatan Data,
                    <br />
                    <span className="text-teal-400">Tanpa Kompromi</span>
                  </h2>
                </div>

                <div className="space-y-5 lg:col-span-7">
                  <p className="text-base leading-relaxed text-slate-300">
                    Saat halaman digulir, cincin pelindung 3D di panggung utama terbuka
                    memperlihatkan inti lokal Ollama. Setiap indikator jaringan privat RFC1918,
                    log SIEM internal, dan artefak berkas sensitif terkunci di dalam perimeter
                    instansi tanpa pernah keluar ke layanan cloud.
                  </p>

                  <div className="flex flex-wrap gap-3">
                    <Link
                      href="/dashboard/audit-logs"
                      className="ui-wipe-btn ui-wipe-primary inline-flex min-h-11 items-center gap-2 rounded-[3px] border border-slate-700 bg-slate-900 px-5 py-2 text-xs font-bold tracking-[0.16em] text-white uppercase focus-visible:outline-2 focus-visible:outline-teal-400"
                    >
                      <span className="ui-wipe-label inline-flex items-center gap-2">
                        <span>Inspeksi Jejak Audit</span>
                        <span aria-hidden="true">&rarr;</span>
                      </span>
                    </Link>
                    <Link
                      href="/dashboard/approvals"
                      className="ui-wipe-btn inline-flex min-h-11 items-center gap-2 rounded-[3px] border border-slate-700 bg-slate-900 px-5 py-2 text-xs font-bold tracking-[0.16em] text-slate-200 uppercase hover:border-teal-400 hover:text-white focus-visible:outline-2 focus-visible:outline-teal-400"
                    >
                      <span className="ui-wipe-label">Antrean HITL Approvals</span>
                    </Link>
                  </div>
                </div>
              </div>

              <div className="my-8">
                <EditorialRuleCrosses count={5} />
              </div>

              <div className="grid divide-y divide-slate-800 border border-slate-800 sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
                <div className="bg-[#050a14]/90 p-5">
                  <p className="font-editorial text-4xl font-bold text-teal-400">05</p>
                  <p className="mt-2 text-sm font-bold text-white">Modul Sensor Aktif</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    OSINT, Phishing, Malware Forensik, Web Security, dan OS Hardening CIS.
                  </p>
                </div>
                <div className="bg-[#050a14]/90 p-5">
                  <p className="font-editorial text-4xl font-bold text-sky-400">06</p>
                  <p className="mt-2 text-sm font-bold text-white">Tabel RLS Supabase</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    Kontrol akses peran soc_analyst &amp; admin ditegakkan di level basis data.
                  </p>
                </div>
                <div className="bg-[#050a14]/90 p-5">
                  <p className="font-editorial text-4xl font-bold text-amber-400">HITL</p>
                  <p className="mt-2 text-sm font-bold text-white">Persetujuan Atomik</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    Active scan &amp; remediasi wajib alasan terverifikasi dan anti-duplikasi 409.
                  </p>
                </div>
                <div className="bg-[#050a14]/90 p-5">
                  <p className="font-editorial text-4xl font-bold text-emerald-400">00</p>
                  <p className="mt-2 text-sm font-bold text-white">Shell Exec LLM</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    Seluruh tool divalidasi skema Zod ketat tanpa eksekusi perintah shell mentah.
                  </p>
                </div>
              </div>
            </div>
          </ScrollReveal3D>
        </section>

        {/* KINETIC ARCHITECTURAL MARQUEE RIBBON */}
        <div
          aria-hidden="true"
          className="overflow-x-clip border-y border-slate-800/80 bg-[#050a14]/88 py-3.5 backdrop-blur-md"
        >
          <div className="animate-marquee-slow flex w-max items-center gap-8 whitespace-nowrap">
            {[...TICKER_ITEMS, ...TICKER_ITEMS].map((item, idx) => (
              <span
                key={`${item}-${idx}`}
                className="font-mono-data inline-flex items-center gap-8 text-xs font-semibold tracking-[0.22em] text-slate-400 uppercase"
              >
                <span>{item}</span>
                <span className="text-teal-400">+</span>
              </span>
            ))}
          </div>
        </div>

        {/* ACT 3: ASYMMETRIC EDITORIAL 5-MODULE SHOWCASE */}
        <section id="act-modules" className="mx-auto max-w-7xl px-4 py-24 sm:px-8">
          <ScrollReveal3D direction="up">
            <div className="flex flex-col gap-4 border-b border-slate-800 pb-6 md:flex-row md:items-end md:justify-between">
              <div>
                <p className="font-mono-data text-xs font-semibold tracking-[0.22em] text-teal-400 uppercase">
                  Act 03 // Warp Tunnel &amp; 5 Sensor Modules
                </p>
                <h2 className="font-editorial mt-2 text-4xl font-bold leading-[0.96] tracking-tight text-white sm:text-6xl">
                  5 Modul Keamanan Utama
                </h2>
              </div>
              <div className="flex flex-col items-start gap-3 md:items-end">
                <p className="max-w-md text-sm leading-relaxed text-slate-400 md:text-right">
                  Arahkan kursor pada kartu untuk memicu gelombang sonar pada reaktor 3D, atau
                  buka laci filter untuk membandingkan antrean tiap modul.
                </p>
                <button
                  type="button"
                  onClick={() => setCatalogOpen(true)}
                  className="ui-wipe-btn inline-flex min-h-11 items-center gap-2 rounded-[3px] border border-slate-700 bg-[#060c18]/90 px-4 text-xs font-bold tracking-[0.16em] text-slate-200 uppercase hover:border-teal-400 hover:text-white focus-visible:outline-2 focus-visible:outline-teal-400"
                >
                  <span className="ui-wipe-label">Buka Laci Filter Modul &rarr;</span>
                </button>
              </div>
            </div>
          </ScrollReveal3D>

          <div className="mt-8 grid gap-5 md:grid-cols-2">
            {moduleSpecs.map((mod, idx) => {
              const isFullWidthFeature = idx === moduleSpecs.length - 1;
              return (
                <div
                  key={mod.slug}
                  className={isFullWidthFeature ? "md:col-span-2" : ""}
                >
                  <ScrollReveal3D
                    direction={idx % 2 === 0 ? "left" : "right"}
                    delayMs={idx * 75}
                  >
                    <EditorialTiltCard
                      href={`/dashboard/modules/${mod.slug}`}
                      accentHex={mod.accentHex}
                      onActivateAccent={() => triggerPulse(mod.accentHex, mod.slug)}
                      onResetAccent={() => setActiveAccent("#14b8a6")}
                    >
                      <div
                        className={
                          isFullWidthFeature
                            ? "grid items-center gap-6 lg:grid-cols-12"
                            : ""
                        }
                      >
                        <div className={isFullWidthFeature ? "lg:col-span-8" : ""}>
                          <div className="flex items-center justify-between gap-3">
                            <span
                              className="font-editorial text-4xl font-bold leading-none tracking-tight"
                              style={{ color: mod.accentHex }}
                            >
                              {mod.code}
                            </span>
                            <span className="font-mono-data rounded-[3px] border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-300">
                              {mod.queueName}
                            </span>
                          </div>

                          <span
                            className="font-mono-data mt-4 inline-block rounded-[3px] border px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase"
                            style={{
                              borderColor: `${mod.accentHex}55`,
                              color: mod.accentHex,
                              backgroundColor: `${mod.accentHex}14`,
                            }}
                          >
                            {mod.policyLabel}
                          </span>

                          <h3 className="font-editorial mt-3 text-3xl font-bold leading-none text-white transition group-hover:text-teal-300">
                            {mod.title}
                          </h3>

                          <p className="mt-2.5 text-sm leading-relaxed text-slate-300">
                            {mod.subtitle}
                          </p>
                        </div>

                        {isFullWidthFeature ? (
                          <div className="flex flex-col items-start justify-between gap-3 border-t border-slate-800 pt-4 lg:col-span-4 lg:items-end lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
                            <p className="font-mono-data text-[11px] tracking-wider text-slate-400 lg:text-right">
                              {mod.tags}
                            </p>
                            <span className="font-mono-data inline-flex min-h-11 items-center gap-2 rounded-[3px] border border-slate-700 px-4 text-xs font-bold tracking-[0.16em] text-white uppercase transition group-hover:border-teal-400 group-hover:bg-teal-400 group-hover:text-slate-950">
                              <span>Buka Workspace Audit</span>
                              <span aria-hidden="true">&rarr;</span>
                            </span>
                          </div>
                        ) : null}
                      </div>

                      {!isFullWidthFeature ? (
                        <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-800 pt-4">
                          <p className="font-mono-data truncate text-[11px] tracking-wider text-slate-400">
                            {mod.tags}
                          </p>
                          <span
                            aria-hidden="true"
                            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[3px] border border-slate-700 text-sm text-white transition group-hover:translate-x-1 group-hover:border-teal-400 group-hover:bg-teal-400 group-hover:text-slate-950"
                          >
                            &rarr;
                          </span>
                        </div>
                      ) : null}
                    </EditorialTiltCard>
                  </ScrollReveal3D>
                </div>
              );
            })}
          </div>
        </section>

        {/* ACT 4: EDITORIAL COMMAND CONVERGENCE CTA */}
        <section id="act-command" className="mx-auto max-w-7xl px-4 py-24 sm:px-8">
          <ScrollReveal3D direction="up">
            <div className="rounded-[6px] border border-slate-800/90 bg-[#070e1c]/88 px-6 py-16 text-center shadow-2xl backdrop-blur-xl sm:px-12">
              <EditorialRuleCrosses count={5} />

              <p className="font-mono-data mt-8 text-xs font-semibold tracking-[0.24em] text-teal-400 uppercase">
                Act 04 // Siap Memulai Operasi SOC Instansi?
              </p>

              <h2 className="font-editorial mt-3 text-4xl font-bold leading-[0.95] tracking-tight text-white sm:text-6xl">
                Masuk ke Ruang Komando Sekarang
              </h2>

              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <Link
                  href="/dashboard"
                  className="editorial-solid-cta ui-wipe-btn ui-wipe-primary inline-flex min-h-12 items-center gap-2.5 rounded-[3px] border border-teal-400 bg-teal-400 px-7 py-3 text-xs font-bold tracking-[0.18em] text-slate-950 uppercase focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300"
                >
                  <span className="ui-wipe-label inline-flex items-center gap-2.5">
                    <span>Buka Dashboard SOC</span>
                    <span aria-hidden="true">&rarr;</span>
                  </span>
                </Link>
                <Link
                  href="/dashboard/incidents"
                  className="ui-wipe-btn inline-flex min-h-12 items-center rounded-[3px] border border-slate-600 bg-slate-900 px-6 py-3 text-xs font-bold tracking-[0.18em] text-slate-100 uppercase hover:border-teal-400 hover:text-white focus-visible:outline-2 focus-visible:outline-teal-400"
                >
                  <span className="ui-wipe-label">Lihat Daftar Insiden</span>
                </Link>
              </div>
            </div>
          </ScrollReveal3D>
        </section>
      </main>

      {/* ARCHITECTURAL 1PX INSTITUTIONAL FOOTER */}
      <footer className="relative z-10 border-t border-slate-800 bg-[#040710]/94 backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-8">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <GuardiansCrest href="/" compact subtitle="Hybrid SOC" />
              <p className="mt-3 text-xs leading-relaxed text-slate-400">
                Super App Operasi Keamanan Siber Hybrid untuk Instansi. Next.js, LangGraph.js,
                Ollama Lokal, BullMQ, dan Supabase RLS.
              </p>
            </div>

            <div>
              <p className="font-mono-data text-xs font-semibold tracking-wider text-slate-300 uppercase">
                Ruang Kerja
              </p>
              <ul className="mt-3 space-y-2 text-sm text-slate-400">
                <li>
                  <Link href="/dashboard" className="hover:text-teal-300">
                    Ringkasan SOC
                  </Link>
                </li>
                <li>
                  <Link href="/dashboard/incidents" className="hover:text-teal-300">
                    Insiden Keamanan
                  </Link>
                </li>
                <li>
                  <Link href="/dashboard/approvals" className="hover:text-teal-300">
                    Persetujuan HITL
                  </Link>
                </li>
                <li>
                  <Link href="/dashboard/audit-logs" className="hover:text-teal-300">
                    Log Audit Read-Only
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <p className="font-mono-data text-xs font-semibold tracking-wider text-slate-300 uppercase">
                5 Modul Sensor
              </p>
              <ul className="mt-3 space-y-2 text-sm text-slate-400">
                {FEATURED_MODULES.map((mod) => (
                  <li key={mod.slug}>
                    <Link
                      href={`/dashboard/modules/${mod.slug}`}
                      className="hover:text-teal-300"
                    >
                      {mod.title}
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
                  className="font-mono-data mt-3 inline-block text-sm text-teal-400 hover:underline"
                >
                  GET /api/health &rarr;
                </a>
              </div>

              <button
                type="button"
                onClick={scrollToTop}
                aria-label="Kembali ke atas halaman"
                className="ui-wipe-btn inline-flex min-h-11 w-fit items-center gap-2 rounded-[3px] border border-slate-700 bg-slate-900 px-4 text-xs font-bold tracking-[0.16em] text-slate-200 uppercase hover:border-teal-400 hover:text-white focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                <span className="ui-wipe-label inline-flex items-center gap-2">
                  <span>Ke Atas</span>
                  <span aria-hidden="true">&uarr;</span>
                </span>
              </button>
            </div>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-6 text-xs text-slate-500">
            <p>&copy; 2026 GUARDIANS Super App &bull; Institutional SOC Engineering</p>
            <p className="font-mono-data">Fail-Closed Local Ollama &bull; Zero Shell Exec</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
