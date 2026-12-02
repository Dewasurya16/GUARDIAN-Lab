"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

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
    core: 0x0284c7,
    wire: 0x38bdf8,
    ringA: 0x14b8a6,
    ringB: 0x38bdf8,
    label: "PERISAI OS SIAGA",
    badgeClass: "border-sky-500/40 bg-sky-950/65 text-sky-200",
  },
  scanning: {
    core: 0x06b6d4,
    wire: 0x5eead4,
    ringA: 0x2dd4bf,
    ringB: 0x38bdf8,
    label: "MEMINDAI PERTAHANAN OS...",
    badgeClass: "border-teal-400/60 bg-teal-950/75 text-teal-200 animate-pulse",
  },
  secure: {
    core: 0x059669,
    wire: 0x34d399,
    ringA: 0x10b981,
    ringB: 0x2dd4bf,
    label: "PATUH & TERLINDUNGI",
    badgeClass: "border-emerald-500/55 bg-emerald-950/70 text-emerald-200",
  },
  warning: {
    core: 0xd97706,
    wire: 0xfbbf24,
    ringA: 0xf59e0b,
    ringB: 0x38bdf8,
    label: "PERLU PENGUATAN",
    badgeClass: "border-amber-500/55 bg-amber-950/70 text-amber-200",
  },
  critical: {
    core: 0xe11d48,
    wire: 0xfb7185,
    ringA: 0xf43f5e,
    ringB: 0xf59e0b,
    label: "KRITIS • CELAH TERBUKA",
    badgeClass: "border-rose-500/60 bg-rose-950/70 text-rose-200",
  },
};

const NODE_STATUS_HEX: Record<DomainNodeStatus, number> = {
  idle: 0x38bdf8,
  pass: 0x10b981,
  warn: 0xf59e0b,
  fail: 0xf43f5e,
};

