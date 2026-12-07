interface AuthFailure { name?: string; code?: string; status?: number }

/** Map stable Auth codes; connection/configuration errors are never bad passwords. */
export function classifyLoginError(error: AuthFailure) {
  if (error.code === "invalid_credentials" || error.name === "AuthInvalidCredentialsError") {
    return { status:401, code:"INVALID_CREDENTIALS", message:"Email atau kata sandi tidak cocok. Periksa kembali kredensial Anda." };
  }
  if (error.code === "email_not_confirmed") {
    return { status:403, code:"EMAIL_NOT_CONFIRMED", message:"Email akun belum diverifikasi. Masukkan kode 6 digit yang dikirim ke email Anda untuk melanjutkan." };
  }
  if (error.status === 429 || error.code === "over_request_rate_limit") {
    return { status:429, code:"AUTH_RATE_LIMITED", message:"Terlalu banyak percobaan login. Tunggu beberapa saat lalu coba kembali." };
  }
  if (error.code === "user_banned") {
    return { status:403, code:"ACCOUNT_RESTRICTED", message:"Akun tidak dapat masuk. Hubungi Admin SOC untuk memeriksa status akun." };
  }
  return { status:503, code:"AUTH_SERVICE_UNAVAILABLE", message:"Layanan autentikasi Supabase belum dapat dihubungi atau mengalami gangguan. Coba lagi beberapa saat; ini bukan konfirmasi bahwa kata sandi salah." };
}
