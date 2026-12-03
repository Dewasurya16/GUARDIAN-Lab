"use client";

import Link from "next/link";

const PLANNED_CAPABILITIES = [
  {
    code: "01",
    tag: "SS7 SIGNALING",
    title: "Deteksi Anomali Trafik SS7",
    description:
      "Pemantauan pesan signaling jaringan telekomunikasi SS7 untuk mengenali pola akses ilegal dan penyimpangan rute lintas operator.",
  },
  {
    code: "02",
    tag: "MAP/CAP AUDIT",
    title: "Audit Pelacakan Lokasi & Spoofing",
    description:
      "Pemeriksaan permintaan MAP/CAP mencurigakan (seperti ATI/PSI) yang mengindikasikan pelacakan lokasi perangkat atau spoofing jaringan.",
  },
  {
    code: "03",
    tag: "TELECOM DEFENSE",
    title: "Proteksi Intersepsi SMS & OTP",
    description:
      "Identifikasi indikasi pengalihan pesan SMS/OTP dan korelasi temuan ke insiden SOC dengan gerbang persetujuan HITL.",
  },
] as const;

export function Ss7ComingSoonWorkspace({ queueName }: { queueName: string }) {
  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-sky-300/85 uppercase">
          Module 06 // Coming Soon
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-bold tracking-tight text-white">
            SS7 Security Scan
          </h1>
          <span className="font-mono-data rounded-md border border-amber-500/35 bg-amber-950/40 px-2.5 py-0.5 text-xs font-semibold text-amber-200">
            {queueName}
          </span>
          <span className="font-mono-data rounded-full border border-amber-500/45 bg-amber-950/60 px-2.5 py-0.5 text-[11px] font-bold tracking-wider text-amber-200 uppercase">
            Coming Soon
          </span>
        </div>
        <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-slate-400">
          Analisis anomali trafik signaling telekomunikasi SS7 untuk deteksi pelacakan lokasi,
          intersepsi SMS/OTP, dan spoofing jaringan.
        </p>
      </div>

      <section
        aria-label="Status pengembangan modul SS7"
        className="rounded-xl border border-dashed border-amber-500/45 bg-[#0b1220]/90 p-6 backdrop-blur-md"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl space-y-2">
            <span className="font-mono-data inline-flex items-center gap-2 rounded border border-amber-500/40 bg-amber-950/60 px-2.5 py-1 text-[11px] font-bold tracking-wider text-amber-300 uppercase">
              Dalam Pengembangan · Rilis Berikutnya
            </span>
            <h2 className="text-lg font-bold text-white">
              Modul SS7 Security Scan Belum Aktif untuk Eksekusi Langsung
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              Engine analisis SS7 sedang disiapkan pada antrean worker{" "}
              <code className="font-mono-data rounded bg-slate-900 px-1.5 py-0.5 text-xs text-slate-200">
                {queueName}
              </code>{" "}
              dengan kebijakan isolasi data lokal dan audit read-only yang sama seperti 5 modul
              keamanan aktif lainnya.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              href="/dashboard"
              className="inline-flex min-h-11 items-center rounded-lg bg-teal-500 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-teal-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300"
            >
              Kembali ke Ringkasan SOC
            </Link>
            <Link
              href="/dashboard/modules/os-hardening"
              className="inline-flex min-h-11 items-center rounded-lg border border-slate-700 bg-slate-900/90 px-4 py-2 text-sm font-semibold text-slate-100 transition hover:border-teal-400 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400"
            >
              Buka OS Hardening Audit
            </Link>
          </div>
        </div>
      </section>

      <section aria-label="Rencana kapabilitas SS7 Security Scan" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-white">
            Rencana Kapabilitas Modul SS7
          </h2>
          <span className="font-mono-data text-xs text-slate-400">
            SS7 SIGNALING • MAP/CAP AUDIT • TELECOM DEFENSE
          </span>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {PLANNED_CAPABILITIES.map((cap) => (
            <div
              key={cap.code}
              className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5 backdrop-blur-md"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-data text-lg font-bold text-sky-300">
                    {cap.code}
                  </span>
                  <span className="font-mono-data rounded border border-slate-700 bg-[#060b16] px-2 py-0.5 text-[10px] font-semibold tracking-wider text-slate-300 uppercase">
                    {cap.tag}
                  </span>
                </div>
                <h3 className="mt-3 text-base font-bold text-white">{cap.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
                  {cap.description}
                </p>
              </div>
              <p className="font-mono-data mt-4 border-t border-slate-800/80 pt-3 text-[11px] font-semibold text-amber-300 uppercase">
                Status: Terjadwal
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
