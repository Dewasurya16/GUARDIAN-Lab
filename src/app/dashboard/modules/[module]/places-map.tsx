"use client";

import "leaflet/dist/leaflet.css";
import React, { useEffect, useRef, useState } from "react";
import type { IdentityNode, IdentityReport } from "@/features/identity-osint/types";

/** Leaflet map of matched Google Maps business listings (OpenStreetMap tiles). Scraped text is rendered as text, never HTML. */
function PlacesMap({ places, selected, onSelect }: { places: IdentityNode[]; selected: string | null; onSelect: (id: string) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const markers = useRef(new Map<string, import("leaflet").CircleMarker>());
  const select = useRef(onSelect);
  useEffect(() => { select.current = onSelect; }, [onSelect]);

  useEffect(() => {
    let map: import("leaflet").Map | null = null;
    let cancelled = false;
    void import("leaflet").then(L => {
      if (cancelled || !container.current) return;
      map = L.map(container.current, { scrollWheelZoom: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>' }).addTo(map);
      const points: [number, number][] = [];
      for (const node of places) {
        const p = node.place!;
        const marker = L.circleMarker([p.lat, p.lng], { radius: 9, weight: 2, color: p.unclaimed ? "#fbbf24" : "#4ade80", fillColor: p.unclaimed ? "#fbbf24" : "#4ade80", fillOpacity: 0.55 }).addTo(map);
        const label = document.createElement("span");
        label.textContent = p.name;
        marker.bindTooltip(label);
        marker.on("click", () => select.current(node.id));
        markers.current.set(node.id, marker);
        points.push([p.lat, p.lng]);
      }
      if (points.length === 1) map.setView(points[0]!, 15);
      else if (points.length) map.fitBounds(points, { padding: [30, 30], maxZoom: 15 });
    });
    const current = markers.current;
    return () => { cancelled = true; current.clear(); map?.remove(); };
  }, [places]);

  useEffect(() => {
    for (const [id, marker] of markers.current) marker.setStyle({ radius: id === selected ? 13 : 9, weight: id === selected ? 4 : 2 });
    if (selected) markers.current.get(selected)?.openTooltip();
  }, [selected]);

  return <div ref={container} role="img" aria-label={`Peta ${places.length} lokasi bisnis`} className="h-72 w-full overflow-hidden rounded-xl border border-slate-700 sm:h-96" />;
}

/** Panel: business listings on Google Maps that publish the graph's phone numbers or email domains. */
export function MapsPanel({ report }: { report: IdentityReport }) {
  const places = report.nodes.filter(n => n.kind === "place" && n.place);
  const [selected, setSelected] = useState<string | null>(null);
  if (!report.maps && !places.length) return null;
  return <section className="space-y-3 rounded-2xl border border-emerald-400/30 bg-emerald-400/5 p-4 sm:p-5" aria-label="Lokasi bisnis Google Maps">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="font-semibold text-white">Lokasi bisnis · Google Maps</h3>
      <p className="text-xs text-slate-400">{report.maps?.searches.map(s => `${s.kind === "phone" ? "☎" : "◇"} ${s.query}: ${s.matched}`).join(" · ")}</p>
    </div>
    {places.length ? <>
      <PlacesMap places={places} selected={selected} onSelect={setSelected} />
      <ul className="grid gap-2 sm:grid-cols-2">{places.map(node => {
        const p = node.place!;
        return <li key={node.id}>
          <button type="button" onClick={() => setSelected(node.id)} aria-pressed={selected === node.id} className={`w-full rounded-xl border p-3 text-left text-xs transition ${selected === node.id ? "border-emerald-300 bg-emerald-400/10" : "border-slate-800 bg-[#0b1220] hover:border-slate-500"}`}>
            <span className="block text-sm font-semibold text-white">{p.name}</span>
            <span className="block text-slate-400">{p.category ?? "Tempat"}{p.rating !== null ? ` · ★ ${p.rating} (${p.reviewsCount ?? 0} ulasan)` : ""}</span>
            <span className="mt-1 block text-slate-300">{p.address ?? "Alamat tidak tersedia"}</span>
            <span className="mt-1 block text-emerald-200">Cocok: {p.matchedBy === "phone" ? `nomor ${p.matchedValue}` : `domain ${p.matchedValue}`}</span>
            {p.unclaimed ? <span className="mt-1 block text-amber-200">Listing belum diklaim pemilik — identitas bisnis tidak terverifikasi Google.</span> : null}
            {p.closed ? <span className="mt-1 block text-rose-200">{p.closed === "permanent" ? "Tutup permanen" : "Tutup sementara"}</span> : null}
          </button>
          <a href={p.mapsUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-9 items-center text-xs text-sky-300 underline">Buka di Google Maps ↗</a>
        </li>;
      })}</ul>
    </> : <p className="text-sm text-slate-400">Tidak ada listing bisnis Google Maps yang mencantumkan nomor atau domain email ini.</p>}
    <p className="text-xs leading-relaxed text-slate-500">Hanya listing bisnis publik yang mencantumkan nomor yang sama persis atau website di domain email yang sama{report.maps?.discarded ? ` (${report.maps.discarded} hasil lain dibuang karena tidak cocok)` : ""}. Lokasi adalah alamat yang diiklankan bisnis, bukan posisi seseorang. Webmail (gmail, yahoo, dll.) tidak dicari. Peta © OpenStreetMap.</p>
  </section>;
}
