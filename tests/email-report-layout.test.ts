import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmailReportButton } from "@/components/reports/email-report-button";

(globalThis as typeof globalThis & { React?: typeof React }).React = React;

const DUMMY_SOURCE = async () => ({
  format: "html" as const,
  fileName: "laporan.html",
  contentBase64: "",
});

describe("EmailReportButton & Module Export Toolbar Layout", () => {
  it("keeps EmailReportButton wrapper items-start so the button does not stretch to the caption width", () => {
    const html = renderToStaticMarkup(
      React.createElement(EmailReportButton, {
        kind: "web_security",
        source: DUMMY_SOURCE,
        className: "btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-3.5 text-xs",
      }),
    );

    expect(html).toContain("flex max-w-xs flex-col items-start gap-1");
    expect(html).toContain("Kirim ke Email Saya");
  });

  it("supports inline layout for wide toolbars so the Resend hint sits beside the button instead of hanging below", () => {
    const html = renderToStaticMarkup(
      React.createElement(EmailReportButton, {
        kind: "web_security",
        layout: "inline",
        source: DUMMY_SOURCE,
        className: "btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-3.5 text-xs",
      }),
    );

    expect(html).toContain("sm:flex-row sm:items-center sm:gap-3 xl:flex-row-reverse");
    expect(html).toContain("xl:text-right");
    expect(html).toContain("Kirim ke Email Saya");
  });

  it("separates Web Security export actions from the title header into a balanced two-zone bar", () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), "src/app/dashboard/modules/[module]/web-security-workspace.tsx"),
      "utf8",
    );

    const headerStart = source.indexOf("Modul 05 // Unified Web Security Command");
    const exportSectionStart = source.indexOf("Export PDF (Cetak)");
    expect(headerStart).toBeGreaterThan(-1);
    expect(exportSectionStart).toBeGreaterThan(headerStart);

    // The header row must no longer wrap export buttons inside a shrink-0 container beside the title.
    expect(source).not.toContain('className="flex shrink-0 flex-wrap gap-2"');
    expect(source).toContain('data-testid="web-security-export-bar"');
    expect(source).toContain('layout="inline"');
    expect(source).toContain("xl:flex-row xl:items-center xl:justify-between");
  });

  it("uses items-start on sibling module action bars containing EmailReportButton so sibling buttons never stretch vertically", () => {
    const siblingFiles = [
      "src/app/dashboard/modules/[module]/malware-workspace.tsx",
      "src/app/dashboard/modules/[module]/phishing-workspace.tsx",
      "src/app/dashboard/modules/[module]/os-hardening-report-panel.tsx",
      "src/app/dashboard/qr-phising/qr-report.tsx",
    ];

    for (const relPath of siblingFiles) {
      const source = fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
      const emailIdx = source.indexOf("<EmailReportButton");
      expect(emailIdx, `${relPath} should render EmailReportButton`).toBeGreaterThan(-1);

      const precedingBlock = source.slice(Math.max(0, emailIdx - 1800), emailIdx);
      expect(precedingBlock, `${relPath} export bar should align items-start`).toContain("items-start");
    }
  });
});
