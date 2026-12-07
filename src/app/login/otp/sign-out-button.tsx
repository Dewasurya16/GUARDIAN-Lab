"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { InlineSpinner, SECONDARY_BUTTON } from "../auth-ui";

/** A way out of every code screen, for a shared computer or a phone left at home. */
export function SignOutButton({ disabled }: { disabled?: boolean }) {
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);

  async function signOut() {
    setLeaving(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  return (
    <button type="button" onClick={() => void signOut()} disabled={disabled || leaving} className={`${SECONDARY_BUTTON} w-full`}>
      {leaving ? (
        <>
          <InlineSpinner />
          Keluar...
        </>
      ) : (
        "Keluar"
      )}
    </button>
  );
}
