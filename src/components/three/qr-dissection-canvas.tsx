"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { clampPointerParallax } from "@/components/three/scene-math";
import type { QrSourceResult } from "@/features/qr-phishing/types";
import { buildQrMatrix, isFinderCell, MATRIX_SIZE, type QrVisualState } from "@/features/qr-phishing/visual-state";

const PALETTE: Record<
  QrVisualState,
  { module: number; accent: number; ring: number; label: string; badge: string }
> = {
  idle: { module: 0x0e7490, accent: 0x2dd4bf, ring: 0x38bdf8, label: "MATRIKS SIAGA", badge: "border-sky-500/40 bg-sky-950/60 text-sky-300" },
  reading: { module: 0x0891b2, accent: 0x5eead4, ring: 0x2dd4bf, label: "MEMBACA KODE", badge: "border-teal-400/60 bg-teal-950/70 text-teal-200" },
  decoded: { module: 0x14b8a6, accent: 0x7dd3fc, ring: 0x38bdf8, label: "ISI TERBONGKAR", badge: "border-teal-400/60 bg-teal-950/70 text-teal-200" },
  checking: { module: 0x0284c7, accent: 0x5eead4, ring: 0x38bdf8, label: "MENANYAI SUMBER REPUTASI", badge: "border-sky-400/60 bg-sky-950/70 text-sky-200" },
  malicious: { module: 0xe11d48, accent: 0xfda4af, ring: 0xf43f5e, label: "BERBAHAYA", badge: "border-rose-500/60 bg-rose-950/70 text-rose-200" },
  suspicious: { module: 0xd97706, accent: 0xfde68a, ring: 0xf59e0b, label: "MENCURIGAKAN", badge: "border-amber-500/60 bg-amber-950/70 text-amber-200" },
  benign: { module: 0x059669, accent: 0xa7f3d0, ring: 0x22c55e, label: "RISIKO RENDAH", badge: "border-emerald-500/60 bg-emerald-950/70 text-emerald-200" },
  unknown: { module: 0x475569, accent: 0xcbd5e1, ring: 0x94a3b8, label: "BELUM CUKUP BUKTI", badge: "border-slate-600 bg-slate-900/70 text-slate-300" },
};

const SOURCE_COLOR: Record<QrSourceResult["status"], number> = {
  flagged: 0xef4444,
  clean: 0x22c55e,
  no_record: 0x94a3b8,
  error: 0xf59e0b,
  inactive: 0x334155,
};

const CELL = 0.128;
const CELL_COUNT = MATRIX_SIZE * MATRIX_SIZE;
const MAX_SATELLITES = 5;
const MIN_FRAME_MS = 24;

interface SceneInput {
  state: QrVisualState;
  seed: string;
  sources: QrSourceResult[];
}

/** Stable per-index value in [0, 1) so jitter does not flicker randomly between frames. */
const noise = (index: number) => Math.abs(Math.sin(index * 127.1) * 43758.5453) % 1;

