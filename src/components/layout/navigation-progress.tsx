"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Gyro3DSpinner } from "@/components/ui/loader-3d";

/**
 * Thin top progress bar shown the instant an internal link is clicked, so slow
 * server-rendered dashboard pages (Supabase queries) never feel frozen.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const [phase, setPhase] = useState<"idle" | "loading" | "done">("idle");
  const safetyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    function clearSafetyTimer() {
      if (safetyTimerRef.current !== null) {
        window.clearTimeout(safetyTimerRef.current);
        safetyTimerRef.current = null;
      }
    }

    function handleClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const anchor = (event.target as HTMLElement | null)?.closest("a");
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;

      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:")) return;

      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) {
        return;
      }

      setPhase("loading");
      clearSafetyTimer();
      safetyTimerRef.current = window.setTimeout(() => setPhase("idle"), 12_000);
    }

    document.addEventListener("click", handleClick, true);
    return () => {
      document.removeEventListener("click", handleClick, true);
      clearSafetyTimer();
    };
  }, []);

  useEffect(() => {
    setPhase((prev) => (prev === "loading" ? "done" : prev));
    const timer = window.setTimeout(() => setPhase("idle"), 320);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  if (phase === "idle") return null;

  return (
    <>
      <div
        role="progressbar"
        aria-label="Memuat halaman"
        aria-busy={phase === "loading"}
        className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px] overflow-hidden"
      >
        <div
          className={`h-full bg-gradient-to-r from-teal-400 via-sky-400 to-teal-300 shadow-[0_0_12px_rgba(45,212,191,0.8)] ${
            phase === "loading" ? "nav-progress-loading" : "nav-progress-done"
          }`}
        />
      </div>

      {phase === "loading" ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed right-5 bottom-5 z-[100] flex items-center gap-2.5 rounded-full border border-teal-500/45 bg-[#060b16]/92 px-3.5 py-2 text-teal-300 shadow-2xl backdrop-blur-md"
        >
          <Gyro3DSpinner className="h-5 w-5" />
          <span className="font-mono-data text-[11px] font-bold tracking-wider uppercase">
            Memuat 3D...
          </span>
        </div>
      ) : null}
    </>
  );
}
