import { describe, expect, it } from "vitest";
import {
  ORBIT_RINGS,
  formatDayLabel,
  indicatorLinks,
  niceTicks,
  relatedIds,
  orbitLayout,
  segmentShares,
} from "@/components/command-center/chart-math";
import type { OrbitCase } from "@/features/command-center/stats";

const orbitCase = (id: string, severity: OrbitCase["severity"], sourceModule: OrbitCase["sourceModule"]): OrbitCase => ({
  id,
  code: `KS-${id}`,
  title: id,
  severity,
  sourceModule,
  indicator: null,
});

describe("niceTicks", () => {
  it("rounds the axis up to a clean whole-number step", () => {
    expect(niceTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(niceTicks(37)).toEqual([0, 10, 20, 30, 40]);
    expect(niceTicks(3)).toEqual([0, 1, 2, 3]);
  });

  it("keeps a usable axis when every value is zero", () => {
    expect(niceTicks(0)).toEqual([0, 1]);
  });
});

describe("segmentShares", () => {
  it("drops zero parts and returns rounded percentage labels that follow the input order", () => {
    const parts = segmentShares([
      { key: "malicious", value: 1 },
      { key: "suspicious", value: 0 },
      { key: "benign", value: 3 },
    ]);
    expect(parts.map((p) => p.key)).toEqual(["malicious", "benign"]);
    expect(parts[0]).toMatchObject({ share: 0.25, label: "25%" });
    expect(parts[1]).toMatchObject({ share: 0.75, label: "75%" });
  });

  it("returns nothing when the total is zero", () => {
    expect(segmentShares([{ key: "a", value: 0 }])).toEqual([]);
  });
});

describe("orbitLayout", () => {
  it("puts each module on its own ring and grows node size with severity", () => {
    const layout = orbitLayout([
      orbitCase("a", "critical", "web_security"),
      orbitCase("b", "low", "web_security"),
      orbitCase("c", "high", "malware_scan"),
    ]);
    const byId = Object.fromEntries(layout.map((node) => [node.id, node]));
    expect(byId.a!.ring).toBe(ORBIT_RINGS.indexOf("web_security"));
    expect(byId.c!.ring).toBe(ORBIT_RINGS.indexOf("malware_scan"));
    expect(byId.a!.radius).toBe(byId.b!.radius);
    expect(byId.a!.size).toBeGreaterThan(byId.b!.size);
    expect(byId.a!.angle).not.toBeCloseTo(byId.b!.angle);
  });

  it("lifts nodes higher as severity rises, with low cases resting on the ring plane", () => {
    const layout = orbitLayout([
      orbitCase("low", "low", "malware_scan"),
      orbitCase("med", "medium", "malware_scan"),
      orbitCase("high", "high", "malware_scan"),
      orbitCase("crit", "critical", "malware_scan"),
    ]);
    const elevations = layout.map((node) => node.elevation);
    expect(elevations[0]).toBe(0);
    expect(elevations).toEqual([...elevations].sort((a, b) => a - b));
    expect(new Set(elevations).size).toBe(4);
  });

  it("is deterministic so nodes do not jump between refreshes", () => {
    const input = [orbitCase("a", "high", "osint_phishing"), orbitCase("b", "medium", "osint_phishing")];
    expect(orbitLayout(input)).toEqual(orbitLayout(input));
  });
});

describe("indicatorLinks", () => {
  const withIndicator = (id: string, indicator: string | null) => ({ ...orbitCase(id, "high", "web_security"), indicator });

  it("chains cases that share an indicator, ignoring case and surrounding spaces", () => {
    const links = indicatorLinks([
      withIndicator("a", "evil.example"),
      withIndicator("b", " EVIL.example "),
      withIndicator("c", "other.example"),
      withIndicator("d", "evil.example"),
    ]);
    expect(links).toEqual([
      { from: "a", to: "b", indicator: "evil.example" },
      { from: "b", to: "d", indicator: "evil.example" },
    ]);
  });

  it("skips cases without an indicator and indicators seen only once", () => {
    expect(indicatorLinks([withIndicator("a", null), withIndicator("b", null), withIndicator("c", "x")])).toEqual([]);
  });

  it("lists every other case sharing an indicator, not only chain neighbours", () => {
    const links = indicatorLinks([withIndicator("a", "x"), withIndicator("b", "x"), withIndicator("c", "x")]);
    expect(relatedIds(links, "a")).toEqual(["b", "c"]);
    expect(relatedIds(links, "b")).toEqual(["a", "c"]);
    expect(relatedIds(links, "zzz")).toEqual([]);
  });
});

describe("formatDayLabel", () => {
  it("formats a WIB day key as a short Indonesian date", () => {
    expect(formatDayLabel("2026-12-05")).toBe("5 Des");
  });
});
