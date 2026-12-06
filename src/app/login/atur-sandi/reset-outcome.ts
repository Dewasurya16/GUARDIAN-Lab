export interface ResetFailure {
  message: string;
  /** The recovery session is still valid, so the user may go straight to the dashboard. */
  canContinue: boolean;
}

export function describeResetFailure(code: string | undefined): ResetFailure {
  if (code === "same_password") {
    // Usually means an earlier attempt already saved this password.
    return {
      message: "Kata sandi ini sudah menjadi kata sandi akun Anda, jadi tidak ada yang perlu diubah. Lanjutkan ke dashboard, atau isi kata sandi lain.",
      canContinue: true,
    };
  }
  if (code === "weak_password") {
    return {
      message: "Kata sandi terlalu lemah. Gabungkan huruf besar, huruf kecil, angka, dan simbol.",
      canContinue: false,
    };
  }
  return { message: "Kata sandi belum bisa disimpan. Minta tautan baru lalu coba lagi.", canContinue: false };
}
