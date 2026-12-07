import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({ createChildLogger: () => ({ warn: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

import { notifySecurityChannel } from "@/lib/telegram/security-notify";

const NOTICE = {
  title: "Kode authenticator salah berulang",
  fullName: "Sari Wulandari",
  email: "sari.wulandari@instansi.go.id",
  detail: "5 kode salah dalam 1 jam.",
};

describe("notifySecurityChannel", () => {
  it("does nothing when no chat is configured", async () => {
    const send = vi.fn();
    await notifySecurityChannel(NOTICE, send, undefined);
    await notifySecurityChannel(NOTICE, send, "  ");
    expect(send).not.toHaveBeenCalled();
  });

  it("skips a chat id that is not a number", async () => {
    const send = vi.fn();
    await notifySecurityChannel(NOTICE, send, "@soc_channel");
    expect(send).not.toHaveBeenCalled();
  });

  it("sends to a group id with the address masked", async () => {
    const send = vi.fn<(body: { chat_id: string; text: string }) => Promise<void>>(async () => undefined);
    await notifySecurityChannel(NOTICE, send, "-1001234567890");
    expect(send).toHaveBeenCalledTimes(1);
    const body = send.mock.calls[0]![0];
    expect(body.chat_id).toBe("-1001234567890");
    expect(body.text).toContain("Sari Wulandari (s***@instansi.go.id)");
    expect(body.text).toContain("5 kode salah dalam 1 jam.");
    expect(body.text).not.toContain("sari.wulandari@");
  });

  it("never throws when Telegram fails", async () => {
    const send = vi.fn(async () => {
      throw new Error("Telegram delivery failed");
    });
    await expect(notifySecurityChannel(NOTICE, send, "12345")).resolves.toBeUndefined();
  });
});
