import { describe, expect, it, vi } from "vitest";
import {
  BACKUP_CODE_COUNT,
  generateBackupCodes,
  hashBackupCode,
  issueBackupCodes,
  normalizeBackupCode,
  type BackupCodeStore,
} from "@/features/auth-mfa/backup-codes";

const PEPPER = "p".repeat(32);
const USER = "11111111-1111-4111-8111-111111111111";

describe("generateBackupCodes", () => {
  it("makes ten distinct XXXXX-XXXXX codes from the Crockford alphabet", () => {
    const codes = generateBackupCodes();
    expect(codes).toHaveLength(BACKUP_CODE_COUNT);
    expect(new Set(codes).size).toBe(BACKUP_CODE_COUNT);
    for (const code of codes) expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
  });

  it("draws again when a code repeats, so the set never shrinks", () => {
    const zeros = Buffer.alloc(10, 0);
    const ones = Buffer.alloc(10, 1);
    const draws = [zeros, zeros, ...Array.from({ length: 20 }, (_, i) => Buffer.alloc(10, i + 1))];
    const codes = generateBackupCodes(() => draws.shift() ?? ones);
    expect(new Set(codes).size).toBe(BACKUP_CODE_COUNT);
    expect(codes[0]).toBe("00000-00000");
  });
});

describe("normalizeBackupCode", () => {
  it("accepts what people type: lower case, spaces, dashes, and the look-alike letters", () => {
    expect(normalizeBackupCode("abcde fghjk")).toBe("ABCDEFGHJK");
    expect(normalizeBackupCode("ABCDE-FGHJK")).toBe("ABCDEFGHJK");
    expect(normalizeBackupCode("O0OIL-1il10")).toBe("0001111110");
  });

  it("refuses the wrong length and letters outside the alphabet", () => {
    expect(normalizeBackupCode("ABCDE-FGHJ")).toBeNull();
    expect(normalizeBackupCode("ABCDE-FGHJKX")).toBeNull();
    expect(normalizeBackupCode("ABCDE-FGHJU")).toBeNull();
    expect(normalizeBackupCode("123456")).toBeNull();
  });
});

describe("hashBackupCode", () => {
  it("is bound to the user, so a stolen hash or code says nothing about another account", () => {
    const a = hashBackupCode(USER, "ABCDEFGHJK", PEPPER);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(hashBackupCode("22222222-2222-4222-8222-222222222222", "ABCDEFGHJK", PEPPER)).not.toBe(a);
    expect(hashBackupCode(USER, "ABCDEFGHJK", "q".repeat(32))).not.toBe(a);
  });
});

describe("issueBackupCodes", () => {
  it("stores only hashes, one per code, and hands the plain codes back once", async () => {
    const store: BackupCodeStore = { replaceAll: vi.fn(async () => {}), redeem: vi.fn(), remaining: vi.fn() };
    const codes = await issueBackupCodes({ store, pepper: PEPPER }, USER);

    expect(codes).toHaveLength(BACKUP_CODE_COUNT);
    const [userId, hashes] = vi.mocked(store.replaceAll).mock.calls[0]!;
    expect(userId).toBe(USER);
    expect(hashes).toHaveLength(BACKUP_CODE_COUNT);
    expect(hashes[0]).toBe(hashBackupCode(USER, normalizeBackupCode(codes[0]!)!, PEPPER));
    expect(JSON.stringify(vi.mocked(store.replaceAll).mock.calls)).not.toContain(codes[0]!);
  });
});
