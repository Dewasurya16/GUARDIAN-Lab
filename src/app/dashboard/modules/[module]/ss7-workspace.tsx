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
      <div className="border-b border-hairline pb-5">
        <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-terracotta uppercase">
          Module 06 // Coming Soon
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            SS7 Security Scan
          </h1>
          <span className="font-mono-data rounded border border-hairline bg-tag px-2.5 py-0.5 text-xs font-semibold text-ink">
            {queueName}
          </span>
          <span className="font-mono-data rounded-full border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-2.5 py-0.5 text-[11px] font-bold tracking-wider text-[var(--status-warn-text)] uppercase">
            Coming Soon
          </span>
        </div>
        <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-stone">
          Analisis anomali trafik signaling telekomunikasi SS7 untuk deteksi pelacakan lokasi,
          intersepsi SMS/OTP, dan spoofing jaringan.
        </p>
      </div>

      <section
        aria-label="Status pengembangan modul SS7"
        className="rounded-lg border border-dashed border-[var(--status-warn-border)] bg-surface p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl space-y-2">
            <span className="font-mono-data inline-flex items-center gap-2 rounded border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-2.5 py-1 text-[11px] font-bold tracking-wider text-[var(--status-warn-text)] uppercase">
              Dalam Pengembangan · Rilis Berikutnya
            </span>
            <h2 className="text-lg font-bold text-ink">
              Modul SS7 Security Scan Belum Aktif untuk Eksekusi Langsung
            </h2>
            <p className="text-sm leading-relaxed text-stone">
              Engine analisis SS7 sedang disiapkan pada antrean worker{" "}
              <code className="font-mono-data rounded border border-hairline bg-tag px-1.5 py-0.5 text-xs text-ink">
                {queueName}
              </code>{" "}
              dengan kebijakan isolasi data lokal dan audit read-only yang sama seperti 5 modul
              keamanan aktif lainnya.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              href="/dashboard"
              className="btn-editorial-primary inline-flex min-h-11 items-center rounded-md px-4 py-2 text-xs font-bold tracking-[0.12em] uppercase transition"
            >
              Kembali ke Ringkasan SOC
            </Link>
            <Link
              href="/dashboard/modules/os-hardening"
              className="inline-flex min-h-11 items-center rounded-md border border-hairline bg-canvas px-4 py-2 text-xs font-semibold tracking-[0.12em] text-ink uppercase transition hover:border-terracotta hover:bg-tag"
            >
              Buka OS Hardening Audit
            </Link>
          </div>
        </div>
      </section>

      <section aria-label="Rencana kapabilitas SS7 Security Scan" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-ink">
            Rencana Kapabilitas Modul SS7
          </h2>
          <span className="font-mono-data text-xs tracking-[0.12em] text-stone uppercase">
            SS7 SIGNALING · MAP/CAP AUDIT · TELECOM DEFENSE
          </span>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {PLANNED_CAPABILITIES.map((cap) => (
            <div
              key={cap.code}
              className="flex flex-col justify-between rounded-lg border border-hairline bg-surface p-5"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-data text-lg font-bold text-terracotta">
                    {cap.code}
                  </span>
                  <span className="font-mono-data rounded border border-hairline bg-tag px-2 py-0.5 text-[10px] font-semibold tracking-wider text-stone uppercase">
                    {cap.tag}
                  </span>
                </div>
                <h3 className="mt-3 text-base font-bold text-ink">{cap.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-stone">
                  {cap.description}
                </p>
              </div>
              <p className="font-mono-data mt-4 border-t border-hairline pt-3 text-[11px] font-semibold tracking-[0.12em] text-[var(--status-warn-text)] uppercase">
                Status: Terjadwal
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
