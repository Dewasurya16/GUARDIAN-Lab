"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import {
  THEME_SNAP_EVENT,
  useTheme,
  type GuardiansTheme,
} from "@/components/theme/theme-provider";
import { computeSmoothBlendFactor } from "@/components/three/scene-math";

export type ModuleStageVariant =
  | "identity"
  | "phishing"
  | "web_security"
  | "data_breach";

export type ModuleStageState =
  | "idle"
  | "scanning"
  | "safe"
  | "warn"
  | "danger";

export interface ModuleVisualStageProps {
  variant: ModuleStageVariant;
  state: ModuleStageState;
  statusLabel?: string;
  caption: string;
  metricLabel?: string;
}

const VARIANT_META: Record<
  ModuleStageVariant,
  { tag: string; ariaLabel: string; idleLabel: string; scanLabel: string }
> = {
  identity: {
    tag: "3D Konstelasi OSINT",
    ariaLabel: "Visualisasi 3D Konstelasi Keterkaitan Identitas OSINT",
    idleLabel: "RADAR IDENTITAS SIAGA",
    scanLabel: "MENELUSURI JEJAK AKUN...",
  },
  phishing: {
    tag: "3D Perisai Email",
    ariaLabel: "Visualisasi 3D Inspeksi Header Email dan Tautan Phishing",
    idleLabel: "PERISAI PHISHING SIAGA",
    scanLabel: "MEMBEDAH HEADER & TAUTAN...",
  },
  web_security: {
    tag: "3D Kubah OWASP & TLS",
    ariaLabel: "Visualisasi 3D Audit Kubah Keamanan Web OWASP dan TLS",
    idleLabel: "SENSOR WEB PASIF SIAGA",
    scanLabel: "MEMINDAI HEADER & TLS...",
  },
  data_breach: {
    tag: "3D Brankas Kredensial",
    ariaLabel: "Visualisasi 3D Pemantauan Brankas Kebocoran Kredensial",
    idleLabel: "MONITOR KEBOCORAN SIAGA",
    scanLabel: "MEMERIKSA LOG KEBOCORAN...",
  },
};

const STATE_PALETTE: Record<
  ModuleStageState,
  {
    core: number;
    wire: number;
    ring: number;
    defaultLabel: string;
    badgeClass: string;
  }
> = {
  idle: {
    core: 0x6b6359,
    wire: 0xb24f3f,
    ring: 0x91877a,
    defaultLabel: "SIAGA",
    badgeClass: "border-hairline bg-tag text-ink",
  },
  scanning: {
    core: 0x9e3d2f,
    wire: 0xc95f4f,
    ring: 0xb3aaa0,
    defaultLabel: "MEMINDAI...",
    badgeClass:
      "border-[var(--accent-tint-border)] bg-[var(--accent-tint-bg)] text-[var(--accent-tint-text)] animate-pulse",
  },
  safe: {
    core: 0x2a5639,
    wire: 0x5c8a6c,
    ring: 0x98bd9f,
    defaultLabel: "TERVERIFIKASI AMAN",
    badgeClass:
      "border-[var(--status-safe-border)] bg-[var(--status-safe-bg)] text-[var(--status-safe-text)]",
  },
  warn: {
    core: 0x7a5012,
    wire: 0xb5863d,
    ring: 0xdab478,
    defaultLabel: "PERLU PERHATIAN",
    badgeClass:
      "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]",
  },
  danger: {
    core: 0x8c2c20,
    wire: 0xb24f3f,
    ring: 0xc95f4f,
    defaultLabel: "INDIKASI BAHAYA",
    badgeClass:
      "border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]",
  },
};

interface BuiltSculpture {
  coreMesh: THREE.Object3D;
  outerMesh: THREE.Object3D;
  ring1: THREE.Object3D;
  ring2: THREE.Object3D;
  sweepRing: THREE.Mesh;
  sweepMat: THREE.MeshBasicMaterial;
  particles: THREE.Points;
  coreMats: THREE.MeshBasicMaterial[];
  wireMats: THREE.Material[];
  ringMats: THREE.Material[];
  particleMat: THREE.PointsMaterial;
  orbitNodes: THREE.Mesh[];
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
}

