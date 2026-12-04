"use client";

import { SECONDARY_BUTTON } from "@/app/dashboard/qr-phising/ui";
import type { OtherQrContent } from "@/features/qr-phishing/parse-qr-actions";
import { parseQrContent } from "@/features/qr-phishing/parse-qr-content";

const LINK_IN_TEXT = /(?:https?:\/\/|www\.)[^\s<>"']+/gi;

function Rows({ rows }: { rows: Array<[string, string | null]> }) {
  return (
    <dl className="mt-3 space-y-2 text-sm">
      {rows
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-slate-400">{label}</dt>
            <dd className="font-semibold break-all whitespace-pre-wrap text-slate-100">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

function describe(content: OtherQrContent) {
  switch (content.kind) {
    case "message":
      return {
        title: content.channel === "sms" ? "Draf SMS siap kirim" : "Draf email siap kirim",
        advice: "Jangan kirim OTP, PIN, atau data pribadi. SMS ke nomor khusus bisa memotong pulsa.",
        rows: [
          ["Tujuan", content.recipient],
          ["Subjek", content.subject],
          ["Isi pesan", content.body],
        ] as Array<[string, string | null]>,
        links: content.body?.match(LINK_IN_TEXT) ?? [],
      };
    case "phone":
      return {
        title: "Panggilan telepon",
        advice: "Pastikan nomor ini ada di kanal resmi. Petugas asli tidak meminta OTP lewat telepon.",
        rows: [["Nomor", content.number]] as Array<[string, string | null]>,
        links: [],
      };
    case "contact":
      return {
        title: "Kartu kontak",
        advice: "Nama di kartu kontak bisa diisi bebas. Verifikasi nomor sebelum menyimpannya.",
        rows: [
          ["Nama", content.name],
          ["Organisasi", content.organization],
          ["Telepon", content.phones.join(", ")],
          ["Email", content.emails.join(", ")],
          ["Situs", content.links.join(", ")],
        ] as Array<[string, string | null]>,
        links: content.links,
      };
    case "location":
      return {
        title: "Titik lokasi",
        advice: "Pastikan lokasi sesuai dengan undangan atau pengumuman resmi.",
        rows: [["Koordinat", `${content.latitude}, ${content.longitude}`]] as Array<[string, string | null]>,
        links: [],
      };
    case "app":
      return {
        title: content.executable ? "Berbahaya: kode atau data tertanam" : "Tautan pembuka aplikasi",
        advice: content.executable
          ? "Kode QR ini membawa skrip atau data, bukan alamat situs. Jangan buka atau tempel ke browser."
          : "Tautan ini membuka aplikasi di ponsel. Buka hanya bila Anda mengenal aplikasi dan pengirimnya.",
        rows: [
          ["Skema", `${content.scheme}:`],
          ["Isi", content.uri],
        ] as Array<[string, string | null]>,
        links: [],
      };
  }
}

/** Nothing here is clickable on purpose: the payload is shown, never executed. */
export function QrActionCard({
  content,
  onCheckLink,
}: {
  content: OtherQrContent;
  onCheckLink: (link: string) => void;
}) {
  const view = describe(content);
  const danger = content.kind === "app" && content.executable;
  const links = view.links.filter((link) => parseQrContent(link).kind === "url");
  return (
    <>
      <h2 className={`text-sm font-bold ${danger ? "text-rose-300" : "text-white"}`}>{view.title}</h2>
      <Rows rows={view.rows} />
      <p
        className={`mt-3 rounded-lg border p-3 text-xs ${
          danger ? "border-rose-500/50 bg-rose-950/60 text-rose-100" : "border-slate-700 bg-slate-900 text-slate-200"
        }`}
      >
        {view.advice}
      </p>
      {links.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {links.map((link, index) => (
            <button key={`${index}-${link}`} type="button" onClick={() => onCheckLink(link)} className={SECONDARY_BUTTON}>
              <span className="break-all">Bedah tautan {link}</span>
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}
