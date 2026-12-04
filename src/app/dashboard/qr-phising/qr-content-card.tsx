"use client";

import { useState } from "react";
import { OfficialDomains } from "@/app/dashboard/qr-phising/official-domains";
import { QrActionCard } from "@/app/dashboard/qr-phising/qr-action-card";
import { CARD } from "@/app/dashboard/qr-phising/ui";
import { analyzeLink } from "@/features/qr-phishing/link-anatomy";
import type { OfficialDomainList } from "@/features/qr-phishing/use-official-domains";
import { matchMerchant, type MerchantMatch } from "@/features/qr-phishing/match-merchant";
import type { QrContent } from "@/features/qr-phishing/parse-qr-content";

const MATCH_MESSAGE: Record<MerchantMatch, { text: string; className: string }> = {
  match: {
    text: "Nama cocok. Tetap periksa nominal sebelum membayar.",
    className: "border-emerald-500/50 bg-emerald-950/60 text-emerald-100",
  },
  partial: {
    text: "Nama hanya mirip sebagian. Konfirmasi ke penerima sebelum membayar.",
    className: "border-amber-500/50 bg-amber-950/60 text-amber-100",
  },
  mismatch: {
    text: "Nama BERBEDA. Jangan membayar sebelum penerima memastikan kode ini miliknya.",
    className: "border-rose-500/50 bg-rose-950/60 text-rose-100",
  },
};

function LinkCard({ url }: { url: string }) {
  const anatomy = analyzeLink(url);
  return (
    <>
      <h2 className="text-sm font-bold text-white">Bedah tautan</h2>
      {anatomy ? (
        <>
          <p className="font-mono-data mt-3 rounded-lg border border-slate-800 bg-[#060b16] p-3 text-sm break-all">
            <span className={anatomy.isSecure ? "text-slate-400" : "text-rose-300"}>{anatomy.protocol}</span>
            <span className="text-slate-400">{anatomy.subdomain}</span>
            <strong className="rounded bg-teal-950 px-1 text-teal-200">{anatomy.domain}</strong>
            <span className="text-slate-400">
              {anatomy.port}
              {anatomy.rest}
            </span>
          </p>
          <p className="mt-2 text-xs text-slate-400">
            Bagian yang disorot menentukan pemilik situs. Pastikan itu domain resmi yang Anda kenal.
          </p>
          {anatomy.cautions.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-200">
              {anatomy.cautions.map((caution) => (
                <li key={caution}>{caution}</li>
              ))}
            </ul>
          ) : null}
        </>
      ) : (
        <p className="font-mono-data mt-2 text-sm break-all text-slate-200">{url}</p>
      )}
      <p className="mt-3 text-xs text-slate-400">
        Saat diperiksa, server GUARDIANS membuka tautan untuk menelusuri pengalihan dan mengirim
        alamatnya ke layanan reputasi. Jangan periksa tautan berisi token pribadi.
      </p>
    </>
  );
}

function QrisCard({ content }: { content: Extract<QrContent, { kind: "qris" }> }) {
  const [expected, setExpected] = useState("");
  const match = matchMerchant(expected, content.merchantName);
  const rows: Array<[string, string]> = [
    ["Kota", content.merchantCity ?? "tidak dicantumkan"],
    ["NMID", content.nmid ?? "tidak dicantumkan"],
    ["Penyelenggara", content.providers.join(", ") || "tidak dicantumkan"],
    ["Jenis", content.isStatic ? "QRIS statis (stiker)" : "QRIS dinamis"],
    ["Nominal", content.amount ? `Rp ${content.amount}` : "diisi pembayar"],
  ];
  return (
    <>
      <h2 className="text-sm font-bold text-white">Pembayaran QRIS ke</h2>
      <p className="mt-1 text-2xl font-bold break-words text-teal-300">{content.merchantName}</p>
      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-slate-400">{label}</dt>
            <dd className="font-semibold break-all text-slate-100">{value}</dd>
          </div>
        ))}
      </dl>
      <p
        className={`mt-3 rounded-lg border p-3 text-xs ${
          content.checksumValid
            ? "border-slate-700 bg-slate-900 text-slate-200"
            : "border-rose-500/50 bg-rose-950/60 text-rose-100"
        }`}
      >
        {content.checksumValid
          ? "Checksum data cocok. Ini hanya berarti data tidak rusak, bukan bukti merchant asli."
          : "Checksum QRIS tidak cocok. Data rusak atau sudah diubah. Jangan membayar dengan kode ini."}
      </p>
      <label htmlFor="qris-expected" className="mt-4 block text-sm font-semibold text-slate-200">
        Anda berniat membayar siapa?
      </label>
      <input
        id="qris-expected"
        value={expected}
        onChange={(event) => setExpected(event.target.value)}
        placeholder="Ketik nama toko, panitia, atau lembaga"
        className="mt-1 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3 text-sm text-white placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-teal-300"
      />
      {match ? (
        <p role="status" className={`mt-2 rounded-lg border p-3 text-sm font-semibold ${MATCH_MESSAGE[match].className}`}>
          {MATCH_MESSAGE[match].text}
        </p>
      ) : null}
    </>
  );
}

interface QrContentCardProps {
  content: QrContent;
  finalUrl: string | null;
  onCheckLink: (link: string) => void;
  official: OfficialDomainList;
}

export function QrContentCard({ content, finalUrl, onCheckLink, official }: QrContentCardProps) {
  if (content.kind === "url") {
    const urls = finalUrl && finalUrl !== content.url ? [content.url, finalUrl] : [content.url];
    return (
      <div className="grid gap-4 lg:grid-cols-2">
        <div className={`${CARD} min-w-0`}>
          <LinkCard url={content.url} />
        </div>
        <div className={`${CARD} min-w-0`}>
          <OfficialDomains official={official} urls={urls} />
        </div>
      </div>
    );
  }
  return (
    <div className={CARD}>
      {content.kind === "message" ||
      content.kind === "phone" ||
      content.kind === "contact" ||
      content.kind === "location" ||
      content.kind === "app" ? (
        <QrActionCard content={content} onCheckLink={onCheckLink} />
      ) : null}
      {content.kind === "qris" ? <QrisCard key={content.merchantName + content.nmid} content={content} /> : null}
      {content.kind === "wifi" ? (
        <>
          <h2 className="text-sm font-bold text-white">Jaringan Wi-Fi</h2>
          <p className="mt-1 text-xl font-bold break-words text-teal-300">{content.ssid}</p>
          <p className="mt-2 text-sm text-slate-200">Keamanan: {content.security}</p>
          <p className="mt-2 text-xs text-slate-400">
            {content.security.toLowerCase() === "nopass"
              ? "Jaringan tanpa kata sandi: lalu lintas bisa disadap. Hindari untuk login atau pembayaran."
              : "Kata sandi tidak ditampilkan. Sambungkan hanya ke jaringan yang Anda kenal."}
          </p>
        </>
      ) : null}
      {content.kind === "text" ? (
        <>
          <h2 className="text-sm font-bold text-white">Teks biasa</h2>
          <p className="font-mono-data mt-2 text-sm break-all whitespace-pre-wrap text-slate-200">
            {content.text}
          </p>
          <p className="mt-2 text-xs text-slate-400">Bukan tautan web, jadi tidak dikirim ke mana pun.</p>
        </>
      ) : null}
    </div>
  );
}
