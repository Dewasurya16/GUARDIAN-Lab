"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { decodeQrFromSource } from "@/features/qr-phishing/decode-qr";

const FRAME_INTERVAL_MS = 300;
const FRAME_EDGE = 900;

/** Live camera reading. Frames stay in the browser; the camera stops after the first hit. */
export function useQrCamera(onDecoded: (raw: string) => void) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const session = useRef(0);
  const [active, setActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const stop = useCallback(() => {
    session.current += 1;
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setActive(false);
  }, []);

  useEffect(() => stop, [stop]);

  const start = useCallback(async () => {
    stop();
    const current = session.current;
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Kamera hanya tersedia lewat HTTPS atau localhost. Gunakan unggah gambar.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      // The user may have pressed stop or left while the permission prompt was open.
      if (current !== session.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      setActive(true);
    } catch (error) {
      if (current !== session.current) return;
      setCameraError(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "Izin kamera ditolak. Izinkan kamera di pengaturan browser atau unggah gambar."
          : "Kamera tidak bisa dibuka. Pastikan tidak sedang dipakai aplikasi lain.",
      );
    }
  }, [stop]);

  // The <video> element only exists once `active` is rendered, so the stream attaches here.
  useEffect(() => {
    const video = videoRef.current;
    if (!active || !video || !streamRef.current) return;
    video.srcObject = streamRef.current;
    void video.play().catch(() => setCameraError("Pratinjau kamera tidak bisa diputar."));
    timerRef.current = window.setInterval(() => {
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
      const raw = decodeQrFromSource(video, video.videoWidth, video.videoHeight, FRAME_EDGE);
      if (!raw) return;
      stop();
      onDecoded(raw);
    }, FRAME_INTERVAL_MS);
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      timerRef.current = null;
    };
  }, [active, onDecoded, stop]);

  return { videoRef, active, cameraError, start, stop };
}
