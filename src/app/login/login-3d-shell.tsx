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
    desc: "Seluruh aksi analis dan panggilan AI tercatat permanen via service_role.",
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
    <div className="relative isolate min-h-screen bg-canvas text-ink">
      <LusionStageCanvas
        paused={paused3D}
        accentHex="#9e3d2f"
        pulseSignal={pulseSignal}
      />

      {/* Matte readability overlay */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[1] bg-gradient-to-r from-[#040710]/94 via-[#040710]/68 to-[#040710]/82"
      />

      {/* Minimalist Top Bar */}
      <header className="relative z-20 border-b border-hairline bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-8">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-3 text-sm font-bold tracking-[0.22em] text-ink uppercase"
          >
            <span className="font-mono-data inline-flex h-7 w-7 items-center justify-center rounded-md border border-terracotta bg-terracotta text-xs font-bold text-terracotta-fg">
              G
            </span>
            <span>GUARDIANS</span>
          </Link>

          <div className="flex items-center gap-2">
            <ThemeToggle compact />
            <button
              type="button"
              onClick={() => setPulseSignal((p) => p + 1)}
              className="hidden min-h-11 items-center rounded-full border border-hairline bg-canvas px-3.5 text-xs font-semibold tracking-[0.14em] text-ink uppercase transition hover:border-terracotta hover:bg-tag sm:inline-flex"
            >
              Picu Sonar
            </button>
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
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto flex min-h-[calc(100vh-73px)] max-w-6xl items-center px-4 py-10 sm:px-8">
        <div className="grid w-full items-center gap-10 lg:grid-cols-12">
          {/* Left Column: Architectural Context & Guarantees */}
          <section className="order-2 space-y-6 lg:order-1 lg:col-span-7">
            <div>
              <p className="font-mono-data inline-flex items-center gap-2 rounded border border-hairline bg-tag px-3 py-1 text-[11px] font-semibold tracking-[0.18em] text-stone uppercase">
                GUARDIANS COMMAND GATE
              </p>
              <h1 className="mt-4 text-3xl font-bold tracking-tight text-ink sm:text-4xl lg:text-5xl lg:leading-[1.1]">
                Akses Terkendali Menuju Ruang Operasi SOC Hybrid
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-stone sm:text-base">
                Autentikasi berbasis sesi Supabase dengan validasi peran analis di sisi server
                serta dukungan pratinjau simulasi lokal khusus pengembangan.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              {SECURITY_GUARANTEES.map((item) => (
                <div
                  key={item.code}
                  className="rounded-lg border border-hairline bg-surface p-4"
                >
                  <p className="font-mono-data text-xs font-bold text-terracotta">
                    {item.code}
                  </p>
                  <h2 className="mt-1.5 text-xs font-bold text-ink">{item.title}</h2>
                  <p className="mt-1 text-xs leading-relaxed text-stone">
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Right Column: Matte Editorial Auth Card */}
          <section className="order-1 lg:order-2 lg:col-span-5">
            <div className="rounded-lg border border-hairline bg-surface p-6 sm:p-8">
              <div className="mb-6 border-b border-hairline pb-5">
                <span className="font-mono-data inline-block rounded border border-[var(--accent-tint-border)] bg-[var(--accent-tint-bg)] px-2.5 py-0.5 text-[11px] font-bold tracking-[0.14em] text-[var(--accent-tint-text)] uppercase">
                  Verifikasi Sesi SOC
                </span>
                <h2 className="mt-2.5 text-2xl font-bold tracking-tight text-ink">
                  Autentikasi Analis
                </h2>
                <p className="mt-1.5 text-sm text-stone">
                  Masuk atau daftarkan akun analis instansi untuk mengakses modul pemindaian,
                  riwayat, dan log audit.
                </p>
              </div>

              {children}

              <div className="mt-6 border-t border-hairline pt-4 text-center">
                <Link
                  href="/"
                  className="inline-flex min-h-11 items-center text-sm font-medium text-stone underline-offset-4 transition hover:text-terracotta hover:underline"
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
