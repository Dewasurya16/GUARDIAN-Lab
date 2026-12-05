"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import {
  THEME_SNAP_EVENT,
  useTheme,
  type GuardiansTheme,
} from "@/components/theme/theme-provider";
import { computeSmoothBlendFactor } from "@/components/three/scene-math";

export type OsShieldVisualState =
  | "idle"
  | "scanning"
  | "secure"
  | "warning"
  | "critical";

export type DomainNodeStatus = "idle" | "pass" | "warn" | "fail";

interface OsHardeningShieldCanvasProps {
  state: OsShieldVisualState;
  score?: number | null;
  hostname?: string | null;
  domainStatuses?: DomainNodeStatus[];
}

const SHIELD_PALETTE: Record<
  OsShieldVisualState,
  { core: number; wire: number; ringA: number; ringB: number; label: string; badgeClass: string }
> = {
  idle: {
    core: 0x6b6359,
    wire: 0x9e3d2f,
    ringA: 0x91877a,
    ringB: 0x9e3d2f,
    label: "PERISAI OS SIAGA",
    badgeClass: "border-hairline bg-tag text-ink",
  },
  scanning: {
    core: 0x9e3d2f,
    wire: 0xb24f3f,
    ringA: 0xc95f4f,
    ringB: 0x91877a,
    label: "MEMINDAI PERTAHANAN OS...",
    badgeClass: "border-[var(--accent-tint-border)] bg-[var(--accent-tint-bg)] text-[var(--accent-tint-text)] animate-pulse",
  },
  secure: {
    core: 0x2a5639,
    wire: 0x5c8a6c,
    ringA: 0x98bd9f,
    ringB: 0x6b6359,
    label: "PATUH & TERLINDUNGI",
    badgeClass: "border-[var(--status-safe-border)] bg-[var(--status-safe-bg)] text-[var(--status-safe-text)]",
  },
  warning: {
    core: 0x7a5012,
    wire: 0xb5863d,
    ringA: 0xdab478,
    ringB: 0x6b6359,
    label: "PERLU PENGUATAN",
    badgeClass: "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]",
  },
  critical: {
    core: 0x8c2c20,
    wire: 0xb24f3f,
    ringA: 0xc95f4f,
    ringB: 0x7a5012,
    label: "KRITIS · CELAH TERBUKA",
    badgeClass: "border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]",
  },
};

const NODE_STATUS_HEX: Record<DomainNodeStatus, number> = {
  idle: 0x91877a,
  pass: 0x2a5639,
  warn: 0x9c6b27,
  fail: 0x9e3d2f,
};

