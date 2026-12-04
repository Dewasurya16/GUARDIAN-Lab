import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AptHuntPanel, makeHuntExport } from "@/app/dashboard/modules/[module]/apt-hunt-panel";
import { createLocalHunt } from "@/lib/tools/apt-matcher";
import { normalizeIndicator } from "@/lib/tools/apt-indicator";

describe("hunt review and export", () => {
  it("renders the actor, historical label and provenance without active target links", () => {
    const report = createLocalHunt(normalizeIndicator("103.159.133.205")!);
    const html = renderToStaticMarkup(React.createElement(AptHuntPanel, { report }));
    expect(html).toContain("Earth Estries"); expect(html).toContain("Kecocokan historis"); expect(html).toContain("B5");
    expect(html).not.toContain('href="http://103.159.133.205'); expect(html).toContain("103[.]159[.]133[.]205");
  });
  it("renders the staged hunt estimate with categorical confidence and no active links", async () => {
    const { runStagedHunt } = await import("@/lib/tools/apt-hunt-pipeline");
    const report = createLocalHunt(normalizeIndicator("103.159.133.205")!);
    report.analysis = await runStagedHunt(report, { dns: { a: [], aaaa: [] } } as never, { externalAllowed: false, includeAi: false, classification: "public_ioc", routerConfig: {} as never });
    const html = renderToStaticMarkup(React.createElement(AptHuntPanel, { report }));
    expect(html).toContain("Perkiraan pelaku"); expect(html).toContain("Keyakinan rendah"); expect(html).toContain("Tahapan hunting");
    expect(html).not.toMatch(/\d+\s*%/); expect(html).not.toContain('href="http://103.159.133.205');
  });
  it("exports defanged indicators and strips queries from target, matching origins and evidence", () => {
    const report = createLocalHunt(normalizeIndicator("https://dropbox.com/Path?token=private-token")!);
    report.aptMatches = createLocalHunt(normalizeIndicator("https://dropbox.com/scl/fi/csggj44n9255y3vsjhh0p/wsNativePush.zip?rlkey=oaffvs9si6wkc6j4ccushn133&st=osdl9su7&dl=1")!).aptMatches;
    report.evidence.push({ id: "1", sourceId: "local", indicator: report.target, relation: "exact", summary: "Fixture", observedAt: null, fetchedAt: report.checkedAt });
    const output = makeHuntExport(report, true, "Tinjauan lokal"); const text = JSON.stringify(output);
    expect(text).not.toContain("private-token"); expect(text).not.toContain("rlkey="); expect(text).not.toContain("oaffvs9");
    expect(text).toContain("query/fragmen disembunyikan"); expect(output.review.reviewed).toBe(true);
    expect(output.dataset.version).toBe(report.dataset.version);
  });
});
