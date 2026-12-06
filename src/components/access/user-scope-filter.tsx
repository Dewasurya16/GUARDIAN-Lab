"use client";

import { useEffect, useId, useState } from "react";

interface UserOption {
  id: string;
  fullName: string;
  email: string;
}

/**
 * Says whose rows the page shows. Analysts see a fixed note (the server pins them to themselves
 * anyway); admins get a picker to view everyone or one user.
 */
export function UserScopeFilter({
  isAdmin,
  value,
  onChange,
  subject,
}: {
  isAdmin: boolean;
  value: string;
  onChange: (userId: string) => void;
  /** What the rows are, for the analyst note, e.g. "riwayat scan". */
  subject: string;
}) {
  const id = useId();
  const [options, setOptions] = useState<UserOption[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    fetch("/api/admin/users", { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as { data?: { users?: UserOption[] } };
        if (!response.ok) throw new Error("load failed");
        if (!cancelled) setOptions(body.data?.users ?? []);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <p className="rounded-md border border-hairline bg-tag px-3 py-2 text-xs text-ink">
        Menampilkan {subject} milik Anda saja. Admin SOC dapat melihat {subject} seluruh user.
      </p>
    );
  }

  return (
    <div>
      <label htmlFor={id} className="block text-xs font-semibold text-stone">User</label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={!options && !failed}
        className="mt-1 block min-h-11 w-full rounded-md border border-hairline bg-surface px-3 py-2 text-sm text-ink"
      >
        <option value="">{options || failed ? "Semua user" : "Memuat daftar user..."}</option>
        {(options ?? []).map((user) => (
          <option key={user.id} value={user.id}>
            {user.fullName || user.email} ({user.email})
          </option>
        ))}
        {value && options && !options.some((user) => user.id === value) ? <option value={value}>User terpilih</option> : null}
      </select>
      {failed ? <p className="mt-1 text-xs text-rose-300">Daftar user gagal dimuat; filter per user tidak tersedia.</p> : null}
    </div>
  );
}
