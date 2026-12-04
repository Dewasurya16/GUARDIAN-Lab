import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ create: vi.fn(), warn: vi.fn(), set: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient: mocks.create }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: mocks.set }) }));
vi.mock("@/lib/env", () => ({ getPublicEnv: () => ({ NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon" }) }));
vi.mock("@/lib/logger", () => ({ createChildLogger: () => ({ warn: mocks.warn }) }));
import { createSupabaseServerClient } from "@/lib/db/supabase-server";

async function transport() {
  await createSupabaseServerClient();
  return mocks.create.mock.calls[0]![2].global.fetch as typeof fetch;
}

beforeEach(() => { vi.unstubAllGlobals(); mocks.create.mockReturnValue({}); });
afterEach(() => vi.unstubAllGlobals());

describe("Supabase server transport", () => {
  it("uses the active runtime fetch and preserves request and response", async () => {
    const wrapped = await transport();
    const response = new Response("{}", { status: 200 });
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetchImpl);
    const options = { method: "POST", headers: { apikey: "private-test-key" }, body: "private-test-body" };
    expect(await wrapped("https://example.supabase.co/auth/v1/token", options)).toBe(response);
    expect(fetchImpl).toHaveBeenCalledWith("https://example.supabase.co/auth/v1/token", options);
    expect(mocks.warn).not.toHaveBeenCalled();
  });
  it("logs only network codes and rethrows the original failure without retrying sign-in", async () => {
    const wrapped = await transport();
    const cause = { code: "EACCES", errors: [{ code: "EACCES" }, { code: "private-token-value" }] };
    const error = new TypeError("private-password-value", { cause });
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(error);
    vi.stubGlobal("fetch", fetchImpl);
    await expect(wrapped("https://example.supabase.co/auth/v1/token", { body: "private-email-value" })).rejects.toBe(error);
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(mocks.warn).toHaveBeenCalledWith({ networkCode: "EACCES", connectionCodes: ["EACCES"] }, "Supabase network request failed");
    expect(JSON.stringify(mocks.warn.mock.calls)).not.toContain("private-");
  });
  it("handles failures without structured network causes", async () => {
    const wrapped = await transport();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("private failure")));
    await expect(wrapped("https://example.supabase.co")).rejects.toThrow("private failure");
    expect(mocks.warn.mock.calls[0]?.[0]).toEqual({ networkCode: undefined, connectionCodes: undefined });
  });
});
