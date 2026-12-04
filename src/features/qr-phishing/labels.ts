import type { QrSourceResult } from "@/features/qr-phishing/types";
import type { IocVerdict } from "@/lib/schemas/security";

/** Wording shared by the screen, the clipboard summary and the PDF. */
export const VERDICT_TEXT: Record<IocVerdict, { label: string; advice: string }> = {
  malicious: {
    label: "Berbahaya",
    advice: "Jangan buka tautan ini. Laporkan ke tim TI dan peringatkan penerima lain.",
  },
  suspicious: {
    label: "Mencurigakan",
    advice: "Jangan isi kata sandi, OTP, atau data pembayaran sebelum dipastikan lewat kanal resmi.",
  },
  benign: {
    label: "Risiko rendah",
    advice: "Tidak ada temuan pada sumber yang aktif. Ini bukan jaminan aman.",
  },
  unknown: {
    label: "Belum cukup bukti",
    advice: "Tidak ada sumber reputasi yang mengenal tautan ini. Perlakukan dengan hati-hati.",
  },
};

export const SOURCE_STATUS_TEXT: Record<QrSourceResult["status"], string> = {
  flagged: "Terdeteksi",
  clean: "Bersih",
  no_record: "Tidak ada catatan",
  error: "Gagal dihubungi",
  inactive: "Tidak aktif",
};
