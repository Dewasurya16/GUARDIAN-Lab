/**
 * Rules for a new password, at registration and when resetting it from the recovery link (review finding T4).
 * Login does not re-check the length, so passwords set under the old 8-character rule keep working.
 * Edge-safe and client-safe: used by the registration schema and by both forms.
 */
export const PASSWORD_MIN_LENGTH = 12;
/** Supabase Auth hashes passwords with bcrypt, which reads at most 72 bytes. */
export const PASSWORD_MAX_LENGTH = 72;

export const PASSWORD_LENGTH_HINT = `${PASSWORD_MIN_LENGTH} sampai ${PASSWORD_MAX_LENGTH} karakter`;
export const PASSWORD_LENGTH_MESSAGE = `Kata sandi harus terdiri dari ${PASSWORD_LENGTH_HINT}.`;

export function passwordLengthOk(password: string): boolean {
  return password.length >= PASSWORD_MIN_LENGTH && password.length <= PASSWORD_MAX_LENGTH;
}

/** The checklist under the registration password field. */
export function registrationPasswordRules(password: string, confirm: string) {
  return [
    { id: "length", label: PASSWORD_LENGTH_HINT, ok: passwordLengthOk(password) },
    { id: "letter", label: "Memuat huruf", ok: /[A-Za-z]/.test(password) },
    { id: "digit", label: "Memuat angka", ok: /\d/.test(password) },
    { id: "match", label: "Konfirmasi sama", ok: confirm.length > 0 && password === confirm },
  ];
}

/** The first problem with a password typed into the reset form, or null when it can be sent. */
export function resetPasswordProblem(password: string, confirm: string): string | null {
  if (!passwordLengthOk(password)) return PASSWORD_LENGTH_MESSAGE;
  if (password !== confirm) return "Konfirmasi kata sandi belum sama.";
  return null;
}