function createScene(host: HTMLDivElement, input: { current: SceneInput }, paused: { current: boolean }, dirty: { current: boolean }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  host.replaceChildren(renderer.domElement);
  renderer.domElement.style.position = "absolute";
  renderer.domElement.style.inset = "0";

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 60);
  camera.position.set(0, 0, 7);
  const disposables: Array<{ dispose: () => void }> = [renderer];
  const keep = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  scene.add(new THREE.AmbientLight(0xffffff, 1.35));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(2, 3, 5);
  scene.add(sun);

  const root = new THREE.Group();
  scene.add(root);

  // The matrix: one instanced cube per module.
  const cubeGeometry = keep(new THREE.BoxGeometry(CELL * 0.82, CELL * 0.82, CELL * 0.82));
  const cubeMaterial = keep(new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.25 }));
  const cubes = keep(new THREE.InstancedMesh(cubeGeometry, cubeMaterial, CELL_COUNT));
  cubes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(cubes);

  const positions = Array.from({ length: CELL_COUNT }, () => new THREE.Vector3());
  const scales = new Float32Array(CELL_COUNT);
  const colors = Array.from({ length: CELL_COUNT }, () => new THREE.Color(0x0f172a));
  const scatter = () => {
    for (let i = 0; i < CELL_COUNT; i += 1) {
      positions[i]!.set((noise(i + 1) - 0.5) * 7, (noise(i + 2) - 0.5) * 5, (noise(i + 3) - 0.5) * 5);
    }
  };

  // Corner brackets around the matrix.
  const half = (MATRIX_SIZE * CELL) / 2 + 0.16;
  const arm = 0.42;
  const bracketPoints: number[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      bracketPoints.push(sx * half, sy * half, 0, sx * (half - arm), sy * half, 0);
      bracketPoints.push(sx * half, sy * half, 0, sx * half, sy * (half - arm), 0);
    }
  }
  const bracketGeometry = keep(new THREE.BufferGeometry());
  bracketGeometry.setAttribute("position", new THREE.Float32BufferAttribute(bracketPoints, 3));
  const bracketMaterial = keep(new THREE.LineBasicMaterial({ color: 0x2dd4bf }));
  root.add(new THREE.LineSegments(bracketGeometry, bracketMaterial));

  // Scanning beam with a soft trail.
  const beam = new THREE.Group();
  const beamLineMaterial = keep(new THREE.MeshBasicMaterial({ color: 0x5eead4, transparent: true, opacity: 0.95 }));
  const beamGlowMaterial = keep(
    new THREE.MeshBasicMaterial({ color: 0x2dd4bf, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
  );
  beam.add(new THREE.Mesh(keep(new THREE.BoxGeometry(half * 2.1, 0.022, 0.022)), beamLineMaterial));
  beam.add(new THREE.Mesh(keep(new THREE.PlaneGeometry(half * 2.1, 0.42)), beamGlowMaterial));
  beam.position.z = 0.34;
  root.add(beam);

  // Barrier hexagon (threat), halo (clean) and a one-off shockwave on every new state.
  const ringMaterial = () => keep(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  const barrierMaterial = ringMaterial();
  const barrier = new THREE.Mesh(keep(new THREE.TorusGeometry(2.02, 0.026, 8, 6)), barrierMaterial);
  const haloMaterial = ringMaterial();
  const halo = new THREE.Mesh(keep(new THREE.TorusGeometry(1.98, 0.016, 8, 90)), haloMaterial);
  const waveMaterial = ringMaterial();
  const wave = new THREE.Mesh(keep(new THREE.TorusGeometry(1, 0.018, 8, 72)), waveMaterial);
  root.add(barrier, halo, wave);

  // Reputation sources as satellites with data links.
  const satelliteGeometry = keep(new THREE.OctahedronGeometry(0.15, 0));
  const packetGeometry = keep(new THREE.SphereGeometry(0.045, 8, 8));
  const satellites = Array.from({ length: MAX_SATELLITES }, () => {
    const material = keep(new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.25, metalness: 0.4, transparent: true }));
    const mesh = new THREE.Mesh(satelliteGeometry, material);
    const linkGeometry = keep(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]));
    const linkMaterial = keep(new THREE.LineBasicMaterial({ transparent: true, opacity: 0.2 }));
    const link = new THREE.Line(linkGeometry, linkMaterial);
    const packetMaterial = keep(new THREE.MeshBasicMaterial({ color: 0x5eead4 }));
    const packet = new THREE.Mesh(packetGeometry, packetMaterial);
    root.add(mesh, link, packet);
    return { mesh, material, link, linkGeometry, linkMaterial, packet, packetMaterial };
  });

  const dust = new Float32Array(150 * 3);
  for (let i = 0; i < 150; i += 1) {
    dust.set([(noise(i + 11) - 0.5) * 11, (noise(i + 29) - 0.5) * 7, -1 - noise(i + 47) * 4], i * 3);
  }
  const dustGeometry = keep(new THREE.BufferGeometry());
  dustGeometry.setAttribute("position", new THREE.BufferAttribute(dust, 3));
  const dustMaterial = keep(new THREE.PointsMaterial({ color: 0x38bdf8, size: 0.035, transparent: true, opacity: 0.55 }));
  const dustPoints = new THREE.Points(dustGeometry, dustMaterial);
  scene.add(dustPoints);

  const pointer = { x: 0, y: 0 };
  const onPointer = (event: PointerEvent) => {
    const box = host.getBoundingClientRect();
    pointer.x = ((event.clientX - box.left) / box.width) * 2 - 1;
    pointer.y = ((event.clientY - box.top) / box.height) * 2 - 1;
  };
  const onLeave = () => {
    pointer.x = 0;
    pointer.y = 0;
  };
  host.addEventListener("pointermove", onPointer);
  host.addEventListener("pointerleave", onLeave);

  const resize = new ResizeObserver(() => {
    const width = host.clientWidth || 380;
    const height = host.clientHeight || 320;
    camera.aspect = width / height;
    // Narrow stages pull the camera back so the satellites stay in view.
    camera.position.z = camera.aspect < 1 ? 7 / camera.aspect : 7;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    dirty.current = true;
  });
  resize.observe(host);

  let visible = true;
  // A paused scene still has to repaint when the theme changes.
  const theme = new MutationObserver(() => {
    dirty.current = true;
  });
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? true;
  });
  visibility.observe(host);

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const ringColor = new THREE.Color();
  const accentColor = new THREE.Color();
  let matrix = buildQrMatrix("");
  let seed = "";
  let state: QrVisualState = "idle";
  let waveStart = -10;
  let elapsed = 0;
  let last = 0;
  let frame = 0;

  scatter();

  const draw = (now: number) => {
    frame = window.requestAnimationFrame(draw);
    if (document.hidden || !visible || now - last < MIN_FRAME_MS) return;
    const still = paused.current;
    if (still && !dirty.current) return;
    const gap = (now - last) / 1000;
    const delta = Math.min(gap, 0.05);
    last = now;
    dirty.current = false;
    if (!still) elapsed += delta;
    const t = elapsed;
    // Based on real time, so slow machines settle as quickly as fast ones.
    const ease = still ? 1 : 1 - 0.88 ** (Math.min(gap, 0.3) * 40);
    const light = document.documentElement.dataset.theme === "light";

    const current = input.current;
    if (current.seed !== seed) {
      seed = current.seed;
      matrix = buildQrMatrix(seed);
      if (!still) scatter();
    }
    if (current.state !== state) {
      state = current.state;
      waveStart = t;
    }
    const palette = PALETTE[state];
    ringColor.setHex(palette.ring);
    accentColor.setHex(palette.accent);
    const beamOn = state === "reading" || state === "checking";
    const beamY = Math.sin(t * (state === "reading" ? 2.4 : 1.7)) * half;

    for (let i = 0; i < CELL_COUNT; i += 1) {
      const row = Math.floor(i / MATRIX_SIZE);
      const col = i % MATRIX_SIZE;
      const x = (col - (MATRIX_SIZE - 1) / 2) * CELL;
      const y = ((MATRIX_SIZE - 1) / 2 - row) * CELL;
      const filled = matrix[i];
      const lit = beamOn ? Math.max(0, 1 - Math.abs(y - beamY) / 0.28) : 0;
      let z = 0;
      let jitter = 0;
      if (state === "idle") z = Math.sin(t * 1.4 + (col + row) * 0.34) * 0.1;
      else if (state === "reading") z = lit * 0.34;
      else if (state === "decoded") z = filled ? 0.05 + Math.sin(t * 1.1 + noise(i) * 6) * 0.025 : 0;
      else if (state === "checking") z = Math.sin(Math.hypot(x, y) * 5.5 - t * 6) * 0.15;
      else if (state === "malicious") {
        z = (noise(i) - 0.35) * 0.62 * (0.7 + 0.3 * Math.sin(t * 7 + i));
        jitter = noise(i + 5) > 0.9 ? Math.sin(t * 22 + i) * 0.03 : 0;
      } else if (state === "suspicious") z = noise(i) > 0.74 ? Math.sin(t * 4 + i) * 0.2 : 0;
      else if (state === "unknown") z = Math.sin(t * 0.7 + col * 0.5) * 0.055;

      const position = positions[i]!;
      position.x += (x + jitter - position.x) * ease;
      position.y += (y - position.y) * ease;
      position.z += ((filled ? z : -0.08) - position.z) * ease;
      scales[i] = scales[i]! + ((filled ? 1 : 0.24) - scales[i]!) * ease;

      const finder = isFinderCell(row, col);
      color.setHex(!filled ? (light ? 0x94a3b8 : 0x334155) : finder && !light ? palette.accent : palette.module);
      // Pale accents vanish on the light stage, so the finder squares go darker there.
      if (filled && finder && light) color.multiplyScalar(0.45);
      if (lit > 0 && filled) color.lerp(accentColor, lit);
      colors[i]!.lerp(color, still ? 1 : 0.16);

      dummy.position.copy(position);
      dummy.scale.set(scales[i]!, scales[i]!, scales[i]! * (filled ? 1 + lit : 1));
      dummy.updateMatrix();
      cubes.setMatrixAt(i, dummy.matrix);
      cubes.setColorAt(i, colors[i]!);
    }
    cubes.instanceMatrix.needsUpdate = true;
    if (cubes.instanceColor) cubes.instanceColor.needsUpdate = true;

    bracketMaterial.color.lerp(ringColor, ease);
    beam.visible = beamOn;
    beam.position.y = beamY;

    const threat = state === "malicious" || state === "suspicious";
    barrierMaterial.color.copy(ringColor);
    barrierMaterial.opacity += ((threat ? 0.85 : 0) - barrierMaterial.opacity) * ease;
    barrier.rotation.z = t * (state === "malicious" ? 0.9 : 0.3);
    barrier.scale.setScalar(1 + (state === "malicious" ? Math.sin(t * 6) * 0.025 : 0));
    haloMaterial.color.copy(ringColor);
    haloMaterial.opacity += ((state === "benign" ? 0.8 : state === "idle" ? 0.18 : 0) - haloMaterial.opacity) * ease;

    const age = t - waveStart;
    waveMaterial.color.copy(ringColor);
    waveMaterial.opacity = still || age > 1.3 ? 0 : 0.8 * (1 - age / 1.3);
    wave.scale.setScalar(0.4 + age * 2);

    const known = current.sources;
    const count = Math.min(known.length || 3, MAX_SATELLITES);
    satellites.forEach((satellite, k) => {
      const on = k < count;
      satellite.mesh.visible = on;
      satellite.link.visible = on;
      satellite.packet.visible = on && state === "checking";
      if (!on) return;
      const angle = t * (state === "checking" ? 1.1 : 0.32) + (k / count) * Math.PI * 2 + 0.5;
      satellite.mesh.position.set(Math.cos(angle) * 2.2, Math.sin(angle) * 1.25, Math.sin(angle) * 0.9 + 0.25);
      satellite.mesh.rotation.set(t, t * 1.4, 0);
      const source = known[k];
      color.setHex(source ? SOURCE_COLOR[source.status] : palette.ring);
      satellite.material.color.lerp(color, ease);
      satellite.material.opacity = state === "idle" || state === "reading" ? 0.45 : 1;
      satellite.linkMaterial.color.copy(satellite.material.color);
      satellite.linkMaterial.opacity = state === "checking" || source ? 0.55 : 0.14;
      const end = satellite.linkGeometry.getAttribute("position") as THREE.BufferAttribute;
      end.setXYZ(1, satellite.mesh.position.x, satellite.mesh.position.y, satellite.mesh.position.z);
      end.needsUpdate = true;
      const progress = (t * 0.9 + k / count) % 1;
      // Out to the source on the first half, back with the answer on the second.
      satellite.packet.position.copy(satellite.mesh.position).multiplyScalar(1 - Math.abs(progress * 2 - 1));
      satellite.packetMaterial.color.copy(accentColor);
    });

    const tilt = clampPointerParallax(pointer.x, pointer.y, 0.34);
    const sway = still ? 0.22 : Math.sin(t * 0.45) * (state === "benign" ? 0.14 : 0.3);
    root.rotation.y += (sway + tilt.rotY - root.rotation.y) * ease;
    root.rotation.x += (-0.14 + tilt.rotX - root.rotation.x) * ease;
    dustPoints.rotation.z = t * 0.015;
    dustMaterial.color.lerp(ringColor, ease);

    renderer.render(scene, camera);
  };
  frame = window.requestAnimationFrame(draw);

  return () => {
    window.cancelAnimationFrame(frame);
    resize.disconnect();
    visibility.disconnect();
    theme.disconnect();
    host.removeEventListener("pointermove", onPointer);
    host.removeEventListener("pointerleave", onLeave);
    for (const item of disposables) item.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  };
}

