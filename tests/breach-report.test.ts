import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEMO_DOMAIN, demoRows } from "@/features/data-breach/demo";
import { readBreachRows, readStealerRows } from "@/features/data-breach/normalize";
import { buildBreachReport } from "@/features/data-breach/report";
import { buildBreachReportView } from "@/features/data-breach/report-view";
import { BreachReportDocument } from "@/app/report/data-breach/report-client";

(globalThis as typeof globalThis & { React?: typeof React }).React = React;

function buildSampleView() {
  const rows = demoRows();
  const breach = readBreachRows(rows.breach, DEMO_DOMAIN);
  const stealer = readStealerRows(rows.stealer, DEMO_DOMAIN);
  const report = buildBreachReport({
    domain: DEMO_DOMAIN,
    demo: true,
    sources: [
      { id: "breach_db", status: "berhasil", message: "Data contoh.", records: rows.breach.length },
      { id: "stealer_logs", status: "berhasil", message: "Data contoh.", records: rows.stealer.length },
    ],
    records: [...breach.records, ...stealer.records],
    capped: false,
  });
  return buildBreachReportView(report, "Analis SOC");
}

describe("Data Breach Printable PDF Report", () => {
  it("renders interactive checkboxes and inline PIC/Tenggat inputs for action plan rows", () => {
    const view = buildSampleView();
    const totalItems = view.actionPlan.reduce((sum, g) => sum + g.items.length, 0);
    expect(totalItems).toBeGreaterThan(0);

    const html = renderToStaticMarkup(React.createElement(BreachReportDocument, { view }));
    const checkboxMatches = html.match(/type="checkbox"/g) ?? [];
    const textInputMatches = html.match(/type="text"/g) ?? [];

    expect(checkboxMatches.length).toBe(totalItems);
    expect(textInputMatches.length).toBe(totalItems * 2);
    expect(html).toContain("br-check-input");
    expect(html).toContain("br-box");
    expect(html).toContain("print:inline");
  });

  it("prevents global dark-mode table row hover from blacking out white A4 PDF report rows", () => {
    const globalsCss = fs.readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
    const reportCss = fs.readFileSync(
      path.join(process.cwd(), "src/app/report/identity/report.css"),
      "utf8",
    );

    expect(globalsCss).toContain("table:not(.pr-table) tbody tr:hover");
    expect(reportCss).toContain("--table-row-hover: transparent");
    expect(reportCss).toContain(".pr-screen .pr-table tbody tr:hover");
  });
});
