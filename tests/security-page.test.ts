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
    const html = render({ simulation: false, loadFailed: false, authenticator: { addedAt: "2026-12-07T10:40:00Z" }, backupCodesRemaining: 7 });
    expect(html).toContain("Aktif");
    expect(html).toContain("17.40 WIB");
    expect(html).toContain("Ganti HP");
    expect(html).toContain("pemulihan lewat email");
    allButtonsAreTall(html);
    expect(html).not.toContain("—");
  });

  it("shows how many backup codes are left, with the action to make a new set", () => {
    const html = render({ simulation: false, loadFailed: false, authenticator: { addedAt: null }, backupCodesRemaining: 7 });
    expect(html).toContain("Sisa 7 kode yang belum dipakai.");
    expect(html).toContain("Buat Kode Cadangan Baru");
    allButtonsAreTall(html);
  });

  it("warns when no backup codes are left, and says so when the count could not be read", () => {
    expect(render({ simulation: false, loadFailed: false, authenticator: { addedAt: null }, backupCodesRemaining: 0 })).toContain(
      "Anda belum punya kode cadangan aktif",
    );
    expect(render({ simulation: false, loadFailed: false, authenticator: { addedAt: null }, backupCodesRemaining: null })).toContain(
      "Jumlah kode cadangan belum bisa dibaca.",
    );
  });

  it("explains simulation mode instead of offering a dead button", () => {
    const html = render({ simulation: true, loadFailed: false, authenticator: null, backupCodesRemaining: null });
    expect(html).toContain("Mode simulasi");
    expect(html).not.toContain("Ganti HP");
    expect(html).not.toContain("Kode Cadangan");
  });

  it("offers a retry when the factor list could not be read", () => {
    const html = render({ simulation: false, loadFailed: true, authenticator: null, backupCodesRemaining: null });
    expect(html).toContain('role="alert"');
    expect(html).toContain("Muat Ulang Data");
    expect(html).not.toContain("Ganti HP");
  });
});