export function QrDissectionCanvas({ state, seed, sources, caption }: SceneInput & { caption: string }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<SceneInput>({ state, seed, sources });
  const pausedRef = useRef(false);
  const dirtyRef = useRef(true);
  const [paused, setPaused] = useState(false);
  const [webglReady, setWebglReady] = useState(true);

  useEffect(() => {
    inputRef.current = { state, seed, sources };
    dirtyRef.current = true;
  }, [state, seed, sources]);

  useEffect(() => {
    pausedRef.current = paused;
    dirtyRef.current = true;
  }, [paused]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setPaused(true);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    try {
      return createScene(host, inputRef, pausedRef, dirtyRef);
    } catch {
      setWebglReady(false);
    }
  }, []);

  const palette = PALETTE[state];

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border border-slate-800 bg-[#070d19]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/70 px-4 py-2">
        <span
          role="status"
          className={`font-mono-data inline-flex rounded-md border px-2.5 py-1 text-[11px] font-bold tracking-wider ${palette.badge}`}
        >
          {palette.label}
        </span>
        <button
          type="button"
          onClick={() => setPaused((value) => !value)}
          aria-pressed={paused}
          className="inline-flex min-h-11 items-center rounded-md border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-slate-300 hover:border-teal-400 focus-visible:outline-2 focus-visible:outline-teal-300"
        >
          {paused ? "Putar 3D" : "Jeda 3D"}
        </button>
      </div>

      {webglReady ? (
        <div
          ref={hostRef}
          role="img"
          aria-label={`Visualisasi 3D matriks QR, status: ${palette.label.toLowerCase()}`}
          className="cyber-shield-stage relative min-h-[260px] w-full flex-1"
        />
      ) : (
        <div className="flex min-h-[260px] flex-1 items-center justify-center p-6 text-center text-xs text-slate-400">
          Mode 3D tidak tersedia di browser ini. Pemindaian tetap berjalan penuh.
        </div>
      )}

      <p className="font-mono-data flex flex-wrap justify-between gap-2 border-t border-slate-800 bg-slate-950/80 px-4 py-2.5 text-[11px] text-slate-400">
        <span className="min-w-0 truncate">{caption}</span>
        <span className="text-teal-400">Ilustrasi 3D, bukan QR asli</span>
      </p>
    </div>
  );
}
