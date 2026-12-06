import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children?: React.ReactNode;
    [key: string]: unknown;
  }) => React.createElement("a", { href, ...rest }, children),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
}));

vi.mock("@/components/theme/theme-toggle", () => ({
  ThemeToggle: () => React.createElement("button", { type: "button" }, "Theme"),
}));

vi.mock("@/components/three/lusion-stage-canvas", () => ({
  LusionStageCanvas: () =>
    React.createElement("div", { "data-testid": "lusion-stage-canvas" }),
}));

(globalThis as typeof globalThis & { React?: typeof React }).React = React;

const QUEUE_NAMES = {
  osint_phishing: "guardians-osint",
  malware_scan: "guardians-malware",
  web_security: "guardians-web-security",
  os_hardening: "guardians-os-hardening",
};

describe("Landing Hero CTA & Floating Menu (src/components/landing/lusion-guardians-landing.tsx)", () => {
  it("renders Buka Panel Keamanan CTA without the Autentikasi Analis hero button", async () => {
    const { LusionGuardiansLanding } = await import(
      "@/components/landing/lusion-guardians-landing"
    );
    const html = renderToStaticMarkup(
      React.createElement(LusionGuardiansLanding, { queueNames: QUEUE_NAMES }),
    );

    expect(html).toContain("Buka Panel Keamanan");
    expect(html).toContain('href="/dashboard"');
    expect(html).not.toContain("Autentikasi Analis");
  });

  it("renders floating translucent menu popover with pointer caret, item icons, active state, and action buttons", async () => {
    const { LusionGuardiansLanding } = await import(
      "@/components/landing/lusion-guardians-landing"
    );
    const html = renderToStaticMarkup(
      React.createElement(LusionGuardiansLanding, {
        queueNames: QUEUE_NAMES,
        initialMenuOpen: true,
      }),
    );

    expect(html).toContain('id="guardians-floating-menu"');
    expect(html).toContain("floating-menu-popover");
    expect(html).toContain('data-menu-caret="true"');
    expect(html).toContain("floating-menu-link-active");
    expect(html).toContain('aria-current="page"');
    expect(html).toContain("Beranda");
    expect(html).toContain("Ruang Komando SOC");
    expect(html).toContain("Manajemen Kasus");
    expect(html).toContain("Riwayat Pindai");
    expect(html).toContain("Log Audit");
    expect(html).toContain("Portal Autentikasi");
    expect(html).toContain("Daftar Akun");
    expect(html).toContain('href="/dashboard/modules/web-security"');
    expect(html).toContain("Web Security");
    expect(html).toContain('href="/api/health"');
    expect(html).toContain("Health API");
  });
});
