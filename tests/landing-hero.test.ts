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

function extractHeader(html: string): string {
  const match = html.match(/<header[\s\S]*?<\/header>/);
  expect(match).not.toBeNull();
  return match?.[0] ?? "";
}

describe("Landing Header Auth Controls (src/components/landing/lusion-guardians-landing.tsx)", () => {
  it("omits header Menu trigger, hides user name, and routes Buka Panel Keamanan to /login when unauthenticated", async () => {
    const { LusionGuardiansLanding } = await import(
      "@/components/landing/lusion-guardians-landing"
    );
    const html = renderToStaticMarkup(
      React.createElement(LusionGuardiansLanding, { queueNames: QUEUE_NAMES }),
    );
    const header = extractHeader(html);

    expect(header).toContain("Buka Panel Keamanan");
    expect(header).toContain('href="/login?next=/dashboard"');
    expect(header).not.toContain('href="/dashboard"');
    expect(header).toContain('href="/login"');
    expect(header).toContain(">Login<");
    expect(header).not.toContain('data-testid="header-user-name"');
    expect(header).not.toContain("guardians-floating-menu");
    expect(header).not.toContain("floating-menu-popover");
    expect(header).not.toContain(">Menu<");
    expect(html).not.toContain("Autentikasi Analis");
  });

  it("treats whitespace-only signedInUserName as unauthenticated", async () => {
    const { LusionGuardiansLanding } = await import(
      "@/components/landing/lusion-guardians-landing"
    );
    const html = renderToStaticMarkup(
      React.createElement(LusionGuardiansLanding, {
        queueNames: QUEUE_NAMES,
        signedInUserName: "   ",
      }),
    );
    const header = extractHeader(html);

    expect(header).toContain('href="/login?next=/dashboard"');
    expect(header).not.toContain('data-testid="header-user-name"');
  });

  it("renders user name to the right of Login and routes Buka Panel Keamanan straight to /dashboard when authenticated", async () => {
    const { LusionGuardiansLanding } = await import(
      "@/components/landing/lusion-guardians-landing"
    );
    const html = renderToStaticMarkup(
      React.createElement(LusionGuardiansLanding, {
        queueNames: QUEUE_NAMES,
        signedInUserName: "Sari Wulandari",
      }),
    );
    const header = extractHeader(html);

    const panelLinkIdx = header.indexOf("Buka Panel Keamanan");
    const loginIdx = header.indexOf(">Login<");
    const userNameIdx = header.indexOf('data-testid="header-user-name"');

    expect(panelLinkIdx).toBeGreaterThan(-1);
    expect(loginIdx).toBeGreaterThan(panelLinkIdx);
    expect(userNameIdx).toBeGreaterThan(loginIdx);
    expect(header).toContain('href="/dashboard"');
    expect(header).not.toContain('href="/login?next=/dashboard"');
    expect(header).toContain("Sari Wulandari");
    expect(header).toContain(">SW<");
    expect(header).not.toContain("guardians-floating-menu");
    expect(header).not.toContain(">Menu<");
  });

  it("derives clean initials without parenthetical suffixes for simulation display names", async () => {
    const { LusionGuardiansLanding } = await import(
      "@/components/landing/lusion-guardians-landing"
    );
    const html = renderToStaticMarkup(
      React.createElement(LusionGuardiansLanding, {
        queueNames: QUEUE_NAMES,
        signedInUserName: "Analis SOC (Simulasi Lokal)",
      }),
    );
    const header = extractHeader(html);

    expect(header).toContain("Analis SOC (Simulasi Lokal)");
    expect(header).toContain(">AS<");
  });
});
