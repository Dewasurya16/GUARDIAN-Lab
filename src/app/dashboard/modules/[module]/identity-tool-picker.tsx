"use client";

import React, { useState } from "react";
import {
  ALWAYS_ON_TOOLS, IDENTITY_TOOL_IDS, IDENTITY_TOOLS, TOOL_PRESETS, USERNAME_SEARCH_TOOLS,
  estimateSeconds, formatEstimate, presetOf, type IdentityToolId, type IdentityToolInfo,
} from "@/features/identity-osint/tools";

export const TOOL_STORAGE_KEY = "guardian.identity.tools.v1";
export const USERNAME_TOOL_REQUIRED = "Pilih minimal satu tool pencarian username: Maigret, Sherlock, atau user-scanner.";

/** The analyst's last selection from localStorage; unknown IDs are dropped, anything unreadable means Standar. */
export function loadToolSelection(raw: string | null): IdentityToolId[] {
  try {
    const value: unknown = raw === null ? null : JSON.parse(raw);
    if (!Array.isArray(value)) return [...TOOL_PRESETS.standard];
    const known = new Set<string>(IDENTITY_TOOL_IDS);
    return [...new Set(value.filter((id): id is IdentityToolId => typeof id === "string" && known.has(id)))];
  } catch {
    return [...TOOL_PRESETS.standard];
  }
}

export function missingUsernameTool(selected: readonly IdentityToolId[], inputs: { username: boolean }): boolean {
  return inputs.username && !selected.some(id => USERNAME_SEARCH_TOOLS.includes(id));
}

const PRESETS = [
  { key: "fast", label: "Cepat" },
  { key: "standard", label: "Standar" },
  { key: "full", label: "Lengkap" },
] as const;
const GROUPS: { key: IdentityToolInfo["group"]; title: string }[] = [
  { key: "username", title: "Pencarian username" },
  { key: "contact", title: "Email & nomor" },
  { key: "profile", title: "Profil & perluasan" },
  { key: "paid", title: "Berbayar (Apify / TwitterAPI)" },
  { key: "ai", title: "AI" },
];

export function IdentityToolPicker({ selected, onChange, inputs, disabled }: {
  selected: readonly IdentityToolId[];
  onChange: (next: IdentityToolId[]) => void;
  inputs: { username: boolean; email: boolean; phone: boolean };
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const preset = presetOf(selected);
  const chosen = new Set(selected);
  const toggle = (id: IdentityToolId) =>
    onChange(IDENTITY_TOOL_IDS.filter(t => (t === id ? !chosen.has(t) : chosen.has(t))));
  const paid = IDENTITY_TOOLS.some(tool => tool.paid && chosen.has(tool.id));
  const button = (active: boolean) =>
    `inline-flex min-h-11 items-center rounded-md border px-4 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${active ? "btn-editorial-primary" : "btn-editorial-secondary"}`;

  return (
    <div className="space-y-3 rounded-md border border-hairline bg-canvas p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Preset tool pencarian" className="flex flex-wrap gap-2">
          {PRESETS.map(p => (
            <button key={p.key} type="button" aria-pressed={preset === p.key} disabled={disabled}
              onClick={() => onChange([...TOOL_PRESETS[p.key]])} className={button(preset === p.key)}>{p.label}</button>
          ))}
          <button type="button" aria-pressed={preset === "custom"} disabled={disabled}
            onClick={() => setOpen(true)} className={button(preset === "custom")}>Kustom</button>
        </div>
        <span className="font-mono-data text-xs font-semibold text-ink">
          Perkiraan {formatEstimate(estimateSeconds(selected, inputs))}
        </span>
      </div>

      {paid ? <p className="text-xs text-[var(--status-warn-text)]">Memakai kredit Apify/TwitterAPI.</p> : null}
      {missingUsernameTool(selected, inputs) ? <p role="alert" className="text-xs text-[var(--status-warn-text)]">{USERNAME_TOOL_REQUIRED}</p> : null}
      {inputs.phone && !chosen.has("ignorant") ? (
        <p className="text-xs text-stone">
          Registrasi nomor (ignorant) tidak dipilih; untuk nomor, hanya metadata offline yang berjalan kecuali tool Apify nomor dipilih.
        </p>
      ) : null}

      <details open={open} onToggle={e => setOpen(e.currentTarget.open)} className="border-t border-hairline pt-2">
        <summary className="cursor-pointer text-xs font-semibold text-ink">Pilih tool (Kustom)</summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {GROUPS.map(group => (
            <fieldset key={group.key} className="space-y-1.5" disabled={disabled}>
              <legend className="text-[11px] font-bold tracking-[0.12em] text-stone uppercase">{group.title}</legend>
              {IDENTITY_TOOLS.filter(tool => tool.group === group.key).map(tool => (
                <label key={tool.id} className="flex cursor-pointer items-start gap-2.5 text-sm text-ink">
                  <input type="checkbox" checked={chosen.has(tool.id)} onChange={() => toggle(tool.id)}
                    className="mt-1 h-4 w-4 accent-[var(--accent-primary)]" />
                  <span>
                    <span className="font-medium">{tool.label}</span>{" "}
                    <span className="font-mono-data text-[11px] text-stone">±{tool.secondsByInput ? Math.max(...Object.values(tool.secondsByInput)) : tool.seconds} dtk</span>
                    {tool.paid ? <span className="ml-1.5 rounded border border-hairline px-1 text-[10px] font-semibold text-[var(--status-warn-text)]">berbayar</span> : null}
                    <span className="block text-xs text-stone">{tool.note}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          ))}
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold tracking-[0.12em] text-stone uppercase">Selalu aktif</p>
            {ALWAYS_ON_TOOLS.map(tool => (
              <p key={tool.label} className="text-sm text-ink">
                <span className="font-medium">{tool.label}</span>
                <span className="block text-xs text-stone">{tool.note}</span>
              </p>
            ))}
          </div>
        </div>
      </details>
    </div>
  );
}