export function OsHardeningShieldCanvas({
  state,
  score = null,
  hostname = null,
  domainStatuses = ["idle", "idle", "idle", "idle", "idle", "idle"],
}: OsHardeningShieldCanvasProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<OsShieldVisualState>(state);
  const domainsRef = useRef<DomainNodeStatus[]>(domainStatuses);
  const pausedRef = useRef(false);

  const [paused, setPaused] = useState(false);
  const [webglReady, setWebglReady] = useState(true);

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

    // Studio Lighting Rig
    scene.add(new THREE.AmbientLight(0x94a3b8, 1.05));
    const hemi = new THREE.HemisphereLight(0x7dd3fc, 0x0f172a, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.0);
    keyLight.position.set(5, 6, 7);
    scene.add(keyLight);

    const accentLight = new THREE.PointLight(0x14b8a6, 26, 20);
    accentLight.position.set(-3.5, 2.2, 4.0);
    scene.add(accentLight);

    const fortressRig = new THREE.Group();
    scene.add(fortressRig);

    // 1. Inner OS Kernel Core (Faceted Dodecahedron)
    const coreGeo = new THREE.DodecahedronGeometry(0.95, 0);
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b172a,
      emissive: 0x0284c7,
      emissiveIntensity: 0.45,
      metalness: 0.82,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    fortressRig.add(coreMesh);
    disposableGeos.push(coreGeo);
    disposableMats.push(coreMat);

    // 2. Armored Shield Wireframe Cage
    const cageBaseGeo = new THREE.IcosahedronGeometry(1.42, 1);
    const cageEdgesGeo = new THREE.EdgesGeometry(cageBaseGeo);
    const cageMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.65,
    });
    const cageMesh = new THREE.LineSegments(cageEdgesGeo, cageMat);
    fortressRig.add(cageMesh);
    disposableGeos.push(cageBaseGeo, cageEdgesGeo);
    disposableMats.push(cageMat);

    // 3. Three Concentric Armored Defense Rings
    const ringAGeo = new THREE.TorusGeometry(1.88, 0.024, 14, 96);
    const ringAMat = new THREE.MeshStandardMaterial({
      color: 0x14b8a6,
      emissive: 0x14b8a6,
      emissiveIntensity: 0.5,
      metalness: 0.85,
      roughness: 0.2,
    });
    const ringA = new THREE.Mesh(ringAGeo, ringAMat);
    ringA.rotation.x = Math.PI / 2.6;
    fortressRig.add(ringA);
    disposableGeos.push(ringAGeo);
    disposableMats.push(ringAMat);

    const ringBGeo = new THREE.TorusGeometry(2.18, 0.016, 12, 96);
    const ringBMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.45,
      metalness: 0.8,
      roughness: 0.25,
    });
    const ringB = new THREE.Mesh(ringBGeo, ringBMat);
    ringB.rotation.y = Math.PI / 3;
    ringB.rotation.x = -Math.PI / 4;
    fortressRig.add(ringB);
    disposableGeos.push(ringBGeo);
    disposableMats.push(ringBMat);

    const ringCGeo = new THREE.TorusGeometry(2.45, 0.01, 10, 96);
    const ringCMat = new THREE.MeshBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.35,
    });
    const ringC = new THREE.Mesh(ringCGeo, ringCMat);
    ringC.rotation.x = Math.PI / 2;
    fortressRig.add(ringC);
    disposableGeos.push(ringCGeo);
    disposableMats.push(ringCMat);

    // 4. Holographic Laser Scan Plane (visible during active scan)
    const scanRingGeo = new THREE.TorusGeometry(1.62, 0.032, 12, 72);
    const scanRingMat = new THREE.MeshBasicMaterial({
      color: 0x2dd4bf,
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
      const mat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.8,
        metalness: 0.6,
        roughness: 0.2,
      });
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.65,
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
      color: 0x38bdf8,
      size: 0.045,
      transparent: true,
      opacity: 0.55,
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

    const targetCore = new THREE.Color();
    const targetWire = new THREE.Color();
    const targetRingA = new THREE.Color();
    const targetRingB = new THREE.Color();
    const targetNode = new THREE.Color();

    let frameId = 0;
    let elapsed = 0;
    let lastFrameTime = 0;
    const MIN_FRAME_MS = 22; // ~45 fps GPU-friendly cap

    const animate = (now: number) => {
      frameId = window.requestAnimationFrame(animate);
      if (document.hidden || pausedRef.current) return;
      if (now - lastFrameTime < MIN_FRAME_MS) return;
      lastFrameTime = now;

      const curState = stateRef.current;
      const pal = SHIELD_PALETTE[curState];
      const isScanning = curState === "scanning";
      const speedMult = isScanning ? 2.5 : curState === "critical" ? 1.45 : 1.0;

      elapsed += 0.016 * speedMult;

      targetCore.setHex(pal.core);
      targetWire.setHex(pal.wire);
      targetRingA.setHex(pal.ringA);
      targetRingB.setHex(pal.ringB);

      coreMat.emissive.lerp(targetCore, 0.07);
      accentLight.color.lerp(targetCore, 0.07);
      cageMat.color.lerp(targetWire, 0.07);
      ringAMat.color.lerp(targetRingA, 0.07);
      ringAMat.emissive.lerp(targetRingA, 0.07);
      ringBMat.color.lerp(targetRingB, 0.07);
      ringBMat.emissive.lerp(targetRingB, 0.07);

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

      // 6 Orbiting Health Domain Nodes
      const statuses = domainsRef.current;
      nodeGroup.rotation.y = elapsed * 0.3;
      for (let i = 0; i < domainNodes.length; i += 1) {
        const node = domainNodes[i];
        if (!node) continue;
        const st = statuses[i] ?? "idle";
        targetNode.setHex(NODE_STATUS_HEX[st]);
        node.mat.color.lerp(targetNode, 0.08);
        node.mat.emissive.lerp(targetNode, 0.08);
        node.haloMat.color.lerp(targetNode, 0.08);
        node.mesh.position.y = node.yOffset + Math.sin(elapsed * 1.8 + i) * 0.14;
        node.halo.position.y = node.mesh.position.y;
        node.mesh.rotation.y = elapsed * 1.2 + i;
      }

      dust.rotation.y = -elapsed * 0.06;

      fortressRig.rotation.x += (targetRotX - fortressRig.rotation.x) * 0.07;
      fortressRig.rotation.y += (targetRotY - fortressRig.rotation.y) * 0.07;

      renderer.render(scene, camera);
    };

    renderer.render(scene, camera);
    frameId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(frameId);
      host.removeEventListener("mousemove", handlePointerMove);
      host.removeEventListener("mouseleave", handlePointerLeave);
      window.removeEventListener("resize", handleResize);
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
    <div className="cyber-shield-stage relative h-72 w-full overflow-hidden rounded-xl border border-slate-800 bg-[radial-gradient(circle_at_50%_45%,#0f223d_0%,#070d19_65%,#040710_100%)] sm:h-80">
      {webglReady ? (
        <div ref={hostRef} className="h-full w-full cursor-grab active:cursor-grabbing" />
      ) : (
        <div className="flex h-full items-center justify-center p-6 text-center text-xs text-slate-400">
          Visualisasi WebGL 3D dinonaktifkan oleh browser. Audit keamanan tetap berjalan penuh.
        </div>
      )}

      {/* Top HUD Overlay */}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex items-center justify-between gap-2">
        <span
          className={`font-mono-data inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[10px] font-bold tracking-wider uppercase backdrop-blur-md ${pal.badgeClass}`}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-current" />
          {pal.label}
        </span>

        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          aria-pressed={paused}
          aria-label={paused ? "Aktifkan animasi perisai 3D" : "Jeda animasi perisai 3D"}
          className="pointer-events-auto inline-flex min-h-9 items-center rounded-md border border-slate-700/80 bg-[#060b16]/85 px-2.5 text-[10px] font-bold tracking-wider text-slate-200 uppercase backdrop-blur-md transition hover:border-teal-400 hover:text-white"
        >
          {paused ? "3D Jeda" : "Jeda 3D"}
        </button>
      </div>

      {/* Bottom Telemetry Bar */}
      <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#060b16]/80 px-3 py-2 backdrop-blur-md">
        <div className="min-w-0">
          <p className="font-mono-data truncate text-[11px] font-bold text-white">
            {hostname ? hostname : "GUARDIANS 3D OS Fortress"}
          </p>
          <p className="text-[10px] text-slate-400">
            6 Simpul Domain Keamanan &bull; Arahkan kursor untuk interaksi
          </p>
        </div>
        {typeof score === "number" ? (
          <span className="font-mono-data shrink-0 rounded bg-teal-950/90 px-2.5 py-1 text-xs font-black text-teal-300 tabular-nums">
            {score}/100
          </span>
        ) : (
          <span className="font-mono-data shrink-0 text-[10px] font-semibold text-teal-400 uppercase">
            READY
          </span>
        )}
      </div>
    </div>
  );
}
