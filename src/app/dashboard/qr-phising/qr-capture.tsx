"use client";

import { useEffect, useState, type RefObject } from "react";
import styles from "@/app/dashboard/qr-phising/qr.module.css";
import { CARD, SECONDARY_BUTTON } from "@/app/dashboard/qr-phising/ui";

interface QrCaptureProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  cameraActive: boolean;
  onToggleCamera: () => void;
  onImage: (file: File) => void;
  preview: Blob | null;
  reading: boolean;
  sourceLabel: string | null;
}

function Corners() {
  return (
    <>
      <span aria-hidden="true" className={`${styles.corner} ${styles.topLeft}`} />
      <span aria-hidden="true" className={`${styles.corner} ${styles.topRight}`} />
      <span aria-hidden="true" className={`${styles.corner} ${styles.bottomLeft}`} />
      <span aria-hidden="true" className={`${styles.corner} ${styles.bottomRight}`} />
    </>
  );
}

export function QrCapture({
  videoRef,
  cameraActive,
  onToggleCamera,
  onImage,
  preview,
  reading,
  sourceLabel,
}: QrCaptureProps) {
  const [dragging, setDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!preview) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(preview);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [preview]);

  return (
    <div className={`${CARD} flex h-full flex-col gap-3`}>
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const file = event.dataTransfer.files[0];
          if (file) onImage(file);
        }}
        className={`${styles.frame} flex min-h-64 flex-1 items-center justify-center rounded-xl border bg-[#060b16] ${
          dragging ? "border-teal-300" : "border-slate-800"
        }`}
      >
        {cameraActive ? (
          <video
            ref={videoRef}
            muted
            playsInline
            aria-label="Pratinjau kamera untuk membaca kode QR"
            className="h-64 w-full object-cover"
          />
        ) : previewUrl ? (
          // A local blob preview: next/image cannot optimise it.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={previewUrl} alt="Pratinjau gambar yang dipindai" className="max-h-64 w-auto object-contain p-5" />
        ) : (
          <label className="flex min-h-64 w-full self-stretch cursor-pointer flex-col items-center justify-center gap-3 px-8 text-center focus-within:outline-2 focus-within:-outline-offset-4 focus-within:outline-teal-300">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-14 w-14 text-teal-300" fill="none" stroke="currentColor" strokeWidth="1.4">
              <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 19h1M19 14h1" />
            </svg>
            <span className="text-base font-bold text-white">Tarik gambar atau PDF ke sini</span>
            <span className="text-xs text-slate-400">
              atau klik untuk memilih berkas, atau tekan Ctrl+V untuk menempel screenshot
            </span>
            <input
              type="file"
              accept="image/*,application/pdf,.pdf"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) onImage(file);
              }}
            />
          </label>
        )}
        <Corners />
        {cameraActive || reading ? <span aria-hidden="true" className={styles.scanline} /> : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onToggleCamera} className={SECONDARY_BUTTON}>
          {cameraActive ? "Matikan Kamera" : "Pindai dengan Kamera"}
        </button>
        {previewUrl && !cameraActive ? (
          <label className={`${SECONDARY_BUTTON} cursor-pointer focus-within:outline-2 focus-within:outline-sky-300`}>
            Ganti Berkas
            <input
              type="file"
              accept="image/*,application/pdf,.pdf"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) onImage(file);
              }}
            />
          </label>
        ) : null}
        {sourceLabel ? <span className="text-xs break-all text-slate-400">Sumber: {sourceLabel}</span> : null}
      </div>
      <p role="status" className="text-xs text-slate-400">
        {reading
          ? "Membaca kode QR..."
          : cameraActive
            ? "Arahkan kamera ke kode QR. Kamera berhenti otomatis begitu kode terbaca."
            : "Berkas dibaca di browser dan tidak diunggah. Maksimal 10 MB, PDF sampai 10 halaman."}
      </p>
    </div>
  );
}
