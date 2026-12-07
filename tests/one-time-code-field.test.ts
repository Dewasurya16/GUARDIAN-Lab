import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OneTimeCodeField } from "@/app/login/one-time-code-field";
import { totpSecondsLeft } from "@/app/login/otp/totp-clock";

const render = (value: string, invalid = false) =>
  renderToStaticMarkup(React.createElement(OneTimeCodeField, { id: "c", label: "Kode", value, onChange: () => {}, invalid }));

describe("OneTimeCodeField slots", () => {
  it("draws six digit boxes as decoration over a single real input", () => {
    const html = render("123");
    expect(html.match(/<input/g)).toHaveLength(1);
    expect(html.match(/data-slot=/g)).toHaveLength(6);
    expect(html).toMatch(/<div[^>]*aria-hidden="true"[^>]*>.*data-slot/);
    expect(html).toMatch(/data-slot="0"[^>]*>1</);
    expect(html).toMatch(/data-slot="2"[^>]*>3</);
  });

  it("keeps the input's own text at 16px or more so phones do not zoom in on focus", () => {
    expect(render("")).toMatch(/<input[^>]*class="[^"]*text-base/);
  });

  it("marks every box as wrong when the code was rejected", () => {
    const html = render("12", true);
    expect(html.match(/data-slot="\d"[^>]*data-invalid="true"/g)).toHaveLength(6);
  });
});

describe("totpSecondsLeft", () => {
  it("counts down the 30-second window authenticator apps share", () => {
    expect(totpSecondsLeft(0)).toBe(30);
    expect(totpSecondsLeft(1_000)).toBe(29);
    expect(totpSecondsLeft(29_999)).toBe(1);
    expect(totpSecondsLeft(30_000)).toBe(30);
    expect(totpSecondsLeft(1_765_000_012_345)).toBe(8);
  });
});
