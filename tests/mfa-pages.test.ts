import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }) }));

import { mfaPageRedirect } from "@/features/auth-mfa/mfa-state";
import { MfaChallengeForm } from "@/app/login/otp/mfa-challenge-form";
import { MfaEnrollForm } from "@/app/login/otp/daftar/mfa-enroll-form";
import { MfaRecoveryForm } from "@/app/login/otp/pemulihan/mfa-recovery-form";
import { CancelRecoveryForm, readTokenFromHash } from "@/app/login/otp/batal-pemulihan/cancel-recovery-form";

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
  const render = (initialView: React.ComponentProps<typeof MfaRecoveryForm>["initialView"]) =>
    renderToStaticMarkup(React.createElement(MfaRecoveryForm, { next: "/dashboard", maskedEmail: "s***@instansi.go.id", initialView }));
  const html = render({ state: "none" });

  it("explains the consequence before sending anything", () => {
    expect(html).toContain("s***@instansi.go.id");
    expect(html).toContain("Authenticator lama baru dihapus 24 jam kemudian");
    expect(html).toContain("Kirim Kode ke Email");
    expect(html).not.toMatch(/<input/);
  });

  it("sets the consequence apart as a warning", () => {
    expect(html).toMatch(/status-warn-bg[^"]*"[^>]*>[\s\S]*baru dihapus 24 jam kemudian/);
  });

  it("offers a way back to the code screen", () => {
    expect(html).toContain('href="/login/otp?next=%2Fdashboard"');
    allButtonsAreTall(html);
    expect(html).not.toContain("—");
  });

  it("offers the backup code first, since it needs no waiting", () => {
    expect(html.indexOf("Pakai Kode Cadangan")).toBeGreaterThan(-1);
    expect(html.indexOf("Pakai Kode Cadangan")).toBeLessThan(html.indexOf("Kirim Kode ke Email"));
  });

  it("shows when a scheduled recovery can be finished, with check-again and cancel, but no finish button yet", () => {
    const pending = render({ state: "pending", executeAfter: "2026-12-09T03:00:00Z", ready: false });
    expect(pending).toContain("10.00 WIB");
    expect(pending).toContain("Periksa Lagi");
    expect(pending).toContain("Batalkan Pemulihan");
    expect(pending).not.toContain("Selesaikan Pemulihan");
    allButtonsAreTall(pending);
  });

  it("offers to finish once the wait is over", () => {
    const ready = render({ state: "pending", executeAfter: "2026-12-09T03:00:00Z", ready: true });
    expect(ready).toContain("Selesaikan Pemulihan");
    expect(ready).toContain("Batalkan Pemulihan");
  });

  it("tells an admin to use a backup code or another admin, and sends no email", () => {
    const admin = render({ state: "admin_blocked" });
    expect(admin).toContain("akun admin tidak bisa dipulihkan lewat email");
    expect(admin).toContain("Pakai Kode Cadangan");
    expect(admin).not.toContain("Kirim Kode ke Email");
  });

  it("offers a retry and the backup code when the status could not be read", () => {
    const failed = render({ state: "unavailable" });
    expect(failed).toContain('role="alert"');
    expect(failed).toContain("Pakai Kode Cadangan");
  });
});

describe("CancelRecoveryForm", () => {
  it("reads only a well-formed token from the fragment", () => {
    const token = "a".repeat(43);
    expect(readTokenFromHash(`#token=${token}`)).toBe(token);
    expect(readTokenFromHash("#token=short")).toBeNull();
    expect(readTokenFromHash("")).toBeNull();
  });

  it("starts in a reading state with a status role, before the fragment is read", () => {
    const html = renderToStaticMarkup(React.createElement(CancelRecoveryForm));
    expect(html).toContain('role="status"');
    expect(html).toContain("Membaca tautan");
  });
});
