"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CommandBriefing } from "@/features/command-center/briefing";

export interface BriefingData {
  briefing: CommandBriefing;
  modelName: string;
  generatedAt: string;
}

type Load =
  | { kind: "loading" }
  | { kind: "ready"; data: BriefingData; notice?: string }
  | { kind: "empty"; message: string }
  | { kind: "error"; message: string };

const FALLBACK = "Analisis AI gagal dimuat. Coba lagi.";
// Survives the card unmounting when the analyst switches tabs, so coming back shows the analysis at once
// instead of a loading flash and another server round trip. The server keeps its own 10 minute cache.
const CLIENT_TTL_MS = 5 * 60 * 1000;
const remembered = new Map<number, { data: BriefingData; at: number }>();

/** The analysis this browser last showed for a range, for the PDF and for Dian to read; null when none is fresh. */
export function rememberedBriefing(days: number): BriefingData | null {
  const memo = remembered.get(days);
  return memo && Date.now() - memo.at < CLIENT_TTL_MS ? memo.data : null;
}

const TIME = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });

/** The response crosses a network boundary; a wrong shape must show the error state, not crash the dashboard. */
function isBriefingData(value: unknown): value is BriefingData {
  if (!value || typeof value !== "object") return false;
  const data = value as Partial<BriefingData>;
  const briefing = data.briefing as Partial<CommandBriefing> | undefined;
  return (
    typeof data.modelName === "string" &&
    typeof data.generatedAt === "string" &&
    !!briefing &&
    typeof briefing.ringkasan === "string" &&
    (briefing.pola === null || typeof briefing.pola === "string") &&
    Array.isArray(briefing.saran) &&
    briefing.saran.every((item) => typeof item === "string")
  );
}

export function AiBriefingCard({ days }: { days: number }) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const inFlight = useRef<AbortController | null>(null);
  const latest = useRef<BriefingData | null>(null);

  const fetchBriefing = useCallback(
    async (refresh: boolean) => {
      const memo = remembered.get(days);
      if (!refresh && memo && Date.now() - memo.at < CLIENT_TTL_MS) {
        latest.current = memo.data;
        setLoad({ kind: "ready", data: memo.data });
        return;
      }
      inFlight.current?.abort();
      const controller = new AbortController();
      inFlight.current = controller;
      setLoad({ kind: "loading" });
      try {
        const response = await fetch(`/api/dashboard/command/briefing?days=${days}${refresh ? "&refresh=1" : ""}`, { cache: "no-store", signal: controller.signal });
        const body = (await response.json().catch(() => ({}))) as { data?: BriefingData; error?: { code?: string; message?: string } };
        if (response.status === 409) {
          setLoad({ kind: "empty", message: body.error?.message ?? "Belum ada data untuk dianalisis." });
          return;
        }
        if (!response.ok || !isBriefingData(body.data)) {
          const message = body.error?.message ?? FALLBACK;
          // A failed rewrite keeps the analysis already on screen; only the notice says it was not refreshed.
          if (refresh && latest.current) setLoad({ kind: "ready", data: latest.current, notice: message });
          else setLoad({ kind: "error", message });
          return;
        }
        latest.current = body.data;
        remembered.set(days, { data: body.data, at: Date.now() });
        setLoad({ kind: "ready", data: body.data });
      } catch {
        if (controller.signal.aborted) return;
        if (refresh && latest.current) setLoad({ kind: "ready", data: latest.current, notice: FALLBACK });
        else setLoad({ kind: "error", message: FALLBACK });
      }
    },
    [days],
  );

  useEffect(() => {
    void fetchBriefing(false);
    return () => inFlight.current?.abort();
  }, [fetchBriefing]);

  return (
    <section aria-labelledby="ai-briefing-title" aria-busy={load.kind === "loading"} className="rounded-lg border border-hairline bg-canvas px-3 py-2.5">
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h3 id="ai-briefing-title" className="text-sm font-semibold text-ink">
          Analisis AI
        </h3>
        {load.kind === "ready" || load.kind === "error" ? (
          <button
            type="button"
            onClick={() => void fetchBriefing(load.kind === "ready")}
            className="-my-2.5 inline-flex min-h-11 shrink-0 items-center text-xs font-semibold text-terracotta hover:underline"
          >
            {load.kind === "ready" ? "Tulis Ulang" : "Coba Lagi"}
          </button>
        ) : null}
      </div>

      {load.kind === "loading" ? (
        <div role="status" className="mt-2 space-y-1.5">
          <span className="sr-only">AI sedang membaca data</span>
          <p aria-hidden="true" className="text-xs text-stone">AI sedang membaca data...</p>
          {[100, 92, 70].map((width) => (
            <span key={width} aria-hidden="true" className="block h-3 animate-pulse rounded bg-tag" style={{ width: `${width}%` }} />
          ))}
        </div>
      ) : load.kind === "empty" ? (
        <p className="mt-1.5 text-xs text-stone">{load.message}</p>
      ) : load.kind === "error" ? (
        <p role="alert" className="mt-1.5 text-xs text-[var(--status-danger-text)]">
          {load.message}
        </p>
      ) : (
        <div className="mt-1.5 space-y-2 text-xs leading-relaxed text-ink">
          {load.notice ? (
            <p role="status" className="rounded bg-[var(--status-warn-bg)] px-2 py-1 text-[var(--status-warn-text)]">
              {load.notice} Analisis di bawah masih yang sebelumnya.
            </p>
          ) : null}
          <p>{load.data.briefing.ringkasan}</p>
          {load.data.briefing.pola ? (
            <p>
              <span className="font-semibold">Yang perlu diperhatikan: </span>
              {load.data.briefing.pola}
            </p>
          ) : null}
          <div>
            <p className="font-semibold">Saran langkah:</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-4">
              {load.data.briefing.saran.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ol>
          </div>
          <p className="text-[11px] text-stone">
            Ditulis AI ({load.data.modelName}) pukul {TIME.format(new Date(load.data.generatedAt))} WIB. AI bisa keliru, angka pastinya ada di grafik.
          </p>
        </div>
      )}
    </section>
  );
}
