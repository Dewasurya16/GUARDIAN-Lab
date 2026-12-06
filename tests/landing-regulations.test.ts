import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SOC_ANALYST_REGULATIONS } from "@/components/landing/lusion-guardians-landing";

const ALLOWED_OFFICIAL_HOSTS = new Set([
  "peraturan.bpk.go.id",
  "jdih.kemnaker.go.id",
  "bnsp.go.id",
]);

describe("Landing Footer: Dasar Regulasi SOC Analyst", () => {
  it("lists all 7 Indonesian SOC Analyst legal and competency regulations with verified official HTTPS links", () => {
    expect(SOC_ANALYST_REGULATIONS).toHaveLength(7);

    const ids = SOC_ANALYST_REGULATIONS.map((item) => item.id);
    expect(ids).toEqual([
      "uu-ite",
      "uu-pdp",
      "pp-pste",
      "perban-bssn-csirt",
      "kepmenaker-skkni-soc",
      "perban-bssn-kkni-soc",
      "sertifikasi-bnsp",
    ]);

    for (const reg of SOC_ANALYST_REGULATIONS) {
      expect(reg.label.trim().length).toBeGreaterThan(5);
      expect(reg.summary.trim().length).toBeGreaterThan(10);
      expect(reg.label).not.toContain("—");
      expect(reg.summary).not.toContain("—");

      const parsed = new URL(reg.href);
      expect(parsed.protocol).toBe("https:");
      expect(ALLOWED_OFFICIAL_HOSTS.has(parsed.hostname)).toBe(true);
    }
  });

  it("places Dasar Regulasi SOC Analyst directly beneath workspace navigation links with safe external link attributes", () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), "src/components/landing/lusion-guardians-landing.tsx"),
      "utf8",
    );
    const footerStart = source.indexOf("<footer");
    expect(footerStart).toBeGreaterThan(-1);
    const footer = source.slice(footerStart);

    const navLinksIdx = footer.indexOf("FOOTER_WORKSPACE_LINKS.map");
    const regHeadingIdx = footer.indexOf("Dasar Regulasi SOC Analyst");
    const modulesIdx = footer.indexOf("8 Modul Keamanan");
    const footerCreditIdx = footer.indexOf("Kelompok 1 IT Bootcamp 2026");

    expect(navLinksIdx).toBeGreaterThan(-1);
    expect(regHeadingIdx).toBeGreaterThan(navLinksIdx);
    expect(modulesIdx).toBeGreaterThan(regHeadingIdx);
    expect(footerCreditIdx).toBeGreaterThan(modulesIdx);
    expect(footer).toContain('target="_blank"');
    expect(footer).toContain('rel="noopener noreferrer"');
  });
});
