"use client";

import "../identity/report.css";
import "./breach-report.css";
import Link from "next/link";
import React, { useEffect, useState } from "react";
import { GuardiansLogoMark } from "@/components/brand/guardians-logo";
import { EmailReportButton, pdfSource } from "@/components/reports/email-report-button";
import { PdfDownloadButton } from "@/components/reports/pdf-download-button";
import { buildBreachReportView, isBreachReport, type BreachReportView } from "@/features/data-breach/report-view";
import { BREACH_REPORT_STORAGE_KEY, DATA_TYPE_LABEL, SEVERITY_LABEL, type BreachReport, type Severity } from "@/features/data-breach/types";

/** Severity colours always come with a glyph and a word. */
const TONE: Record<Severity, { tone: string; glyph: string }> = {
  kritis: { tone: "critical", glyph: "✕" }, tinggi: { tone: "serious", glyph: "◆" }, sedang: { tone: "warning", glyph: "!" }, rendah: { tone: "neutral", glyph: "i" },
};

function Level({ severity }: { severity: Severity }) {
  return <span className="pr-level"><span className="pr-dot" data-tone={TONE[severity].tone} aria-hidden="true">{TONE[severity].glyph}</span>{SEVERITY_LABEL[severity]}</span>;
}

export function BreachReportDocument({ view }: { view: BreachReportView }) {
  const { header } = view;
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});
  const [picValues, setPicValues] = useState<Record<string, string>>({});
  const [dueValues, setDueValues] = useState<Record<string, string>>({});

  return <article className="pr-paper">
    {header.demo ? <div className="br-demo-mark" aria-hidden="true">DATA CONTOH</div> : null}
    <header className="pr-cover">
      <div className="pr-brand">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <GuardiansLogoMark size={18} style={{ color: "#5eead4" }} />
          GUARDIANS · Data Breach
        </span>
        <span>{header.classification}</span>
      </div>
      <h1>{header.title}</h1>
      <p className="pr-sub">Domain {header.domain}{header.demo ? " · DATA CONTOH (fiktif)" : ""}</p>
      <div className="pr-cover-row">
        <p className="pr-meta">
          <span>Nomor <b>{header.number}</b></span><span>Dicari <b>{header.searchedAt}</b></span>
          <span>Dicetak <b>{header.printedAt}</b></span><span>Analis <b>{header.analyst}</b></span>
        </p>
      </div>
    </header>

    <section className="pr-section pr-keep">
      <h2 className="pr-h2"><span className="pr-no">01</span>Ringkasan</h2>
      <p className={`pr-lead br-conclusion${view.complete ? "" : " br-incomplete"}`}>{view.complete ? "✓ " : "! "}{view.conclusion}</p>
      {view.summary.length > 0 && <dl className="pr-tiles br-tiles">{view.summary.map(s => <div key={s.severity} className="pr-tile">
        <dt><Level severity={s.severity} /></dt><dd className="pr-num">{s.count} <small>akun</small></dd></div>)}</dl>}
    </section>

    <section className="pr-section">
      <h2 className="pr-h2"><span className="pr-no">02</span>Rencana tindakan <small>centang setelah dikerjakan; isi PIC dan tenggat</small></h2>
      {view.actionPlan.filter(g => g.items.length).map(group => <div key={group.group} className="br-group">
        <h3 className="pr-h3">{group.group}</h3>
        <table className="pr-table br-actions">
          <thead><tr><th className="br-check">✓</th><th>Tindakan</th><th className="br-pic">PIC</th><th className="br-due">Tenggat</th></tr></thead>
          <tbody>{group.items.map((item) => {
            const rowKey = `${group.group}:${item}`;
            const isChecked = Boolean(checkedItems[rowKey]);
            const pic = picValues[rowKey] ?? "";
            const due = dueValues[rowKey] ?? "";
            return (
              <tr key={rowKey}>
                <td className="br-check">
                  <label className="br-check-label">
                    <input
                      type="checkbox"
                      className="br-check-input no-print"
                      checked={isChecked}
                      onChange={() =>
                        setCheckedItems((prev) => ({ ...prev, [rowKey]: !prev[rowKey] }))
                      }
                      aria-label={`Tandai selesai: ${item}`}
                    />
                    <span
                      className={`br-box${isChecked ? " br-box-checked" : ""}`}
                      aria-hidden="true"
                    >
                      {isChecked ? "✓" : ""}
                    </span>
                  </label>
                </td>
                <td>{item}</td>
                <td className="br-field-cell">
                  <input
                    type="text"
                    className="br-cell-input no-print"
                    value={pic}
                    onChange={(event) =>
                      setPicValues((prev) => ({ ...prev, [rowKey]: event.target.value }))
                    }
                    placeholder="Isi PIC..."
                    aria-label={`PIC untuk tindakan: ${item}`}
                  />
                  <span className="br-print-value hidden print:inline">{pic}</span>
                </td>
                <td className="br-field-cell">
                  <input
                    type="text"
                    className="br-cell-input no-print"
                    value={due}
                    onChange={(event) =>
                      setDueValues((prev) => ({ ...prev, [rowKey]: event.target.value }))
                    }
                    placeholder="Isi tenggat..."
                    aria-label={`Tenggat untuk tindakan: ${item}`}
                  />
                  <span className="br-print-value hidden print:inline">{due}</span>
                </td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>)}
    </section>

    <section className="pr-section">
      <h2 className="pr-h2"><span className="pr-no">03</span>Daftar temuan {!view.aggregateOnly && <small>{view.findings.length + view.omitted} akun · kata sandi disamarkan</small>}</h2>
      {view.aggregateOnly ? <p className="pr-note">Pencarian Lunar tidak menyediakan detail per akun.</p> : view.findings.length ? <table className="pr-table br-findings">
        <thead><tr><th>Akun</th><th>Bahaya</th><th>Data bocor</th><th>Kata sandi</th><th>Sistem / sumber</th><th>Terakhir</th></tr></thead>
        <tbody>{view.findings.map(f => <tr key={f.account}>
          <td><b className="br-account">{f.account}</b>{f.name ? <><br />{f.name}</> : null}{f.phoneMasked ? <><br /><span className="br-mono">{f.phoneMasked}</span></> : null}</td>
          <td className="br-nowrap"><Level severity={f.severity} /></td>
          <td>{f.dataTypes.map(t => DATA_TYPE_LABEL[t]).join(", ")}</td>
          <td>{f.password ? <><span className="br-mono">{f.password.masked}</span><br />{f.password.length} karakter{f.password.sharedWith ? `, sama dengan ${f.password.sharedWith} akun lain` : ""}</>
            : f.hashTypes.length ? `Hash ${f.hashTypes.join(", ").toUpperCase()}` : "—"}</td>
          <td>{f.systems.map(s => <span key={s} className="br-mono br-block">{s}</span>)}{f.sources.join(", ")}</td>
          <td className="br-nowrap">{f.lastSeen ?? "—"}</td>
        </tr>)}</tbody>
      </table> : <p className="pr-note">Tidak ada akun terdampak.</p>}
      {view.omitted ? <p className="pr-note">{view.omitted} akun lainnya tidak dicetak; lihat halaman Data Breach.</p> : null}
    </section>

    <section className="pr-section pr-keep">
      <h2 className="pr-h2"><span className="pr-no">04</span>Sumber &amp; keterbatasan</h2>
      <table className="pr-table br-sources">
        <thead><tr><th>Sumber</th><th>Status</th><th className="pr-r">{view.aggregateOnly ? "Kejadian" : "Catatan"}</th><th>Keterangan</th></tr></thead>
        <tbody>{view.sources.map(s => <tr key={s.label}><td>{s.label}</td><td>{s.status}</td><td className="pr-r pr-num">{s.records ?? "—"}</td><td>{s.message}</td></tr>)}</tbody>
      </table>
      <ul className="br-limits">{view.limits.map(l => <li key={l}>{l}</li>)}</ul>
    </section>

    <section className="pr-section pr-keep">
      <h2 className="pr-h2"><span className="pr-no">05</span>Pengesahan</h2>
      <div className="br-signoff">{["Disusun oleh", "Diperiksa oleh", "Disetujui oleh"].map(role => <div key={role}>
        <p className="pr-h3">{role}</p>
        <div className="br-sign" />
        <p>Nama: ______________________</p><p>Jabatan: ____________________</p><p>Tanggal: ____________________</p>
      </div>)}</div>
    </section>
  </article>;
}

// jsPDF is large; it loads only when someone asks for the report.
async function buildBreachPdf(report: BreachReport, analyst: string) {
  const { buildDataBreachOfficialPdf } = await import("@/lib/reports/data-breach-pdf");
  return buildDataBreachOfficialPdf(report, analyst);
}

/** Reads the report handed over by the Data Breach workspace (sessionStorage) and renders it for printing. */
export function BreachReportClient({ analyst }: { analyst: string }) {
  const [state, setState] = useState<{ status: "loading" } | { status: "missing" } | { status: "ready"; report: BreachReport }>({ status: "loading" });
  useEffect(() => {
    try {
      let raw = window.sessionStorage.getItem(BREACH_REPORT_STORAGE_KEY);
      // Fallback when the browser did not copy sessionStorage to this tab: read it from the opener (same origin only).
      if (!raw) { try { raw = (window.opener as Window | null)?.sessionStorage.getItem(BREACH_REPORT_STORAGE_KEY) ?? null; if (raw) window.sessionStorage.setItem(BREACH_REPORT_STORAGE_KEY, raw); } catch { raw = null; } }
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (!isBreachReport(parsed)) { setState({ status: "missing" }); return; }
      setState({ status: "ready", report: parsed });
      // The browser proposes the page title as the PDF file name.
      document.title = `Laporan Kebocoran Data ${parsed.domain} ${parsed.id}`;
    } catch { setState({ status: "missing" }); }
  }, []);

  if (state.status === "loading") return <div className="pr-screen"><div className="pr-empty" role="status"><p>Menyiapkan laporan…</p></div></div>;
  if (state.status === "missing") return <div className="pr-screen"><div className="pr-empty">
    <h1>Laporan belum tersedia</h1>
    <p>Buka laporan dari halaman Data Breach: jalankan pencarian, lalu pilih &quot;Buat laporan PDF&quot;. Data laporan hanya disimpan sementara di tab browser ini.</p>
    <p style={{ marginTop: 14 }}><Link href="/dashboard/modules/data-breach">Buka Data Breach</Link></p>
  </div></div>;

  return <div className="pr-screen">
    <div className="pr-toolbar no-print">
      <p>Pratinjau laporan. <b>Unduh PDF</b> menyimpan laporan resmi GUARDIANS, file yang sama dengan lampiran email.</p>
      <PdfDownloadButton variant="paper" className="pr-btn pr-btn-primary" build={() => buildBreachPdf(state.report, analyst)} />
      <EmailReportButton kind="data_breach" variant="paper" className="pr-btn" label="Kirim PDF ke Email Saya" source={pdfSource(() => buildBreachPdf(state.report, analyst))} />
      <button type="button" className="pr-btn" onClick={() => window.close()}>Tutup</button>
    </div>
    <BreachReportDocument view={buildBreachReportView(state.report, analyst)} />
  </div>;
}
