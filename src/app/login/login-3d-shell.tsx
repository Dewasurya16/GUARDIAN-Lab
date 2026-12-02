"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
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

      {/* Protective dark gradient so login card and left copy remain crystal clear */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[1] bg-gradient-to-r from-[#040710]/94 via-[#040710]/68 to-[#040710]/82"
      />

      {/* Top Bar */}
      <header className="relative z-20 border-b border-slate-800/70 bg-[#040710]/75 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-8">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-2.5 text-sm font-bold tracking-[0.2em] text-white uppercase"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-teal-400/50 bg-teal-500/15 font-mono text-xs font-bold text-teal-300">
              G
            </span>
            <span>GUARDIANS</span>
          </Link>

          <div className="flex items-center gap-2">
            <ThemeToggle compact />
            <button
              type="button"
              onClick={() => setPulseSignal((p) => p + 1)}
              className="hidden min-h-11 items-center rounded-full border border-teal-500/40 bg-teal-950/60 px-3.5 text-xs font-semibold tracking-wider text-teal-300 uppercase transition hover:border-teal-300 hover:text-white sm:inline-flex"
            >
              Picu Sonar 3D
            </button>
            <button
              type="button"
              onClick={() => setPaused3D((prev) => !prev)}
              aria-pressed={paused3D}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-700 bg-slate-900/90 px-3.5 text-xs font-semibold tracking-wider text-slate-200 uppercase transition hover:border-teal-400 hover:text-white"
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  paused3D ? "bg-amber-400" : "animate-pulse bg-teal-400"
                }`}
              />
              <span>{paused3D ? "3D Jeda" : "3D Aktif"}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto flex min-h-[calc(100vh-73px)] max-w-6xl items-center px-4 py-10 sm:px-8">
        <div className="grid w-full items-center gap-10 lg:grid-cols-12">
          {/* Left Column: Command Context & Guarantees */}
          <section className="order-2 space-y-6 lg:order-1 lg:col-span-7">
            <div>
              <p className="font-mono-data inline-flex items-center gap-2 rounded-md border border-teal-500/40 bg-teal-950/65 px-3 py-1 text-[11px] font-semibold tracking-[0.18em] text-teal-300 uppercase">
                GUARDIANS COMMAND GATE
              </p>
              <h1 className="mt-4 text-3xl font-bold tracking-tight text-white sm:text-4xl lg:text-5xl lg:leading-[1.12]">
                Akses Terkendali Menuju Ruang Operasi SOC Hybrid
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">
                Autentikasi berbasis sesi Supabase dengan validasi peran analis di sisi server
                serta dukungan pratinjau simulasi lokal khusus pengembangan.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              {SECURITY_GUARANTEES.map((item) => (
                <div
                  key={item.code}
                  className="rounded-xl border border-slate-800/90 bg-[#070e1c]/88 p-4 backdrop-blur-md"
                >
                  <p className="font-mono-data text-xs font-bold text-teal-400">
                    {item.code}
                  </p>
                  <h2 className="mt-1.5 text-xs font-bold text-white">{item.title}</h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Right Column: High-Contrast Frosted Dark Auth Card */}
          <section className="order-1 lg:order-2 lg:col-span-5">
            <div className="rounded-2xl border border-slate-700/90 bg-[#0b1220]/94 p-6 shadow-2xl backdrop-blur-xl sm:p-8">
              <div className="mb-6">
                <span className="font-mono-data inline-block rounded border border-teal-500/40 bg-teal-500/10 px-2.5 py-0.5 text-[11px] font-bold text-teal-300 uppercase">
                  Verifikasi Sesi SOC
                </span>
                <h2 className="mt-2 text-2xl font-bold tracking-tight text-white">
                  Autentikasi Analis
                </h2>
                <p className="mt-1.5 text-sm text-slate-400">
                  Masuk dengan kredensial instansi untuk mengakses insiden, persetujuan HITL, dan
                  log audit.
                </p>
              </div>

              {children}

              <div className="mt-6 border-t border-slate-800 pt-4 text-center">
                <Link
                  href="/"
                  className="inline-flex min-h-11 items-center text-sm font-medium text-slate-400 underline-offset-4 transition hover:text-white hover:underline"
                >
                  &larr; Kembali ke Beranda Utama
                </Link>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