function buildSculpture(
  variant: ModuleStageVariant,
  initCore: number,
  initWire: number,
  initRing: number,
  isLight: boolean,
): BuiltSculpture {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const coreMats: THREE.MeshBasicMaterial[] = [];
  const wireMats: THREE.Material[] = [];
  const ringMats: THREE.Material[] = [];
  const orbitNodes: THREE.Mesh[] = [];

  const coreGroup = new THREE.Group();
  const outerGroup = new THREE.Group();

  const makeCoreMat = (opacityLight: number, opacityDark: number) => {
    const m = new THREE.MeshBasicMaterial({
      color: initCore,
      transparent: true,
      opacity: isLight ? opacityLight : opacityDark,
    });
    materials.push(m);
    coreMats.push(m);
    return m;
  };

  const makeWireMat = (opacityLight: number, opacityDark: number) => {
    const m = new THREE.MeshBasicMaterial({
      color: initWire,
      wireframe: true,
      transparent: true,
      opacity: isLight ? opacityLight : opacityDark,
    });
    materials.push(m);
    wireMats.push(m);
    return m;
  };

  const makeRingMat = (color: number, opacity: number) => {
    const m = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
    });
    materials.push(m);
    ringMats.push(m);
    return m;
  };

  if (variant === "identity") {
    // Central identity dodecahedron + 10 orbiting constellation nodes with connecting lines
    const coreGeo = new THREE.DodecahedronGeometry(0.72, 0);
    geometries.push(coreGeo);
    coreGroup.add(new THREE.Mesh(coreGeo, makeCoreMat(0.32, 0.24)));

    const wireGeo = new THREE.DodecahedronGeometry(0.92, 0);
    geometries.push(wireGeo);
    coreGroup.add(new THREE.Mesh(wireGeo, makeWireMat(0.72, 0.56)));

    const nodeGeo = new THREE.SphereGeometry(0.085, 10, 10);
    geometries.push(nodeGeo);
    const nodeMat = makeCoreMat(0.82, 0.78);
    const linePoints: number[] = [];
    const nodeCount = 10;
    for (let i = 0; i < nodeCount; i += 1) {
      const angle = (i / nodeCount) * Math.PI * 2;
      const radius = 1.48 + (i % 3) * 0.22;
      const y = Math.sin(angle * 2) * 0.65;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const node = new THREE.Mesh(nodeGeo, nodeMat);
      node.position.set(x, y, z);
      outerGroup.add(node);
      orbitNodes.push(node);
      linePoints.push(0, 0, 0, x, y, z);
      if (i > 0) {
        const prev = orbitNodes[i - 1]!;
        linePoints.push(prev.position.x, prev.position.y, prev.position.z, x, y, z);
      }
    }
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute("position", new THREE.Float32BufferAttribute(linePoints, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: initWire,
      transparent: true,
      opacity: isLight ? 0.48 : 0.42,
    });
    geometries.push(lineGeo);
    materials.push(lineMat);
    wireMats.push(lineMat);
    outerGroup.add(new THREE.LineSegments(lineGeo, lineMat));
  } else if (variant === "phishing") {
    // Faceted email/perimeter diamond prism + dual verification shield frames
    const prismGeo = new THREE.OctahedronGeometry(0.92, 0);
    geometries.push(prismGeo);
    const prism = new THREE.Mesh(prismGeo, makeCoreMat(0.32, 0.24));
    prism.scale.set(1.22, 0.88, 0.72);
    coreGroup.add(prism);

    const frameGeo = new THREE.BoxGeometry(1.75, 1.15, 0.36);
    const edgesGeo = new THREE.EdgesGeometry(frameGeo);
    geometries.push(frameGeo, edgesGeo);
    const edgeMat = new THREE.LineBasicMaterial({
      color: initWire,
      transparent: true,
      opacity: isLight ? 0.78 : 0.64,
    });
    materials.push(edgeMat);
    wireMats.push(edgeMat);
    outerGroup.add(new THREE.LineSegments(edgesGeo, edgeMat));

    const chevronGeo = new THREE.BufferGeometry();
    chevronGeo.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        [-0.86, 0.56, 0.19, 0, -0.06, 0.24, 0, -0.06, 0.24, 0.86, 0.56, 0.19],
        3,
      ),
    );
    geometries.push(chevronGeo);
    outerGroup.add(new THREE.LineSegments(chevronGeo, edgeMat));
  } else if (variant === "web_security") {
    // Geodesic OWASP/TLS architectural dome + nested wireframe defense shell
    const innerGeo = new THREE.IcosahedronGeometry(0.86, 1);
    geometries.push(innerGeo);
    coreGroup.add(new THREE.Mesh(innerGeo, makeCoreMat(0.3, 0.22)));

    const domeGeo = new THREE.IcosahedronGeometry(1.32, 2);
    geometries.push(domeGeo);
    outerGroup.add(new THREE.Mesh(domeGeo, makeWireMat(0.55, 0.44)));
  } else {
    // Data breach: nested credential vault cube lattice with 8 corner sentinel cubes
    const innerVaultGeo = new THREE.BoxGeometry(0.98, 0.98, 0.98);
    geometries.push(innerVaultGeo);
    coreGroup.add(new THREE.Mesh(innerVaultGeo, makeCoreMat(0.32, 0.24)));

    const outerVaultGeo = new THREE.BoxGeometry(1.52, 1.52, 1.52);
    const vaultEdges = new THREE.EdgesGeometry(outerVaultGeo);
    geometries.push(outerVaultGeo, vaultEdges);
    const vaultEdgeMat = new THREE.LineBasicMaterial({
      color: initWire,
      transparent: true,
      opacity: isLight ? 0.75 : 0.6,
    });
    materials.push(vaultEdgeMat);
    wireMats.push(vaultEdgeMat);
    outerGroup.add(new THREE.LineSegments(vaultEdges, vaultEdgeMat));

    const cornerGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
    geometries.push(cornerGeo);
    const cornerMat = makeCoreMat(0.8, 0.72);
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const cube = new THREE.Mesh(cornerGeo, cornerMat);
          cube.position.set(sx * 0.76, sy * 0.76, sz * 0.76);
          outerGroup.add(cube);
          orbitNodes.push(cube);
        }
      }
    }
  }

  // Dual orbital rings
  const ring1Geo = new THREE.TorusGeometry(1.82, 0.02, 12, 64);
  const ring1Mat = makeRingMat(initRing, 0.6);
  const ring1 = new THREE.Mesh(ring1Geo, ring1Mat);
  ring1.rotation.x = Math.PI * 0.36;
  geometries.push(ring1Geo);

  const ring2Geo = new THREE.TorusGeometry(2.08, 0.014, 10, 64);
  const ring2Mat = makeRingMat(initWire, isLight ? 0.46 : 0.34);
  const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);
  ring2.rotation.y = Math.PI * 0.28;
  ring2.rotation.x = -Math.PI * 0.24;
  geometries.push(ring2Geo);

  // Active scan sweep ring
  const sweepGeo = new THREE.TorusGeometry(1.56, 0.026, 12, 64);
  const sweepMat = new THREE.MeshBasicMaterial({
    color: initWire,
    transparent: true,
    opacity: 0.16,
  });
  const sweepRing = new THREE.Mesh(sweepGeo, sweepMat);
  sweepRing.rotation.x = Math.PI / 2;
  geometries.push(sweepGeo);
  materials.push(sweepMat);

  // Subtle ambient telemetry particles
  const particleCount = 64;
  const positions = new Float32Array(particleCount * 3);
  for (let i = 0; i < particleCount; i += 1) {
    const r = 1.95 + (i % 4) * 0.24;
    const theta = (i / particleCount) * Math.PI * 2;
    const phi = Math.acos(1 - (2 * (i + 0.5)) / particleCount);
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi) * 0.72;
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const particleGeo = new THREE.BufferGeometry();
  particleGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const particleMat = new THREE.PointsMaterial({
    color: initRing,
    size: 0.05,
    transparent: true,
    opacity: isLight ? 0.58 : 0.72,
  });
  const particles = new THREE.Points(particleGeo, particleMat);
  geometries.push(particleGeo);
  materials.push(particleMat);

  return {
    coreMesh: coreGroup,
    outerMesh: outerGroup,
    ring1,
    ring2,
    sweepRing,
    sweepMat,
    particles,
    coreMats,
    wireMats,
    ringMats,
    particleMat,
    orbitNodes,
    geometries,
    materials,
  };
}

