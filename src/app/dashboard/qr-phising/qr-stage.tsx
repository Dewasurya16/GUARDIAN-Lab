"use client";

import dynamic from "next/dynamic";
import type { QrSourceResult } from "@/features/qr-phishing/types";
import type { QrVisualState } from "@/features/qr-phishing/visual-state";

// Three.js is large and browser-only, so it loads after the page is usable.
const QrDissectionCanvas = dynamic(
  () => import("@/components/three/qr-dissection-canvas").then((module) => module.QrDissectionCanvas),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        className="flex h-full min-h-[360px] items-center justify-center rounded-xl border border-slate-800 bg-[#070d19] text-xs text-slate-400"
      >
        Menyiapkan kanvas 3D...
      </div>
    ),
  },
);

export function QrStage(props: { state: QrVisualState; seed: string; sources: QrSourceResult[]; caption: string }) {
  return <QrDissectionCanvas {...props} />;
}
