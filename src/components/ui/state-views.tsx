"use client";

import React, { type ReactNode } from "react";
import { Gyro3DSpinner, Holo3DCubeLoader } from "@/components/ui/loader-3d";

export function ButtonSpinner({ className = "h-4 w-4" }: { className?: string }) {
  return <Gyro3DSpinner className={className} />;
}

export function LoadingSkeletonRows({
  rows = 4,
  label = "Memuat data keamanan...",
  sublabel = "Memverifikasi sesi dan memuat data keamanan...",
}: {
  rows?: number;
  label?: string;
  sublabel?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="space-y-4 rounded-lg border border-hairline bg-surface p-5"
    >
      <Holo3DCubeLoader
        size="sm"
        label={label}
        sublabel={sublabel}
      />
      <div className="space-y-2.5">
        {Array.from({ length: rows }).map((_, index) => (
          <div
            key={index}
            className="h-11 animate-pulse rounded-md bg-tag"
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
    <div className="rounded-lg border border-dashed border-hairline bg-surface px-6 py-10 text-center">
      <h3 className="text-base font-semibold text-ink">{title}</h3>
      <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-stone">
        {description}
      </p>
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
      className="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-5 py-4 text-[var(--status-danger-text)]"
    >
      <h3 className="text-sm font-bold">{title}</h3>
      <p className="mt-1 text-sm leading-relaxed opacity-90">{message}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 inline-flex min-h-11 items-center rounded-md border border-[var(--status-danger-border)] bg-surface px-4 py-2 text-sm font-semibold text-[var(--status-danger-text)] transition hover:bg-tag"
        >
          Muat Ulang Data
        </button>
      ) : null}
    </div>
  );
}
