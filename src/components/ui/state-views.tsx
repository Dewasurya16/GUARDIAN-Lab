"use client";

import type { ReactNode } from "react";
import { Gyro3DSpinner, Holo3DCubeLoader } from "@/components/ui/loader-3d";

export function ButtonSpinner({ className = "h-4 w-4" }: { className?: string }) {
  return <Gyro3DSpinner className={className} />;
}

export function LoadingSkeletonRows({
  rows = 4,
  label = "Memuat data operasional...",
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="space-y-4 rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5 backdrop-blur-md"
    >
      <Holo3DCubeLoader
        size="sm"
        label={label}
        sublabel="Memproses telemetri & verifikasi keamanan..."
      />
      <div className="space-y-2.5">
        {Array.from({ length: rows }).map((_, index) => (
          <div
            key={index}
            className="h-11 animate-pulse rounded-md bg-slate-800/70"
            aria-hidden="true"
          />
        ))}
      </div>
    </div>
  );
}

export function EmptyStatePanel({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-slate-700 bg-[#0b1220]/85 px-6 py-10 text-center backdrop-blur-md">
      <h3 className="text-base font-semibold text-white">{title}</h3>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-400">{description}</p>
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function ErrorStatePanel({
  title = "Gagal memuat data",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-red-500/50 bg-red-950/60 px-5 py-4 text-red-100 backdrop-blur-md"
    >
      <h3 className="text-sm font-bold text-red-200">{title}</h3>
      <p className="mt-1 text-sm text-red-100/90">{message}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 inline-flex min-h-11 items-center rounded-md border border-red-400/60 bg-red-900/60 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
        >
          Muat Ulang Data
        </button>
      ) : null}
    </div>
  );
}
