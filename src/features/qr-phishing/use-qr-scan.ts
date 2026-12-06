"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { decodeQrCodesFromImage } from "@/features/qr-phishing/decode-qr";
import { decodeQrFromPdf, PDF_PAGE_LIMIT } from "@/features/qr-phishing/decode-pdf";
import { parseQrContent, type QrContent } from "@/features/qr-phishing/parse-qr-content";
import { QR_HISTORY_QUEUE, type QrLinkReport } from "@/features/qr-phishing/types";

const MAX_FILE_BYTES = 10 * 1024 * 1024;

export interface FoundQrCode {
  /** Null for codes found in a picture. */
  page: number | null;
  raw: string;
}

export interface QrHistoryEntry {
  id: string;
  createdAt: string;
  report: QrLinkReport;
  /** Set when the scan was filed into a case; such scans cannot be deleted from history. */
  caseId: string | null;
  caseCode: string | null;
}

/**
 * All behaviour of the QR phishing scanner. The view only renders this state, so the
 * UI can be replaced without touching decoding or API handling.
 */
export function useQrScan() {
  const [sourceLabel, setSourceLabel] = useState<string | null>(null);
  const [content, setContent] = useState<QrContent | null>(null);
  const [preview, setPreview] = useState<Blob | null>(null);
  const [foundCodes, setFoundCodes] = useState<FoundQrCode[]>([]);
  const [selectedCode, setSelectedCode] = useState(0);
  const [codesNotice, setCodesNotice] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [report, setReport] = useState<QrLinkReport | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [history, setHistory] = useState<QrHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);

  // A newer image invalidates any decode or link check still in flight.
  const generation = useRef(0);
  const historySequence = useRef(0);
  const activeRequest = useRef<AbortController | null>(null);

  const loadHistory = useCallback(async () => {
    const sequence = ++historySequence.current;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const response = await fetch(`/api/modules/jobs?queue=${QR_HISTORY_QUEUE}&limit=20`, {
        cache: "no-store",
      });
      const body = (await response.json().catch(() => null)) as {
        data?: Array<{ id: string; created_at: string; caseId?: string | null; caseCode?: string | null; result?: { qrReport?: QrLinkReport } | null }>;
        error?: { message?: string };
      } | null;
      if (sequence !== historySequence.current) return;
      if (!response.ok) {
        setHistoryError(body?.error?.message ?? `Gagal memuat riwayat (HTTP ${response.status}).`);
        return;
      }
      setHistory(
        (body?.data ?? []).flatMap((row) =>
          row.result?.qrReport
            ? [{ id: row.id, createdAt: row.created_at, report: row.result.qrReport, caseId: row.caseId ?? null, caseCode: row.caseCode ?? null }]
            : [],
        ),
      );
    } catch {
      if (sequence === historySequence.current) {
        setHistoryError("Koneksi ke server terputus saat memuat riwayat.");
      }
    } finally {
      if (sequence === historySequence.current) setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
    return () => activeRequest.current?.abort();
  }, [loadHistory]);

  const clearResult = useCallback(() => {
    generation.current += 1;
    activeRequest.current?.abort();
    setReport(null);
    setSavedNotice(null);
    setError(null);
    setReading(false);
    setChecking(false);
    return generation.current;
  }, []);

  const reset = useCallback(
    (label: string) => {
      setSourceLabel(label);
      setContent(null);
      setPreview(null);
      setFoundCodes([]);
      setSelectedCode(0);
      setCodesNotice(null);
      return clearResult();
    },
    [clearResult],
  );

  const readFile = useCallback(
    async (file: File) => {
      const current = reset(file.name || "gambar tempelan");
      if (file.size > MAX_FILE_BYTES) {
        setError("Ukuran berkas maksimal 10 MB.");
        return;
      }
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      if (!isPdf) setPreview(file);
      setReading(true);
      try {
        if (isPdf) {
          const result = await decodeQrFromPdf(file, () => current !== generation.current);
          if (current !== generation.current) return;
          const skipped =
            result.totalPages > result.pagesRead
              ? ` Hanya ${PDF_PAGE_LIMIT} halaman pertama dari ${result.totalPages} yang dibaca.`
              : "";
          const first = result.codes[0];
          if (!first) {
            setError(`Tidak ada kode QR yang terbaca di PDF ini.${skipped}`);
            return;
          }
          setFoundCodes(result.codes);
          setCodesNotice(`${result.codes.length} kode QR ditemukan.${skipped}`);
          setContent(parseQrContent(first.raw));
          return;
        }
        const codes = await decodeQrCodesFromImage(file);
        if (current !== generation.current) return;
        const first = codes[0];
        if (!first) {
          setError("Kode QR tidak terbaca. Gunakan foto yang lebih terang, tegak, dan dekat.");
          return;
        }
        if (codes.length > 1) {
          setFoundCodes(codes.map((raw) => ({ page: null, raw })));
          setCodesNotice(`${codes.length} kode QR ditemukan.`);
        }
        setContent(parseQrContent(first));
      } catch {
        if (current !== generation.current) return;
        setError(
          isPdf
            ? "PDF tidak bisa dibaca. Pastikan berkas tidak rusak atau dikunci kata sandi."
            : "Berkas tidak bisa dibuka sebagai gambar. Gunakan PNG, JPG, WEBP, atau PDF.",
        );
      } finally {
        if (current === generation.current) setReading(false);
      }
    },
    [reset],
  );

  const selectCode = useCallback(
    (index: number) => {
      const code = foundCodes[index];
      if (!code) return;
      clearResult();
      setSelectedCode(index);
      setContent(parseQrContent(code.raw));
    },
    [clearResult, foundCodes],
  );

  /** Hands a web address found inside a contact or message QR to the link checker. */
  const openEmbeddedLink = useCallback(
    (link: string) => {
      const parsed = parseQrContent(link);
      if (parsed.kind !== "url") return;
      clearResult();
      setContent(parsed);
    },
    [clearResult],
  );

  const acceptCameraText = useCallback(
    (raw: string) => {
      reset("kamera");
      setContent(parseQrContent(raw));
    },
    [reset],
  );

  // Screenshots can be pasted straight from the clipboard.
  useEffect(() => {
    function handlePaste(event: ClipboardEvent) {
      const file = Array.from(event.clipboardData?.files ?? []).find((item) =>
        item.type.startsWith("image/"),
      );
      if (!file) return;
      event.preventDefault();
      void readFile(file);
    }
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [readFile]);

  const checkLink = useCallback(async (officialDomains: string[]) => {
    if (content?.kind !== "url") return;
    const current = generation.current;
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    setChecking(true);
    setReport(null);
    setSavedNotice(null);
    setError(null);

    try {
      const response = await fetch("/api/modules/qr-phising", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: content.url, officialDomains }),
        signal: controller.signal,
      });
      const body = (await response.json().catch(() => null)) as {
        data?: { report: QrLinkReport; persistedToHistory: boolean };
        error?: { message?: string };
      } | null;
      if (current !== generation.current) return;
      if (!response.ok || !body?.data) {
        setError(body?.error?.message ?? `Gagal memeriksa tautan (HTTP ${response.status}).`);
        return;
      }
      setReport(body.data.report);
      setSavedNotice(
        body.data.persistedToHistory
          ? "Tersimpan di riwayat."
          : "Hasil belum tersimpan di riwayat.",
      );
      void loadHistory();
    } catch {
      if (controller.signal.aborted) return;
      setError("Koneksi ke server GUARDIANS terputus saat memeriksa tautan.");
    } finally {
      if (!controller.signal.aborted) setChecking(false);
    }
  }, [content, loadHistory]);

  const openHistory = useCallback(
    (entry: QrHistoryEntry) => {
      reset("riwayat");
      setContent({ kind: "url", url: entry.report.inputUrl });
      setReport(entry.report);
    },
    [reset],
  );

  const removeHistory = useCallback((id: string) => {
    setHistory((current) => current.filter((entry) => entry.id !== id));
  }, []);

  return {
    sourceLabel,
    content,
    preview,
    foundCodes,
    selectedCode,
    codesNotice,
    reading,
    checking,
    report,
    savedNotice,
    error,
    history,
    historyLoading,
    historyError,
    readFile,
    selectCode,
    openEmbeddedLink,
    acceptCameraText,
    checkLink,
    loadHistory,
    openHistory,
    removeHistory,
  };
}
