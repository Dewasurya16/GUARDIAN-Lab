import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IdentityToolPicker, loadToolSelection } from "@/app/dashboard/modules/[module]/identity-tool-picker";
import { IdentityReportDocument } from "@/app/report/identity/report-client";
import { TOOL_PRESETS, type IdentityToolId } from "@/features/identity-osint/tools";
import type { IdentityReport } from "@/features/identity-osint/types";

const username = { username: true, email: false, phone: false };
const picker = (selected: readonly IdentityToolId[], inputs = username) =>
  renderToStaticMarkup(React.createElement(IdentityToolPicker, { selected, onChange: () => {}, inputs }));
const pressed = (html: string) => [...html.matchAll(/<button[^>]*aria-pressed="true"[^>]*>([^<]*)</g)].map(m => m[1]);

describe("tool picker", () => {
  it("marks the matching preset and shows its estimate without a credit warning", () => {
    const html = picker(TOOL_PRESETS.standard);
    expect(pressed(html)).toEqual(["Standar"]);
    expect(html).toContain("±3 mnt");
    expect(html).not.toContain("kredit");
  });

  it("switches to Kustom and warns about credits once a paid tool is added", () => {
    const html = picker([...TOOL_PRESETS.standard, "google_maps"]);
    expect(pressed(html)).toEqual(["Kustom"]);
    expect(html).toContain("Memakai kredit Apify/TwitterAPI.");
  });

  it("says a username search needs a username tool", () => {
    expect(picker(["holehe"])).toContain("Pilih minimal satu tool pencarian username: Maigret, Sherlock, atau user-scanner.");
  });

  it("notes that a phone gets only offline metadata without ignorant", () => {
    const phone = { username: false, email: false, phone: true };
    expect(picker(TOOL_PRESETS.fast, phone)).toContain("Registrasi nomor (ignorant) tidak dipilih");
    expect(picker(TOOL_PRESETS.standard, phone)).not.toContain("Registrasi nomor (ignorant) tidak dipilih");
  });

  it("lists every tool and the always-on checks", () => {
    const html = picker(TOOL_PRESETS.fast);
    for (const label of ["Maigret", "user-scanner", "Registrasi nomor (ignorant)", "Lokasi TikTok", "Penjelasan AI", "Selalu aktif", "Laporan penyalahgunaan"]) expect(html).toContain(label);
  });
});

describe("saved tool selection", () => {
  it("falls back to the standard preset when nothing valid is stored", () => {
    expect(loadToolSelection(null)).toEqual([...TOOL_PRESETS.standard]);
    expect(loadToolSelection("{")).toEqual([...TOOL_PRESETS.standard]);
    expect(loadToolSelection('{"a":1}')).toEqual([...TOOL_PRESETS.standard]);
  });

  it("drops unknown and repeated IDs but keeps an empty choice", () => {
    expect(loadToolSelection('["maigret","nmap","maigret"]')).toEqual(["maigret"]);
    expect(loadToolSelection("[]")).toEqual([]);
  });
});

describe("tool line in the printed report", () => {
  const base: IdentityReport = { kind: "username", target: "jane", checkedAt: "2026-12-07T00:00:00Z", edges: [], sources: [], notices: [], searches: [],
    nodes: [{ id: "target", label: "jane", kind: "target", evidence: "input", source: "Input", detail: "" }] };
  const render = (report: IdentityReport) => renderToStaticMarkup(React.createElement(IdentityReportDocument, { report, trust: null, analyst: "Analis SOC" }));

  it("is absent on reports saved before the picker", () => {
    expect(render(base)).not.toContain("dipilih:");
  });

  it("names the preset and the selected tools", () => {
    expect(render({ ...base, tools: { selected: [...TOOL_PRESETS.fast], preset: "fast" } })).toContain("Preset Cepat · dipilih: Maigret");
  });
});
