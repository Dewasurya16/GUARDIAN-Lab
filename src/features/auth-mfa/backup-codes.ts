import { createHmac, randomBytes } from "node:crypto";

export const BACKUP_CODE_COUNT = 10;

// Crockford Base32: no I, L, O or U, so a code read aloud or copied by hand survives.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH = 10;
const CODE_PATTERN = new RegExp(`^[${ALPHABET}]{${CODE_LENGTH}}$`);

/**
 * 10 symbols × 5 bits = 50 bits per code. 32 divides 256, so masking each byte to 5 bits is unbiased.
 * Shown as XXXXX-XXXXX.
 */
export function generateBackupCodes(draw: (bytes: number) => Buffer = randomBytes): string[] {
  const codes = new Set<string>();
  while (codes.size < BACKUP_CODE_COUNT) {
    const bytes = draw(CODE_LENGTH);
    const symbols = Array.from(bytes.subarray(0, CODE_LENGTH), (byte) => ALPHABET[byte & 31]).join("");
    codes.add(`${symbols.slice(0, 5)}-${symbols.slice(5)}`);
  }
  return [...codes];
}

/** Upper case, separators dropped, and O, I, L read as the digits they look like. */
export function normalizeBackupCode(raw: string): string | null {
  const compact = raw
    .replace(/[\s-]/g, "")
    .toUpperCase()
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  return CODE_PATTERN.test(compact) ? compact : null;
}

/** Same keyed-hash reasoning as the email codes (otp-code.ts), with its own prefix so the two never collide. */
export function hashBackupCode(userId: string, normalizedCode: string, pepper: string): string {
  return createHmac("sha256", pepper).update(`backup:${userId}:${normalizedCode}`).digest("hex");
}

export interface BackupCodeStore {
  /** Replaces the user's whole set in one transaction (migration 0010). */
  replaceAll(userId: string, hashes: string[]): Promise<void>;
  /** Marks one unused code as used; false when it does not exist or was already used. */
  redeem(userId: string, hash: string): Promise<boolean>;
  remaining(userId: string): Promise<number>;
}

export interface BackupCodeDeps {
  store: BackupCodeStore;
  pepper: string;
}

/** The plain codes leave the server only in this return value; the caller shows them once. */
export async function issueBackupCodes(deps: BackupCodeDeps, userId: string): Promise<string[]> {
  const codes = generateBackupCodes();
  const hashes = codes.map((code) => hashBackupCode(userId, normalizeBackupCode(code)!, deps.pepper));
  await deps.store.replaceAll(userId, hashes);
  return codes;
}