export function ModuleVisualStageCanvas({
  variant,
  state,
  statusLabel,
  caption,
  metricLabel,
}: ModuleVisualStageProps) {
  const { theme } = useTheme();
  const themeRef = useRef(theme);
  const themeBlendUntilRef = useRef(0);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<ModuleStageState>(state);
  const pausedRef = useRef(false);
  const pointerRef = useRef({ x: 0, y: 0 });

  const [paused, setPaused] = useState(false);
  const [webglReady, setWebglReady] = useState(true);

  useEffect(() => {
    themeRef.current = theme;
    if (typeof performance !== "undefined") {
      themeBlendUntilRef.current = performance.now() + 420;
    }
  }, [theme]);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPaused(true);
      pausedRef.current = true;
    }
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "low-power",
      });
    } catch {
      setWebglReady(false);
      return;
    }

    const width = host.clientWidth || 360;
    const height = host.clientHeight || 260;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
    renderer.setSize(width, height);
    host.innerHTML = "";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / Math.max(height, 1), 0.1, 80);
    camera.position.set(0, 0.15, 5.5);

    const root = new THREE.Group();
    scene.add(root);

    const resolveColors = (curState: ModuleStageState, curTheme: GuardiansTheme) => {
      const pal = STATE_PALETTE[curState];
      const isLight = curTheme === "light";
      const core =
        isLight && (curState === "idle" || curState === "scanning")
          ? 0x1e4635
          : pal.core;
      const wire =
        isLight && (curState === "idle" || curState === "scanning")
          ? 0x22543e
          : pal.wire;
      const ring =
        isLight && (curState === "idle" || curState === "scanning")
          ? 0x5f6662
          : pal.ring;
      return { core, wire, ring, isLight };
    };

    const init = resolveColors(stateRef.current, themeRef.current);
    const sculpture = buildSculpture(
      variant,
      init.core,
      init.wire,
      init.ring,
      init.isLight,
    );
    root.add(
      sculpture.coreMesh,
      sculpture.outerMesh,
      sculpture.ring1,
      sculpture.ring2,
      sculpture.sweepRing,
      sculpture.particles,
    );

    const handleResize = () => {
      const w = host.clientWidth || 360;
      const h = host.clientHeight || 260;
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(handleResize) : null;
    resizeObserver?.observe(host);
    window.addEventListener("resize", handleResize);

    const targetCore = new THREE.Color(init.core);
    const targetWire = new THREE.Color(init.wire);
    const targetRing = new THREE.Color(init.ring);

    const applyTheme = (blend: number) => {
      const resolved = resolveColors(stateRef.current, themeRef.current);
      targetCore.setHex(resolved.core);
      targetWire.setHex(resolved.wire);
      targetRing.setHex(resolved.ring);

      for (const m of sculpture.coreMats) m.color.lerp(targetCore, blend);
      for (const m of sculpture.wireMats) {
        if ("color" in m && m.color instanceof THREE.Color) {
          m.color.lerp(targetWire, blend);
        }
      }
      sculpture.ringMats.forEach((m, index) => {
        if ("color" in m && m.color instanceof THREE.Color) {
          m.color.lerp(index === 0 ? targetRing : targetWire, blend);
        }
      });
      sculpture.sweepMat.color.lerp(targetWire, blend);
      sculpture.particleMat.color.lerp(targetRing, blend);
      sculpture.particleMat.opacity +=
        ((resolved.isLight ? 0.58 : 0.72) - sculpture.particleMat.opacity) * blend;
    };

    const handleThemeSnap = (event: Event) => {
      const nextTheme = (event as CustomEvent<{ theme?: GuardiansTheme }>).detail?.theme;
      if (nextTheme !== "dark" && nextTheme !== "light") return;
      themeRef.current = nextTheme;
      applyTheme(1);
      renderer.render(scene, camera);
    };
    window.addEventListener(THEME_SNAP_EVENT, handleThemeSnap);

    let frameId = 0;
    let elapsed = 0;
    let lastTime = 0;
    const MIN_FRAME_MS = 24;

    const animate = (now: number) => {
      frameId = window.requestAnimationFrame(animate);
      if (document.hidden) return;
      const blendingTheme = now < themeBlendUntilRef.current;
      if (pausedRef.current && !blendingTheme) {
        lastTime = now;
        return;
      }
      if (now - lastTime < MIN_FRAME_MS) return;
      const deltaMs = lastTime > 0 ? now - lastTime : MIN_FRAME_MS;
      lastTime = now;

      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const blend = reducedMotion ? 1 : computeSmoothBlendFactor(deltaMs, 14);
      const curState = stateRef.current;
      applyTheme(blend);

      if (!pausedRef.current) {
        const speed =
          curState === "scanning"
            ? 2.5
            : curState === "danger"
              ? 1.5
              : curState === "warn"
                ? 1.05
                : 0.62;
        elapsed += 0.016 * speed;

        sculpture.coreMesh.rotation.y = elapsed * 0.85;
        sculpture.coreMesh.rotation.x = elapsed * 0.35;
        const pulse =
          curState === "danger"
            ? 1 + Math.sin(elapsed * 5.2) * 0.075
            : curState === "scanning"
              ? 1 + Math.sin(elapsed * 6.0) * 0.055
              : 1 + Math.sin(elapsed * 1.8) * 0.025;
        sculpture.coreMesh.scale.setScalar(pulse);

        sculpture.outerMesh.rotation.y = -elapsed * 0.42;
        sculpture.outerMesh.rotation.z = Math.sin(elapsed * 0.5) * 0.16;
        sculpture.ring1.rotation.z = elapsed * 0.78;
        sculpture.ring2.rotation.y = -elapsed * 0.58;
        sculpture.particles.rotation.y = elapsed * 0.22;

        // Gentle pointer tilt
        const targetRotX = pointerRef.current.y * 0.22;
        const targetRotY = pointerRef.current.x * 0.28;
        root.rotation.x += (targetRotX - root.rotation.x) * 0.08;
        root.rotation.y += (targetRotY - root.rotation.y) * 0.08;

        if (curState === "scanning") {
          sculpture.sweepRing.position.y = Math.sin(elapsed * 2.5) * 1.32;
          sculpture.sweepMat.opacity = 0.85;
          sculpture.sweepRing.scale.setScalar(0.94 + Math.cos(elapsed * 2.5) * 0.12);
        } else {
          sculpture.sweepRing.position.y *= 0.9;
          sculpture.sweepMat.opacity += (0.14 - sculpture.sweepMat.opacity) * 0.08;
          sculpture.sweepRing.scale.setScalar(1);
        }
      }

      renderer.render(scene, camera);
    };

    renderer.render(scene, camera);
    frameId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver?.disconnect();
      window.removeEventListener("resize", handleResize);
      window.removeEventListener(THEME_SNAP_EVENT, handleThemeSnap);
      for (const g of sculpture.geometries) g.dispose();
      for (const m of sculpture.materials) m.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, [variant]);

  const meta = VARIANT_META[variant];
  const palette = STATE_PALETTE[state];
  const resolvedLabel =
    statusLabel ??
    (state === "idle"
      ? meta.idleLabel
      : state === "scanning"
        ? meta.scanLabel
        : palette.defaultLabel);

  return (
    <div
      className="module-enter relative flex h-full flex-col overflow-hidden rounded-lg border border-hairline bg-surface"
      onPointerMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        pointerRef.current = {
          x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
          y: ((event.clientY - rect.top) / rect.height) * 2 - 1,
        };
      }}
      onPointerLeave={() => {
        pointerRef.current = { x: 0, y: 0 };
      }}
    >
      <div className="flex items-center justify-between gap-2 border-b border-hairline bg-canvas/60 px-4 py-2.5">
        <span
          className={`font-mono-data inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-[10px] font-bold tracking-wider uppercase ${palette.badgeClass}`}
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-current"
          />
          {resolvedLabel}
        </span>

        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          aria-pressed={paused}
          className="inline-flex min-h-11 items-center rounded-md border border-hairline bg-surface px-3 text-xs font-semibold text-ink transition hover:border-terracotta hover:bg-tag"
        >
          {paused ? "Putar 3D" : "Jeda 3D"}
        </button>
      </div>

      <div className="relative flex-1">
        {webglReady ? (
          <div
            ref={hostRef}
            role="img"
            aria-label={meta.ariaLabel}
            className="cyber-shield-stage h-[240px] w-full sm:h-[280px] lg:h-full lg:min-h-[290px]"
          />
        ) : (
          <div className="flex h-[240px] items-center justify-center p-6 text-center text-xs text-stone sm:h-[280px]">
            Mode 3D tidak tersedia pada browser ini; pemeriksaan tetap berjalan normal.
          </div>
        )}

        {metricLabel ? (
          <div className="pointer-events-none absolute right-3 bottom-3 rounded-md border border-hairline bg-surface/90 px-2.5 py-1 text-[11px] font-semibold text-ink">
            <span className="font-mono-data tabular-nums">{metricLabel}</span>
          </div>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-hairline bg-canvas/60 px-4 py-2.5 text-[11px] text-stone">
        <span className="font-mono-data truncate">{caption}</span>
        <span className="font-mono-data shrink-0 font-semibold text-terracotta">
          {meta.tag}
        </span>
      </div>
    </div>
  );
}
