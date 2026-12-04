"use client";

import { useEffect, useRef } from "react";
import { QrAction } from "@/app/dashboard/qr-phising/qr-action";
import { QrCapture } from "@/app/dashboard/qr-phising/qr-capture";
import { QrContentCard } from "@/app/dashboard/qr-phising/qr-content-card";
import { QrHistory } from "@/app/dashboard/qr-phising/qr-history";
import { QrReport } from "@/app/dashboard/qr-phising/qr-report";
import { QrStage } from "@/app/dashboard/qr-phising/qr-stage";
import styles from "@/app/dashboard/qr-phising/qr.module.css";
import { ErrorStatePanel } from "@/components/ui/state-views";
import { useOfficialDomains } from "@/features/qr-phishing/use-official-domains";
import { useQrCamera } from "@/features/qr-phishing/use-qr-camera";
import { useQrScan } from "@/features/qr-phishing/use-qr-scan";
import { deriveQrVisualState } from "@/features/qr-phishing/visual-state";

const STEPS = ["Baca kode", "Bedah isi", "Periksa reputasi"];
// A stable reference keeps the 3D scene from redrawing on every render.
const NO_SOURCES: never[] = [];

export function QrView() {
  const scan = useQrScan();
  const official = useOfficialDomains();
  const camera = useQrCamera(scan.acceptCameraText);
  const error = camera.cameraError ?? scan.error;
  const reached = scan.report ? 3 : scan.content ? 2 : scan.reading || camera.active ? 1 : 0;
  const visualState = deriveQrVisualState({
    reading: scan.reading,
    cameraActive: camera.active,
    checking: scan.checking,
    content: scan.content,
    verdict: scan.report?.verdict ?? null,
  });

  const reportRef = useRef<HTMLDivElement | null>(null);
  const reportKey = scan.report?.scannedAt;
  // A new or reopened result is brought into view.
  useEffect(() => {
    if (!reportKey) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    reportRef.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "nearest" });
  }, [reportKey]);

  return (
    <div className="space-y-4">
      <header
        className={`${styles.hero} flex flex-col gap-3 rounded-2xl border border-teal-500/30 bg-[#08171a]/90 px-5 py-4 xl:flex-row xl:items-center xl:justify-between`}
      >
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">Pemindai QR Phising</h1>
          <p className="mt-0.5 text-sm text-slate-300">Ketahui isi kode QR sebelum membukanya.</p>
        </div>
        <ol aria-label="Tahapan pemeriksaan" className="flex flex-wrap gap-2">
          {STEPS.map((step, index) => (
            <li
              key={step}
              aria-current={reached === index + 1 ? "step" : undefined}
              className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                reached > index ? "border-teal-400/60 text-teal-200" : "border-slate-700 text-slate-400"
              }`}
            >
              <span className="font-mono-data">{index + 1}</span>
              {step}
            </li>
          ))}
        </ol>
      </header>

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7">
          <QrCapture
            videoRef={camera.videoRef}
            cameraActive={camera.active}
            onToggleCamera={() => (camera.active ? camera.stop() : void camera.start())}
            onImage={(file) => {
              camera.stop();
              void scan.readFile(file);
            }}
            preview={scan.preview}
            reading={scan.reading}
            sourceLabel={scan.sourceLabel}
          />
        </div>

        {/* Comes before the 3D scene so phones reach the button without scrolling past it. */}
        <div className="min-w-0 empty:hidden lg:order-last lg:col-span-12">
          <QrAction
            codes={scan.foundCodes}
            codesNotice={scan.codesNotice}
            selectedCode={scan.selectedCode}
            onSelectCode={scan.selectCode}
            canCheck={scan.content?.kind === "url"}
            checking={scan.checking}
            checked={Boolean(scan.report)}
            onCheck={() => void scan.checkLink(official.domains.map((entry) => entry.domain))}
          />
        </div>

        <div className="min-w-0 lg:col-span-5">
          <QrStage
            state={visualState}
            seed={scan.content ? JSON.stringify(scan.content) : ""}
            sources={scan.report?.sources ?? NO_SOURCES}
            caption={scan.sourceLabel ? `Sumber: ${scan.sourceLabel}` : "Menunggu kode QR"}
          />
        </div>
      </div>

      {error ? <ErrorStatePanel title="Pemindaian QR bermasalah" message={error} /> : null}

      {scan.report ? (
        <div ref={reportRef} className="scroll-mt-4">
          <QrReport key={scan.report.scannedAt} report={scan.report} savedNotice={scan.savedNotice} />
        </div>
      ) : null}

      {scan.content ? (
        <QrContentCard
          content={scan.content}
          finalUrl={scan.report?.finalUrl ?? null}
          onCheckLink={scan.openEmbeddedLink}
          official={official}
        />
      ) : null}

      <QrHistory
        entries={scan.history}
        loading={scan.historyLoading}
        error={scan.historyError}
        onReload={() => void scan.loadHistory()}
        onOpen={(entry) => {
          camera.stop();
          scan.openHistory(entry);
        }}
      />
    </div>
  );
}
