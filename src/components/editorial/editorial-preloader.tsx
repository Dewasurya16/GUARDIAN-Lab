"use client";

import { useEffect, useState } from "react";
import { GuardiansShieldMark } from "@/components/editorial/guardians-crest";

const PRELOADER_SESSION_KEY = "guardians-editorial-intro-seen";

/**
 * Minimal architectural brand preloader inspired by luxury 3D web showcases.
 * Plays once per tab session (~460ms) and skips immediately when
 * prefers-reduced-motion is enabled so repeat navigation stays instantaneous.
 */
export function EditorialPreloader() {
  const [phase, setPhase] = useState<"hidden" | "visible" | "fading">("hidden");

  useEffect(() => {
    try {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        return;
      }
      if (sessionStorage.getItem(PRELOADER_SESSION_KEY) === "1") {
        return;
      }
      sessionStorage.setItem(PRELOADER_SESSION_KEY, "1");
    } catch {
      return;
    }

    setPhase("visible");
    const fadeTimer = window.setTimeout(() => setPhase("fading"), 420);
    const hideTimer = window.setTimeout(() => setPhase("hidden"), 780);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, []);

  if (phase === "hidden") {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      className={`editorial-mega-overlay pointer-events-none fixed inset-0 z-[100] flex flex-col items-center justify-center gap-6 transition-opacity duration-300 ${
        phase === "fading" ? "opacity-0" : "opacity-100"
      }`}
    >
      <div className="flex flex-col items-center gap-3 text-white">
        <GuardiansShieldMark className="h-12 w-12" />
        <p className="font-editorial text-2xl font-bold tracking-[0.28em]">
          GUARDIANS
        </p>
      </div>

      {/* Minimal rotating bar loader */}
      <div className="relative flex h-8 w-8 items-center justify-center">
        <span className="animate-editorial-load-spin block h-[2px] w-7 bg-teal-400" />
      </div>

      <p className="font-mono-data text-[10px] font-semibold tracking-[0.26em] text-slate-400 uppercase">
        INISIALISASI PANGGUNG 3D SOC
      </p>
    </div>
  );
}
