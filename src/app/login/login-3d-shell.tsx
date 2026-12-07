"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import Link from "next/link";
import { GuardiansLogo } from "@/components/brand/guardians-logo";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { LusionStageCanvas } from "@/components/three/lusion-stage-canvas";
import { LoginStageContext, type LoginStageControls } from "@/app/login/login-stage-context";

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

export function Login3DShell({
  children,
  kicker = "Verifikasi Sesi SOC",
  heading = "Autentikasi Analis",
  description = "Masuk atau daftarkan akun analis instansi untuk mengakses modul pemindaian, riwayat, dan log audit.",
  wide = false,
}: {
  children: ReactNode;
  kicker?: string;
  heading?: string;
  description?: string;
  /** For a step with two columns of its own (the QR enrolment): drops the side copy and widens the card. */
  wide?: boolean;
}) {
  const [paused3D, setPaused3D] = useState(false);
  const [pulseSignal, setPulseSignal] = useState(0);
  const [charge, setCharge] = useState(0);
  const stage = useMemo<LoginStageControls>(
    () => ({ pulse: () => setPulseSignal((p) => p + 1), setCharge }),
    [],
  );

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
        charge={charge}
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
            aria-label="Beranda GUARDIANS"
            className="inline-flex min-h-11 items-center"
          >
            <GuardiansLogo size="md" />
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

      <main className="relative z-10 mx-auto flex min-h-[calc(100vh-73px)] max-w-6xl items-center px-4 py-6 sm:px-8 sm:py-8">
        <div className="grid w-full items-start gap-8 lg:grid-cols-12 lg:items-center lg:gap-10">
          {/* Left Column: Architectural Context & Guarantees */}
          <section className={wide ? "hidden" : "order-2 space-y-6 lg:order-1 lg:col-span-7"}>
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
          <section className={wide ? "mx-auto w-full max-w-4xl lg:col-span-12" : "order-1 lg:order-2 lg:col-span-5"}>
            <TiltCard>
              <div className="mb-5 border-b border-hairline pb-4">
                <span className="font-mono-data inline-block rounded border border-[var(--accent-tint-border)] bg-[var(--accent-tint-bg)] px-2.5 py-0.5 text-[11px] font-bold tracking-[0.14em] text-[var(--accent-tint-text)] uppercase">
                  {kicker}
                </span>
                <h2 className="mt-2.5 text-2xl font-bold tracking-tight text-ink">
                  {heading}
                </h2>
                <p className="mt-1.5 text-sm text-stone">{description}</p>
              </div>

              <LoginStageContext.Provider value={stage}>{children}</LoginStageContext.Provider>

              <div className="mt-4 border-t border-hairline pt-2 text-center">
                <Link
                  href="/"
                  className="inline-flex min-h-11 items-center text-sm font-medium text-stone underline-offset-4 transition hover:text-terracotta hover:underline"
                >
                  &larr; Kembali ke Beranda Utama
                </Link>
              </div>
            </TiltCard>
          </section>
        </div>
      </main>
    </div>
  );
}

const MAX_TILT_DEG = 5;

/**
 * The auth card leans toward the pointer like a physical panel. Only for mouse and pen users who allow motion;
 * touch and reduced-motion visitors get a still card.
 */
function TiltCard({ children }: { children: ReactNode }) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const enabledRef = useRef(false);

  useEffect(() => {
    const query = window.matchMedia("(pointer: fine) and (prefers-reduced-motion: no-preference)");
    const update = () => {
      enabledRef.current = query.matches;
      if (!query.matches) cardRef.current?.style.setProperty("transform", "none");
    };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  function handleMove(event: PointerEvent<HTMLDivElement>) {
    const card = cardRef.current;
    if (!card || !enabledRef.current) return;
    const rect = card.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    card.style.transform = `perspective(1400px) rotateX(${(-y * MAX_TILT_DEG).toFixed(2)}deg) rotateY(${(x * MAX_TILT_DEG).toFixed(2)}deg)`;
  }

  function handleLeave() {
    if (cardRef.current && enabledRef.current) cardRef.current.style.transform = "perspective(1400px) rotateX(0deg) rotateY(0deg)";
  }

  return (
    <div
      ref={cardRef}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      className="auth-tilt-card rounded-lg border border-hairline bg-surface p-5 sm:px-8 sm:py-6"
    >
      {children}
    </div>
  );
}
