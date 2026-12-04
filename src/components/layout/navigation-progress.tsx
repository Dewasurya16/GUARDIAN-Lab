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
        className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[2px] overflow-hidden bg-hairline"
      >
        <div
          className={`h-full bg-terracotta ${
            phase === "loading" ? "nav-progress-loading" : "nav-progress-done"
          }`}
        />
      </div>

      {phase === "loading" ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed right-5 bottom-5 z-[100] flex items-center gap-2.5 rounded-full border border-hairline bg-surface px-3.5 py-2 text-ink"
        >
          <Gyro3DSpinner className="h-4 w-4 text-terracotta" />
          <span className="font-mono-data text-[11px] font-semibold tracking-[0.14em] uppercase">
            Memuat Ruang Kerja...
          </span>
        </div>
      ) : null}
    </>
  );
}
