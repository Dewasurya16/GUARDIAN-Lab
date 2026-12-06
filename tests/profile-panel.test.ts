import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProfilePanel } from "@/app/dashboard/modules/[module]/profile-panel";
import type { IdentityNode, IdentityReport } from "@/features/identity-osint/types";

const node = (id: string, extra: Partial<IdentityNode>): IdentityNode => ({ id, label: id, kind: "profile", evidence: "published", source: "Apify", detail: "", url: `https://example.com/${id}`, ...extra });
const report = (nodes: IdentityNode[]): IdentityReport => ({ kind: "username", target: "jane", checkedAt: "2026-12-06T00:00:00Z", edges: [], sources: [], notices: [], searches: [],
  nodes: [{ id: "target", label: "jane", kind: "target", evidence: "input", source: "Input", detail: "" }, ...nodes] });

describe("location card in the profile panel", () => {
  it("lists every location signal with its source and strength so the analyst can check the estimate", () => {
    const html = renderToStaticMarkup(React.createElement(ProfilePanel, { report: report([
      node("li", { locationSignals: [{ kind: "profile_location", value: "Bandung, Jawa Barat", source: "LinkedIn (lokasi profil)" }] }),
      node("ig", { locationSignals: [{ kind: "geotag", value: "Bandung, Indonesia", count: 4, source: "Instagram (geotag posting)" }] }),
    ]) }));
    expect(html).toContain("Sinyal lokasi per sumber");
    expect(html).toMatch(/Kota[^<]*<\/span>\s*Bandung[^<]*·\s*LinkedIn \(lokasi profil\)\s*·\s*<span[^>]*>kuat/);
    expect(html).toMatch(/Bandung \(4 posting\)[^<]*·\s*Instagram \(geotag posting\)\s*·\s*<span[^>]*>sedang/);
  });

  it("shows no signal list when nothing points to a location", () => {
    const html = renderToStaticMarkup(React.createElement(ProfilePanel, { report: report([node("gh", {})]) }));
    expect(html).not.toContain("Sinyal lokasi per sumber");
  });
});