export function OsHardeningShieldCanvas({
  state,
  score = null,
  hostname = null,
  domainStatuses = ["idle", "idle", "idle", "idle", "idle", "idle"],
}: OsHardeningShieldCanvasProps) {
  const { theme } = useTheme();
  const themeRef = useRef(theme);
  const themeBlendUntilRef = useRef(0);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<OsShieldVisualState>(state);
  const domainsRef = useRef<DomainNodeStatus[]>(domainStatuses);
  const pausedRef = useRef(false);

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
    domainsRef.current = domainStatuses;
  }, [domainStatuses]);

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

    const width = host.clientWidth || 420;
    const height = host.clientHeight || 300;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "default",
      });
    } catch {
      setWebglReady(false);
      return;
    }

    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";

    host.innerHTML = "";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / Math.max(height, 1), 0.1, 80);
    camera.position.set(0, 0.35, 6.2);
    camera.lookAt(0, 0, 0);

    const disposableGeos: THREE.BufferGeometry[] = [];
    const disposableMats: THREE.Material[] = [];

    // Studio Lighting Rig — Harmonized to Light (Deep Forest Ceramic) & Dark (Raw Iron Terracotta)
    const isLightInit = themeRef.current === "light";
    const initPal = SHIELD_PALETTE[stateRef.current];
    const initCoreHex =
      isLightInit && (stateRef.current === "idle" || stateRef.current === "scanning")
        ? 0x1e4635
        : initPal.core;
    const initWireHex =
      isLightInit && (stateRef.current === "idle" || stateRef.current === "scanning")
        ? 0x22543e
        : initPal.wire;
    const initRingAHex =
      isLightInit && (stateRef.current === "idle" || stateRef.current === "scanning")
        ? 0x5f6662
        : initPal.ringA;
    const initRingBHex =
      isLightInit && (stateRef.current === "idle" || stateRef.current === "scanning")
        ? 0x1e4635
        : initPal.ringB;

    const ambientLight = new THREE.AmbientLight(
      isLightInit ? 0xdbe7df : 0x6b6359,
      isLightInit ? 0.74 : 0.9,
    );
    scene.add(ambientLight);
    const hemi = new THREE.HemisphereLight(
      isLightInit ? 0xeef5f0 : 0xebe6dc,
      isLightInit ? 0x153326 : 0x141312,
      isLightInit ? 0.78 : 0.95,
    );
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(
      isLightInit ? 0xf7faf8 : 0xfaf9f6,
      isLightInit ? 1.35 : 1.75,
    );
    keyLight.position.set(5, 6, 7);
    scene.add(keyLight);

    const accentLight = new THREE.PointLight(
      isLightInit ? 0x3a946e : initCoreHex,
      isLightInit ? 36 : 30,
      22,
    );
    accentLight.position.set(-3.5, 2.2, 4.0);
    scene.add(accentLight);

    const fortressRig = new THREE.Group();
    scene.add(fortressRig);

    // 1. Inner OS Kernel Core (Sculpted Architectural Dodecahedron)
    const coreGeo = new THREE.DodecahedronGeometry(0.95, 0);
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: isLightInit ? 0x1e4635 : 0x201e1c,
      emissive: initCoreHex,
      emissiveIntensity: isLightInit ? 0.24 : 0.22,
      metalness: isLightInit ? 0.2 : 0.38,
      roughness: isLightInit ? 0.46 : 0.58,
      clearcoat: isLightInit ? 0.34 : 0.18,
      clearcoatRoughness: isLightInit ? 0.36 : 0.52,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    fortressRig.add(coreMesh);
    disposableGeos.push(coreGeo);
    disposableMats.push(coreMat);

    // 2. Armored Shield Wireframe Cage
    const cageBaseGeo = new THREE.IcosahedronGeometry(1.42, 1);
    const cageEdgesGeo = new THREE.EdgesGeometry(cageBaseGeo);
    const cageMat = new THREE.LineBasicMaterial({
      color: initWireHex,
      transparent: true,
      opacity: isLightInit ? 0.78 : 0.62,
    });
    const cageMesh = new THREE.LineSegments(cageEdgesGeo, cageMat);
    fortressRig.add(cageMesh);
    disposableGeos.push(cageBaseGeo, cageEdgesGeo);
    disposableMats.push(cageMat);

    // 3. Three Concentric Armored Defense Rings
    const ringAGeo = new THREE.TorusGeometry(1.88, 0.022, 14, 96);
    const ringAMat = new THREE.MeshStandardMaterial({
      color: initRingAHex,
      emissive: initRingAHex,
      emissiveIntensity: isLightInit ? 0.14 : 0.2,
      metalness: isLightInit ? 0.32 : 0.45,
      roughness: 0.52,
    });
    const ringA = new THREE.Mesh(ringAGeo, ringAMat);
    ringA.rotation.x = Math.PI / 2.6;
    fortressRig.add(ringA);
    disposableGeos.push(ringAGeo);
    disposableMats.push(ringAMat);

    const ringBGeo = new THREE.TorusGeometry(2.18, 0.015, 12, 96);
    const ringBMat = new THREE.MeshStandardMaterial({
      color: initRingBHex,
      emissive: initRingBHex,
      emissiveIntensity: isLightInit ? 0.14 : 0.18,
      metalness: isLightInit ? 0.32 : 0.42,
      roughness: 0.54,
    });
    const ringB = new THREE.Mesh(ringBGeo, ringBMat);
    ringB.rotation.y = Math.PI / 3;
    ringB.rotation.x = -Math.PI / 4;
    fortressRig.add(ringB);
    disposableGeos.push(ringBGeo);
    disposableMats.push(ringBMat);

    const ringCGeo = new THREE.TorusGeometry(2.45, 0.01, 10, 96);
    const ringCMat = new THREE.MeshBasicMaterial({
      color: isLightInit ? 0x5f6662 : 0x91877a,
      transparent: true,
      opacity: isLightInit ? 0.42 : 0.32,
    });
    const ringC = new THREE.Mesh(ringCGeo, ringCMat);
    ringC.rotation.x = Math.PI / 2;
    fortressRig.add(ringC);
    disposableGeos.push(ringCGeo);
    disposableMats.push(ringCMat);

    // 4. Tactile Scan Plane Ring (visible during active scan)
    const scanRingGeo = new THREE.TorusGeometry(1.62, 0.028, 12, 72);
    const scanRingMat = new THREE.MeshBasicMaterial({
      color: initWireHex,
      transparent: true,
      opacity: 0,
    });
    const scanRing = new THREE.Mesh(scanRingGeo, scanRingMat);
    scanRing.rotation.x = Math.PI / 2;
    fortressRig.add(scanRing);
    disposableGeos.push(scanRingGeo);
    disposableMats.push(scanRingMat);

    // 5. Six Orbiting Security Domain Nodes (Match the 6 Health Cards!)
    const nodeGroup = new THREE.Group();
    fortressRig.add(nodeGroup);

    const nodeGeo = new THREE.OctahedronGeometry(0.14, 0);
    const haloGeo = new THREE.TorusGeometry(0.22, 0.012, 8, 28);
    disposableGeos.push(nodeGeo, haloGeo);

    const domainNodes: Array<{
      mat: THREE.MeshStandardMaterial;
      haloMat: THREE.MeshBasicMaterial;
      mesh: THREE.Mesh;
      halo: THREE.Mesh;
      baseAngle: number;
      yOffset: number;
    }> = [];

    for (let i = 0; i < 6; i += 1) {
      const baseAngle = (i / 6) * Math.PI * 2;
      const yOffset = (i % 2 === 0 ? 1 : -1) * 0.55;
      const initStatus = domainsRef.current[i] ?? "idle";
      const initNodeHex =
        initStatus === "idle" && isLightInit ? 0x5f6662 : NODE_STATUS_HEX[initStatus];
      const mat = new THREE.MeshStandardMaterial({
        color: initNodeHex,
        emissive: initNodeHex,
        emissiveIntensity: isLightInit ? 0.25 : 0.45,
        metalness: 0.35,
        roughness: 0.45,
      });
      const haloMat = new THREE.MeshBasicMaterial({
        color: initNodeHex,
        transparent: true,
        opacity: 0.62,
      });
      disposableMats.push(mat, haloMat);

      const mesh = new THREE.Mesh(nodeGeo, mat);
      const halo = new THREE.Mesh(haloGeo, haloMat);
      const r = 2.15;
      mesh.position.set(Math.cos(baseAngle) * r, yOffset, Math.sin(baseAngle) * r);
      halo.position.copy(mesh.position);
      halo.lookAt(0, 0, 0);

      nodeGroup.add(mesh, halo);
      domainNodes.push({ mat, haloMat, mesh, halo, baseAngle, yOffset });
    }

    // 6. Subtle Ambient Telemetry Dust
    const dustCount = 90;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i += 1) {
      const a = i * 2.39996;
      const rad = 2.6 + (i % 7) * 0.35;
      dustPos[i * 3] = Math.cos(a) * rad;
      dustPos[i * 3 + 1] = (((i * 29) % 100) / 50 - 1) * 2.4;
      dustPos[i * 3 + 2] = Math.sin(a) * rad;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
    const dustMat = new THREE.PointsMaterial({
      color: isLightInit ? 0x5f6662 : 0x91877a,
      size: 0.042,
      transparent: true,
      opacity: isLightInit ? 0.5 : 0.48,
    });
    const dust = new THREE.Points(dustGeo, dustMat);
    scene.add(dust);
    disposableGeos.push(dustGeo);
    disposableMats.push(dustMat);

    // Interactive pointer parallax
    let targetRotX = 0;
    let targetRotY = 0;
    const handlePointerMove = (e: MouseEvent) => {
      const rect = host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      targetRotY = Math.max(-0.4, Math.min(0.4, nx * 0.35));
      targetRotX = Math.max(-0.28, Math.min(0.28, ny * 0.25));
    };
    const handlePointerLeave = () => {
      targetRotX = 0;
      targetRotY = 0;
    };

    const handleResize = () => {
      const w = host.clientWidth || 420;
      const h = host.clientHeight || 300;
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.render(scene, camera);
    };

    host.addEventListener("mousemove", handlePointerMove, { passive: true });
    host.addEventListener("mouseleave", handlePointerLeave);
    window.addEventListener("resize", handleResize);

    const darkBasaltCore = new THREE.Color(0x201e1c);
    const targetCore = new THREE.Color();
    const targetAccentLight = new THREE.Color();
    const targetWire = new THREE.Color();
    const targetRingA = new THREE.Color();
    const targetRingB = new THREE.Color();
    const targetNode = new THREE.Color();
    const targetAmbient = new THREE.Color();
    const targetHemiSky = new THREE.Color();
    const targetHemiGround = new THREE.Color();
    const targetKey = new THREE.Color();
    const targetNeutral = new THREE.Color();

    const applyThemeColors = (blend: number) => {
      const curState = stateRef.current;
      const basePal = SHIELD_PALETTE[curState];
      const isLight = themeRef.current === "light";
      const pal =
        isLight && (curState === "idle" || curState === "scanning")
          ? {
              ...basePal,
              core: 0x1e4635,
              wire: 0x22543e,
              ringA: 0x5f6662,
              ringB: 0x1e4635,
            }
          : basePal;

      targetCore.setHex(pal.core);
      targetAccentLight.setHex(pal.core);
      if (isLight) {
        targetAccentLight.offsetHSL(0, 0.06, 0.18);
      }
      targetWire.setHex(pal.wire);
      targetRingA.setHex(pal.ringA);
      targetRingB.setHex(pal.ringB);

      targetAmbient.setHex(isLight ? 0xdbe7df : 0x6b6359);
      targetHemiSky.setHex(isLight ? 0xeef5f0 : 0xebe6dc);
      targetHemiGround.setHex(isLight ? 0x153326 : 0x141312);
      targetKey.setHex(isLight ? 0xf7faf8 : 0xfaf9f6);
      targetNeutral.setHex(isLight ? 0x5f6662 : 0x91877a);

      ambientLight.color.lerp(targetAmbient, blend);
      ambientLight.intensity += ((isLight ? 0.74 : 0.9) - ambientLight.intensity) * blend;
      hemi.color.lerp(targetHemiSky, blend);
      hemi.groundColor.lerp(targetHemiGround, blend);
      hemi.intensity += ((isLight ? 0.78 : 0.95) - hemi.intensity) * blend;
      keyLight.color.lerp(targetKey, blend);
      keyLight.intensity += ((isLight ? 1.35 : 1.75) - keyLight.intensity) * blend;
      accentLight.intensity += ((isLight ? 36 : 30) - accentLight.intensity) * blend;

      coreMat.color.lerp(isLight ? targetCore : darkBasaltCore, blend);
      coreMat.emissive.lerp(targetCore, blend);
      coreMat.emissiveIntensity += ((isLight ? 0.24 : 0.22) - coreMat.emissiveIntensity) * blend;
      coreMat.metalness += ((isLight ? 0.2 : 0.38) - coreMat.metalness) * blend;
      coreMat.roughness += ((isLight ? 0.46 : 0.58) - coreMat.roughness) * blend;
      coreMat.clearcoat += ((isLight ? 0.34 : 0.18) - coreMat.clearcoat) * blend;
      coreMat.clearcoatRoughness +=
        ((isLight ? 0.36 : 0.52) - coreMat.clearcoatRoughness) * blend;

      accentLight.color.lerp(targetAccentLight, blend);
      cageMat.color.lerp(targetWire, blend);
      cageMat.opacity += ((isLight ? 0.78 : 0.62) - cageMat.opacity) * blend;
      scanRingMat.color.lerp(targetWire, blend);
      ringAMat.color.lerp(targetRingA, blend);
      ringAMat.emissive.lerp(targetRingA, blend);
      ringBMat.color.lerp(targetRingB, blend);
      ringBMat.emissive.lerp(targetRingB, blend);
      ringCMat.color.lerp(targetNeutral, blend);
      ringCMat.opacity += ((isLight ? 0.42 : 0.32) - ringCMat.opacity) * blend;
      dustMat.color.lerp(targetNeutral, blend);
      dustMat.opacity += ((isLight ? 0.5 : 0.48) - dustMat.opacity) * blend;

      const statuses = domainsRef.current;
      for (let i = 0; i < domainNodes.length; i += 1) {
        const node = domainNodes[i];
        if (!node) continue;
        const st = statuses[i] ?? "idle";
        targetNode.setHex(st === "idle" && isLight ? 0x5f6662 : NODE_STATUS_HEX[st]);
        node.mat.color.lerp(targetNode, blend);
        node.mat.emissive.lerp(targetNode, blend);
        node.mat.emissiveIntensity +=
          ((isLight ? 0.25 : 0.45) - node.mat.emissiveIntensity) * blend;
        node.haloMat.color.lerp(targetNode, blend);
      }
    };

    const handleThemeSnap = (event: Event) => {
      const nextTheme = (event as CustomEvent<{ theme?: GuardiansTheme }>).detail?.theme;
      if (nextTheme !== "dark" && nextTheme !== "light") return;
      themeRef.current = nextTheme;
      applyThemeColors(1);
      renderer.render(scene, camera);
    };
    window.addEventListener(THEME_SNAP_EVENT, handleThemeSnap);

    let frameId = 0;
    let elapsed = 0;
    let lastFrameTime = 0;
    const MIN_FRAME_MS = 22; // ~45 fps GPU-friendly cap

    const animate = (now: number) => {
      frameId = window.requestAnimationFrame(animate);
      if (document.hidden) return;
      const blendingTheme = now < themeBlendUntilRef.current;
      if (pausedRef.current && !blendingTheme) {
        lastFrameTime = now;
        return;
      }
      if (now - lastFrameTime < MIN_FRAME_MS) return;
      const deltaMs = lastFrameTime > 0 ? now - lastFrameTime : MIN_FRAME_MS;
      lastFrameTime = now;

      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const blend = reducedMotion ? 1 : computeSmoothBlendFactor(deltaMs, 14);
      const curState = stateRef.current;
      const isScanning = curState === "scanning";
      const speedMult = isScanning ? 2.5 : curState === "critical" ? 1.45 : 1.0;

      applyThemeColors(blend);

      if (!pausedRef.current) {
        elapsed += 0.016 * speedMult;

        // Core & Shield rotations
        coreMesh.rotation.y = elapsed * 0.55;
        coreMesh.rotation.x = Math.sin(elapsed * 0.6) * 0.25;
        const breathe = 1 + Math.sin(elapsed * 2.2) * (isScanning ? 0.07 : 0.03);
        coreMesh.scale.setScalar(breathe);

        cageMesh.rotation.y = -elapsed * 0.32;
        cageMesh.rotation.z = elapsed * 0.18;

        ringA.rotation.z = elapsed * 0.65;
        ringA.rotation.y = elapsed * 0.25;
        ringB.rotation.z = -elapsed * 0.52;
        ringB.rotation.x = -Math.PI / 4 + Math.sin(elapsed * 0.7) * 0.2;
        ringC.rotation.z = elapsed * 0.22;

        // Laser sweep during scanning
        const desiredScanOpacity = isScanning ? 0.92 : 0;
        scanRingMat.opacity += (desiredScanOpacity - scanRingMat.opacity) * 0.12;
        if (scanRingMat.opacity > 0.02) {
          scanRing.position.y = Math.sin(elapsed * 3.4) * 1.45;
          const s = 1 - Math.abs(scanRing.position.y) * 0.18;
          scanRing.scale.setScalar(Math.max(0.55, s));
        }

        nodeGroup.rotation.y = elapsed * 0.3;
        for (let i = 0; i < domainNodes.length; i += 1) {
          const node = domainNodes[i];
          if (!node) continue;
          node.mesh.position.y = node.yOffset + Math.sin(elapsed * 1.8 + i) * 0.14;
          node.halo.position.y = node.mesh.position.y;
          node.mesh.rotation.y = elapsed * 1.2 + i;
        }

        dust.rotation.y = -elapsed * 0.06;

        fortressRig.rotation.x += (targetRotX - fortressRig.rotation.x) * 0.07;
        fortressRig.rotation.y += (targetRotY - fortressRig.rotation.y) * 0.07;
      }

      renderer.render(scene, camera);
    };

    renderer.render(scene, camera);
    frameId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(frameId);
      host.removeEventListener("mousemove", handlePointerMove);
      host.removeEventListener("mouseleave", handlePointerLeave);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener(THEME_SNAP_EVENT, handleThemeSnap);
      for (const g of disposableGeos) g.dispose();
      for (const m of disposableMats) m.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  const pal = SHIELD_PALETTE[state];

  return (
    <div className="cyber-shield-stage relative h-72 w-full overflow-hidden rounded-lg border border-hairline sm:h-80">
      {webglReady ? (
        <div ref={hostRef} className="h-full w-full cursor-grab active:cursor-grabbing" />
      ) : (
        <div className="flex h-full items-center justify-center p-6 text-center text-xs text-stone">
          Visualisasi WebGL 3D dinonaktifkan oleh browser. Audit keamanan tetap berjalan penuh.
        </div>
      )}

      {/* Top HUD Overlay */}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex items-center justify-between gap-2">
        <span
          className={`font-mono-data inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[10px] font-bold tracking-wider uppercase ${pal.badgeClass}`}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-current" />
          {pal.label}
        </span>

        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          aria-pressed={paused}
          aria-label={paused ? "Aktifkan animasi perisai 3D" : "Jeda animasi perisai 3D"}
          className="pointer-events-auto inline-flex min-h-9 items-center rounded-md border border-hairline bg-surface px-2.5 text-[10px] font-bold tracking-wider text-ink uppercase transition hover:border-terracotta hover:bg-tag"
        >
          {paused ? "3D Jeda" : "Jeda 3D"}
        </button>
      </div>

      {/* Bottom Telemetry Bar */}
      <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-center justify-between gap-2 rounded-md border border-hairline bg-surface px-3 py-2">
        <div className="min-w-0">
          <p className="font-mono-data truncate text-[11px] font-bold text-ink">
            {hostname ? hostname : "GUARDIANS 3D OS Fortress"}
          </p>
          <p className="text-[10px] text-stone">
            6 Simpul Domain Keamanan &bull; Arahkan kursor untuk interaksi
          </p>
        </div>
        {typeof score === "number" ? (
          <span className="font-mono-data shrink-0 rounded border border-[var(--accent-tint-border)] bg-[var(--accent-tint-bg)] px-2.5 py-1 text-xs font-black text-[var(--accent-tint-text)] tabular-nums">
            {score}/100
          </span>
        ) : (
          <span className="font-mono-data shrink-0 text-[10px] font-semibold text-terracotta uppercase">
            READY
          </span>
        )}
      </div>
    </div>
  );
}
