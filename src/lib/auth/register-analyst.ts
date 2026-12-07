export interface RegisterAnalystInput {
  fullName: string;
  department: string;
  email: string;
  password: string;
  ipAddress: string | null;
  /** "required": the account stays unconfirmed until the emailed code is entered (spec 2026-12-07). */
  verification: "required" | "skipped_dev";
}

export type CreateAuthUserResult =
  | { ok: true; userId: string }
  | { ok: false; kind: "duplicate_email" | "provider_error"; reason?: string };

export type InsertProfileResult =
  | { ok: true }
  | { ok: false; kind: "duplicate_email" | "db_error"; reason?: string };

export interface RegisterAnalystPorts {
  createAuthUser(input: {
    email: string;
    password: string;
    fullName: string;
    department: string;
    emailConfirmed: boolean;
  }): Promise<CreateAuthUserResult>;
  deleteAuthUser(userId: string): Promise<void>;
  insertUserProfile(input: {
    id: string;
    email: string;
    fullName: string;
    department: string;
    role: "soc_analyst";
    isActive: true;
  }): Promise<InsertProfileResult>;
  appendAuditLog(input: {
    actorId: string;
    email: string;
    department: string;
    ipAddress: string | null;
  }): Promise<void>;
  signInWithPassword(input: {
    email: string;
    password: string;
  }): Promise<{ ok: boolean; reason?: string }>;
  sendVerificationCode(input: { userId: string; email: string; fullName: string; department: string }): Promise<"sent" | "cooldown" | "send_failed">;
}

export type RegisterAnalystResult =
  | {
      ok: true;
      status: 201;
      signedIn: boolean;
      nextStep: "verify_email" | "dashboard" | "login";
      /** Only meaningful when nextStep is "verify_email". */
      codeSent: boolean;
      role: "soc_analyst";
      user: {
        id: string;
        email: string;
        fullName: string;
        department: string;
      };
      message?: string;
    }
  | {
      ok: false;
      status: 409 | 500;
      code:
        | "EMAIL_ALREADY_REGISTERED"
        | "AUTH_PROVISION_FAILED"
        | "PROFILE_CREATION_FAILED";
      message: string;
    };

export function isDuplicateAuthError(error: {
  code?: string | null;
  status?: number;
  message?: string | null;
}): boolean {
  if (
    error.code === "email_exists" ||
    error.code === "user_already_exists" ||
    error.code === "23505"
  ) {
    return true;
  }

  const msg = error.message ?? "";
  return (
    error.status === 422 &&
    /already\s+(been\s+)?registered|already\s+exists|duplicate/i.test(msg)
  );
}

/**
 * Provisions an analyst account and its active `user_profiles` record atomically. With verification
 * required the auth user stays unconfirmed, so Supabase refuses to sign it in until the code is entered.
 * Role is locked to `soc_analyst` on the server; profile failures trigger auth user rollback.
 */
export async function registerAnalystAccount(
  input: RegisterAnalystInput,
  ports: RegisterAnalystPorts,
): Promise<RegisterAnalystResult> {
  const created = await ports.createAuthUser({
    email: input.email,
    password: input.password,
    fullName: input.fullName,
    department: input.department,
    emailConfirmed: input.verification === "skipped_dev",
  });

  if (!created.ok) {
    if (created.kind === "duplicate_email") {
      return {
        ok: false,
        status: 409,
        code: "EMAIL_ALREADY_REGISTERED",
        message:
          "Email ini sudah terdaftar. Silakan masuk menggunakan akun yang ada.",
      };
    }

    return {
      ok: false,
      status: 500,
      code: "AUTH_PROVISION_FAILED",
      message:
        "Gagal membuat akun pada layanan autentikasi Supabase. Coba ulangi beberapa saat lagi.",
    };
  }

  const profileInsert = await ports.insertUserProfile({
    id: created.userId,
    email: input.email,
    fullName: input.fullName,
    department: input.department,
    role: "soc_analyst",
    isActive: true,
  });

  if (!profileInsert.ok) {
    try {
      await ports.deleteAuthUser(created.userId);
    } catch {
      // Rollback error is logged inside the adapter port.
    }

    if (profileInsert.kind === "duplicate_email") {
      return {
        ok: false,
        status: 409,
        code: "EMAIL_ALREADY_REGISTERED",
        message:
          "Email ini sudah terdaftar. Silakan masuk menggunakan akun yang ada.",
      };
    }

    return {
      ok: false,
      status: 500,
      code: "PROFILE_CREATION_FAILED",
      message:
        "Gagal menyimpan profil analis ke basis data. Pembuatan akun dibatalkan otomatis, silakan coba lagi.",
    };
  }

  try {
    await ports.appendAuditLog({
      actorId: created.userId,
      email: input.email,
      department: input.department,
      ipAddress: input.ipAddress,
    });
  } catch {
    // Audit logging failure should not block a completed registration.
  }

  const user = {
    id: created.userId,
    email: input.email,
    fullName: input.fullName,
    department: input.department,
  };

  if (input.verification === "required") {
    let codeSent = false;
    try {
      codeSent =
        (await ports.sendVerificationCode({
          userId: created.userId,
          email: input.email,
          fullName: input.fullName,
          department: input.department,
        })) === "sent";
    } catch {
      codeSent = false;
    }
    // The account is kept either way: the form can ask for the code again.
    return { ok: true, status: 201, signedIn: false, nextStep: "verify_email", codeSent, role: "soc_analyst", user };
  }

  let signedIn = false;
  try {
    const signInResult = await ports.signInWithPassword({
      email: input.email,
      password: input.password,
    });
    signedIn = signInResult.ok;
  } catch {
    signedIn = false;
  }

  return {
    ok: true,
    status: 201,
    signedIn,
    nextStep: signedIn ? "dashboard" : "login",
    codeSent: false,
    role: "soc_analyst",
    user,
    ...(signedIn
      ? {}
      : {
          message:
            "Akun berhasil dibuat. Silakan masuk menggunakan email dan kata sandi yang baru didaftarkan.",
        }),
  };
}
