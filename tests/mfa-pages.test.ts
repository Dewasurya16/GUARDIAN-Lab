import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }) }));

import { mfaPageRedirect } from "@/features/auth-mfa/mfa-state";
import { MfaChallengeForm } from "@/app/login/otp/mfa-challenge-form";
import { MfaEnrollForm } from "@/app/login/otp/daftar/mfa-enroll-form";
import { MfaRecoveryForm } from "@/app/login/otp/pemulihan/mfa-recovery-form";

describe("mfaPageRedirect", () => {
  const next = "/dashboard/riwayat";

  it("sends a satisfied session on to where it was going", () => {
    for (const page of ["challenge", "enroll", "recover"] as const) {
      expect(mfaPageRedirect(page, "satisfied", next)).toBe(next);
    }
  });

  it("keeps each step on its own page", () => {
    expect(mfaPageRedirect("challenge", "challenge", next)).toBeNull();
    expect(mfaPageRedirect("recover", "challenge", next)).toBeNull();
    expect(mfaPageRedirect("enroll", "enroll", next)).toBeNull();
  });

  it("sends a session without an authenticator to enrolment, carrying next", () => {
    expect(mfaPageRedirect("challenge", "enroll", next)).toBe("/login/otp/daftar?next=%2Fdashboard%2Friwayat");
    expect(mfaPageRedirect("recover", "enroll", next)).toBe("/login/otp/daftar?next=%2Fdashboard%2Friwayat");
  });

  it("never shows a new QR to an account that already has an authenticator", () => {
    expect(mfaPageRedirect("enroll", "challenge", next)).toBe("/login/otp?next=%2Fdashboard%2Friwayat");
  });
});

function allButtonsAreTall(html: string) {
  for (const button of html.match(/<button[^>]*>/g) ?? []) expect(button).toContain("min-h-11");
}

describe("MfaChallengeForm", () => {
  const html = renderToStaticMarkup(React.createElement(MfaChallengeForm, { next: "/dashboard/riwayat" }));

  it("uses the shared one-time-code field", () => {
    expect(html.match(/<input/g)).toHaveLength(1);
    expect(html).toMatch(/autocomplete="one-time-code"/i);
    expect(html).toMatch(/inputmode="numeric"/i);
    expect(html).not.toMatch(/maxlength=/i);
    expect(html).toMatch(/<label[^>]*for="mfa-code"/);
  });

  it("shows when the app's code changes, without a time that would differ between server and browser", () => {
    expect(html).toContain("Kode di aplikasi berganti setiap 30 detik");
    expect(html).not.toMatch(/berganti dalam \d/);
  });

  it("links to email recovery, keeping next", () => {
    expect(html).toContain('href="/login/otp/pemulihan?next=%2Fdashboard%2Friwayat"');
    expect(html).toContain("Tidak punya kode cadangan? Pulihkan lewat email");
    expect(html).toContain("Pakai kode cadangan");
  });

  it("names its actions and keeps them tappable", () => {
    expect(html).toContain("Verifikasi dan Masuk");
    expect(html).toContain("Keluar");
    allButtonsAreTall(html);
    expect(html).not.toContain("—");
  });
});

describe("MfaEnrollForm", () => {
  const html = renderToStaticMarkup(React.createElement(MfaEnrollForm, { next: "/dashboard" }));

  it("starts in a loading state that reserves the QR's space", () => {
    expect(html).toContain('role="status"');
    expect(html).toContain("Menyiapkan kode QR");
    expect(html).toMatch(/h-48 w-48/);
  });

  it("shows the steps beside the loading QR, in two columns from tablet width up", () => {
    expect(html).toContain("Buka aplikasi authenticator");
    expect(html).toMatch(/md:grid-cols-2/);
  });

  it("offers a way out while loading, and uses no em dash", () => {
    expect(html).toContain("Keluar");
    allButtonsAreTall(html);
    expect(html).not.toContain("—");
  });
});

describe("MfaRecoveryForm", () => {
  const html = renderToStaticMarkup(React.createElement(MfaRecoveryForm, { next: "/dashboard", maskedEmail: "s***@instansi.go.id" }));

  it("explains the consequence before sending anything", () => {
    expect(html).toContain("s***@instansi.go.id");
    expect(html).toContain("authenticator lama");
    expect(html).toContain("Kirim Kode ke Email");
    expect(html).not.toMatch(/<input/);
  });

  it("sets the consequence apart as a warning", () => {
    expect(html).toMatch(/status-warn-bg[^"]*"[^>]*>[\s\S]*authenticator lama dihapus/);
  });

  it("offers a way back to the code screen", () => {
    expect(html).toContain('href="/login/otp?next=%2Fdashboard"');
    allButtonsAreTall(html);
    expect(html).not.toContain("—");
  });
});
