import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BackupCodesPanel, backupCodesText } from "@/app/login/otp/backup-codes-panel";

const CODES = Array.from({ length: 10 }, (_, i) => `A${i}BCD-EFGHJ`);

describe("BackupCodesPanel", () => {
  const html = renderToStaticMarkup(React.createElement(BackupCodesPanel, { codes: CODES, continueLabel: "Lanjut ke Dashboard", onDone: () => {} }));

  it("lists every code once", () => {
    for (const code of CODES) expect(html).toContain(code);
    expect(html.match(/<li/g)).toHaveLength(10);
  });

  it("keeps the continue button off until the person confirms they saved the codes", () => {
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Lanjut ke Dashboard<\/button>/);
    expect(html).toContain("Saya sudah menyimpan kode ini di tempat aman");
  });

  it("names its actions and uses no em dash", () => {
    expect(html).toContain("Salin Semua Kode");
    expect(html).toContain("Unduh .txt");
    expect(html).not.toContain("—");
  });
});

describe("backupCodesText", () => {
  it("is a plain list with the time in WIB and a warning that a new set cancels it", () => {
    const text = backupCodesText(CODES, new Date("2026-12-08T03:00:00Z"));
    expect(text).toContain("10.00 WIB");
    expect(text).toContain(" 1. A0BCD-EFGHJ");
    expect(text).toContain("10. A9BCD-EFGHJ");
    expect(text).toMatch(/membatalkan semua kode/);
  });
});
