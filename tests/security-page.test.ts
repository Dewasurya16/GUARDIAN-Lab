import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }) }));

import { SecurityClient } from "@/app/dashboard/keamanan/security-client";

const render = (props: React.ComponentProps<typeof SecurityClient>) => renderToStaticMarkup(React.createElement(SecurityClient, props));

function allButtonsAreTall(html: string) {
  for (const button of html.match(/<button[^>]*>/g) ?? []) expect(button).toContain("min-h-11");
}

describe("SecurityClient", () => {
  it("shows the active authenticator with its date in WIB, and the move-phone action", () => {
    const html = render({ simulation: false, loadFailed: false, authenticator: { addedAt: "2026-12-07T10:40:00Z" } });
    expect(html).toContain("Aktif");
    expect(html).toContain("17.40 WIB");
    expect(html).toContain("Ganti HP");
    expect(html).toContain("pemulihan lewat email");
    allButtonsAreTall(html);
    expect(html).not.toContain("—");
  });

  it("explains simulation mode instead of offering a dead button", () => {
    const html = render({ simulation: true, loadFailed: false, authenticator: null });
    expect(html).toContain("Mode simulasi");
    expect(html).not.toContain("Ganti HP");
  });

  it("offers a retry when the factor list could not be read", () => {
    const html = render({ simulation: false, loadFailed: true, authenticator: null });
    expect(html).toContain('role="alert"');
    expect(html).toContain("Muat Ulang Data");
    expect(html).not.toContain("Ganti HP");
  });
});
