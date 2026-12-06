import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/theme/theme-provider", () => ({
  THEME_SNAP_EVENT: "guardians:theme-snap",
  useTheme: () => ({ theme: "light", preference: "light", setPreference: vi.fn() }),
}));

(globalThis as typeof globalThis & { React?: typeof React }).React = React;

const { ModuleVisualStageCanvas } = await import(
  "@/components/three/module-visual-stage-canvas"
);

describe("ModuleVisualStageCanvas (3D animated module hero stages)", () => {
  it.each([
    ["identity", "RADAR IDENTITAS SIAGA", "3D Konstelasi OSINT"],
    ["phishing", "PERISAI PHISHING SIAGA", "3D Perisai Email"],
    ["web_security", "SENSOR WEB PASIF SIAGA", "3D Kubah OWASP &amp; TLS"],
    ["data_breach", "MONITOR KEBOCORAN SIAGA", "3D Brankas Kredensial"],
  ] as const)(
    "renders %s variant with accessible status badge, pause button, and footer tag",
    (variant, expectedStatus, expectedTag) => {
      const html = renderToStaticMarkup(
        React.createElement(ModuleVisualStageCanvas, {
          variant,
          state: "idle",
          caption: "Target siap diperiksa",
          metricLabel: "Siaga",
        }),
      );

      expect(html).toContain(expectedStatus);
      expect(html).toContain(expectedTag);
      expect(html).toContain("Jeda 3D");
      expect(html).toContain("Target siap diperiksa");
      expect(html).toContain("Siaga");
    },
  );

  it("renders danger status label when threats are detected", () => {
    const html = renderToStaticMarkup(
      React.createElement(ModuleVisualStageCanvas, {
        variant: "data_breach",
        state: "danger",
        statusLabel: "KEBOCORAN TINGGI TERDETEKSI",
        caption: "Domain: instansi.go.id",
        metricLabel: "4 akun berisiko tinggi",
      }),
    );

    expect(html).toContain("KEBOCORAN TINGGI TERDETEKSI");
    expect(html).toContain("4 akun berisiko tinggi");
    expect(html).toContain("Domain: instansi.go.id");
  });
});
