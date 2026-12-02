"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  EditorialBurgerButton,
  EditorialMegaMenu,
} from "@/components/editorial/editorial-mega-menu";
import { GuardiansCrest } from "@/components/editorial/guardians-crest";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { LusionStageCanvas } from "@/components/three/lusion-stage-canvas";

const SECURITY_GUARANTEES = [
  {
    code: "01",
    title: "Isolasi Ollama Lokal",
    desc: "IP RFC1918 dan log SIEM dikunci otomatis di zona lokal (fail-closed).",
  },
  {
    code: "02",
    title: "Verifikasi Peran Server",
    desc: "Status aktif user_profiles dan peran soc_analyst/admin dicek di server.",
  },
  {
    code: "03",
    title: "Audit Append-Only",
    desc: "Seluruh aksi analis dan keputusan HITL tercatat permanen via service_role.",
  },
] as const;

export function Login3DShell({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [paused3D, setPaused3D] = useState(false);
  const [pulseSignal, setPulseSignal] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPaused3D(true);
    }
  }, []);

  return (
    <div className="relative isolate min-h-screen bg-[#040710] text-slate-100 selection:bg-teal-400 selection:text-slate-950">
      <LusionStageCanvas
        paused={paused3D}
        accentHex="#14b8a6"
        pulseSignal={pulseSignal}
      />

      {/* Directional contrast scrim so login card and editorial typography stay sharp */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[1] bg-gradient-to-r from-[#040710]/94 via-[#040710]/68 to-[#040710]/84"
      />

      {/* Minimal Architectural Corner Brackets */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-4 z-20 hidden lg:block"
      >
        <span className="absolute top-16 left-0 h-5 w-5 border-t border-l border-slate-700/80" />
        <span className="absolute top-16 right-0 h-5 w-5 border-t border-r border-slate-700/80" />
        <span className="absolute bottom-0 left-0 h-5 w-5 border-b border-l border-slate-700/80" />
        <span className="absolute right-0 bottom-0 h-5 w-5 border-r border-b border-slate-700/80" />
      </div>

      {/* Centered-Crest Editorial Header */}
      <header className="editorial-header-bar relative z-30">
        <div className="mx-auto grid max-w-7xl grid-cols-3 items-center px-4 py-3 sm:px-8">
          <div className="flex items-center justify-start">
            <EditorialBurgerButton
              open={menuOpen}
              onToggle={() => setMenuOpen((prev) => !prev)}
            />
          </div>

          <div className="flex items-center justify-center">
            <GuardiansCrest href="/" subtitle="Command Gate" />
          </div>

          <div className="flex items-center justify-end gap-2">
            <ThemeToggle compact />
            <button
              type="button"
              onClick={() => setPulseSignal((p) => p + 1)}
              className="ui-wipe-btn hidden min-h-11 items-center rounded-[3px] border border-teal-500/45 bg-teal-950/60 px-3.5 text-xs font-semibold tracking-[0.16em] text-teal-300 uppercase hover:border-teal-300 hover:text-white focus-visible:outline-2 focus-visible:outline-teal-400 md:inline-flex"
            >
              <span className="ui-wipe-label">Sonar 3D</span>
            </button>
            <button
              type="button"
              onClick={() => setPaused3D((prev) => !prev)}
              aria-pressed={paused3D}
              className="ui-wipe-btn hidden min-h-11 items-center gap-2 rounded-[3px] border border-slate-700 bg-[#060c18]/85 px-3 text-xs font-semibold tracking-[0.16em] text-slate-200 uppercase hover:border-teal-400 hover:text-white focus-visible:outline-2 focus-visible:outline-teal-400 sm:inline-flex"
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
          </div>
        </div>
      </header>

      <EditorialMegaMenu open={menuOpen} onClose={() => setMenuOpen(false)} />

      <main className="relative z-10 mx-auto flex min-h-[calc(100vh-70px)] max-w-7xl items-center px-4 py-10 sm:px-8">
        <div className="grid w-full items-center gap-10 lg:grid-cols-12">
          {/* Left Column: Editorial Command Context & 1px Divided Guarantees */}
          <section className="order-2 space-y-6 lg:order-1 lg:col-span-7">
            <div>
              <div className="inline-flex items-center gap-3 border-l-2 border-teal-400 pl-3">
                <p className="font-mono-data text-[11px] font-semibold tracking-[0.22em] text-teal-300 uppercase">
                  GUARDIANS COMMAND GATE
                </p>
              </div>
              <h1 className="font-editorial mt-4 text-4xl font-bold leading-[0.95] tracking-tight text-white sm:text-6xl lg:text-[4.25rem]">
                Akses Terkendali Menuju Ruang Operasi SOC Hybrid
              </h1>
              <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">
                Autentikasi berbasis sesi Supabase dengan validasi peran analis di sisi server
                serta dukungan pratinjau simulasi lokal khusus pengembangan.
              </p>
            </div>

            <div className="grid divide-y divide-slate-800 border border-slate-800/90 bg-[#070e1c]/88 backdrop-blur-md sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              {SECURITY_GUARANTEES.map((item) => (
                <div key={item.code} className="p-4">
                  <p className="font-editorial text-2xl font-bold leading-none text-teal-400">
                    {item.code}
                  </p>
                  <h2 className="mt-2 text-xs font-bold tracking-wide text-white uppercase">
                    {item.title}
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Right Column: Sharp Editorial Auth Panel */}
          <section className="order-1 lg:order-2 lg:col-span-5">
            <div className="rounded-[6px] border border-slate-700/90 bg-[#0b1220]/94 p-6 shadow-2xl backdrop-blur-xl sm:p-8">
              <div className="mb-6 border-b border-slate-800 pb-5">
                <span className="font-mono-data inline-block rounded-[3px] border border-teal-500/40 bg-teal-500/10 px-2.5 py-0.5 text-[10px] font-bold tracking-[0.18em] text-teal-300 uppercase">
                  Verifikasi Sesi SOC
                </span>
                <h2 className="font-editorial mt-2.5 text-3xl font-bold leading-none tracking-tight text-white">
                  Autentikasi Analis
                </h2>
                <p className="mt-2 text-sm text-slate-400">
                  Masuk dengan kredensial instansi untuk mengakses 5 modul scanner, insiden,
                  persetujuan HITL, dan log audit.
                </p>
              </div>

              {children}

              <div className="mt-6 border-t border-slate-800 pt-4 text-center">
                <Link
                  href="/"
                  className="ui-wipe-btn inline-flex min-h-11 items-center rounded-[3px] px-4 text-xs font-bold tracking-[0.16em] text-slate-400 uppercase hover:text-white focus-visible:outline-2 focus-visible:outline-teal-400"
                >
                  <span className="ui-wipe-label">&larr; Kembali ke Beranda Utama</span>
                </Link>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
