"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import * as THREE from "three";
import {
  THEME_SNAP_EVENT,
  useTheme,
  type GuardiansTheme,
} from "@/components/theme/theme-provider";
import {
  clampPointerParallax,
  computeSmoothBlendFactor,
  createOrbitalModuleNodes,
} from "@/components/three/scene-math";

interface CyberShieldCanvasProps {
  heightClassName?: string;
  compact?: boolean;
  caption?: string;
  className?: string;
}

export function CyberShieldCanvas({
  heightClassName = "h-[360px] sm:h-[430px]",
  compact = false,
  caption,
  className = "",
}: CyberShieldCanvasProps) {
  const { theme } = useTheme();
  const themeRef = useRef<GuardiansTheme>(theme);
  const themeBlendUntilRef = useRef(0);
  const resolvedCaption =
    caption ??
    (theme === "dark"
      ? "Inti Terracotta: Zona Privat Ollama Lokal | Cincin: Guard RFC1918 & RLS | Satelit: 4 Modul Sensor"
      : "Inti Deep Forest: Zona Privat Ollama Lokal | Cincin: Guard RFC1918 & RLS | Satelit: 4 Modul Sensor");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pointerTargetRef = useRef<{ rotX: number; rotY: number }>({
    rotX: 0,
    rotY: 0,
  });
  const pausedRef = useRef(false);

  const [paused, setPaused] = useState(false);
  const [webglSupported, setWebglSupported] = useState(true);

  useEffect(() => {
    themeRef.current = theme;
    if (typeof performance !== "undefined") {
      themeBlendUntilRef.current = performance.now() + 420;
    }
  }, [theme]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduced) {
        setPaused(true);
        pausedRef.current = true;
      }
    }
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglSupported(false);
      return;
    }

    const width = container.clientWidth || 480;
    const height = container.clientHeight || 360;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    renderer.setSize(width, height);
    container.innerHTML = "";
    // Absolute so the canvas pixel size never dictates the stretched grid row height.
    renderer.domElement.style.position = "absolute";
    renderer.domElement.style.inset = "0";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      42,
      width / Math.max(height, 1),
      0.1,
      100,
    );
    camera.position.set(0, 0.25, compact ? 6.6 : 6.1);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    const disposableGeometries: THREE.BufferGeometry[] = [];
    const disposableMaterials: THREE.Material[] = [];

    const isDark = themeRef.current === "dark";
    const terracottaHex = isDark ? 0xb24f3f : 0x1e4635;
    const stoneHex = isDark ? 0x91877a : 0x5f6662;
    const ochreHex = isDark ? 0xdab478 : 0x6e4e10;

    // 1. Inner Sovereign Core (Local Ollama Vault)
    const coreSolidGeo = new THREE.IcosahedronGeometry(0.82, 1);
    const coreSolidMat = new THREE.MeshBasicMaterial({
      color: terracottaHex,
      transparent: true,
      opacity: 0.16,
    });
    const coreSolidMesh = new THREE.Mesh(coreSolidGeo, coreSolidMat);
    rootGroup.add(coreSolidMesh);
    disposableGeometries.push(coreSolidGeo);
    disposableMaterials.push(coreSolidMat);

    const coreWireGeo = new THREE.IcosahedronGeometry(1.12, 1);
    const coreWireMat = new THREE.MeshBasicMaterial({
      color: terracottaHex,
      wireframe: true,
      transparent: true,
      opacity: 0.85,
    });
    const coreWireMesh = new THREE.Mesh(coreWireGeo, coreWireMat);
    rootGroup.add(coreWireMesh);
    disposableGeometries.push(coreWireGeo);
    disposableMaterials.push(coreWireMat);

    // 2. Dual Containment Rings (RFC1918 + RLS Perimeter)
    const primaryRingGeo = new THREE.TorusGeometry(1.78, 0.014, 12, 96);
    const primaryRingMat = new THREE.MeshBasicMaterial({
      color: stoneHex,
      transparent: true,
      opacity: 0.72,
    });
    const primaryRing = new THREE.Mesh(primaryRingGeo, primaryRingMat);
    primaryRing.rotation.x = Math.PI / 2.6;
    rootGroup.add(primaryRing);
    disposableGeometries.push(primaryRingGeo);
    disposableMaterials.push(primaryRingMat);

    const secondaryRingGeo = new THREE.TorusGeometry(2.15, 0.012, 12, 96);
    const secondaryRingMat = new THREE.MeshBasicMaterial({
      color: ochreHex,
      transparent: true,
      opacity: 0.45,
    });
    const secondaryRing = new THREE.Mesh(secondaryRingGeo, secondaryRingMat);
    secondaryRing.rotation.x = -Math.PI / 3.1;
    secondaryRing.rotation.y = Math.PI / 5;
    rootGroup.add(secondaryRing);
    disposableGeometries.push(secondaryRingGeo);
    disposableMaterials.push(secondaryRingMat);

    // 3. 4 Security Module Satellite Nodes & Beams
    const orbitGroup = new THREE.Group();
    rootGroup.add(orbitGroup);

    const nodes = createOrbitalModuleNodes(2.35);
    const satelliteHalos: THREE.Mesh[] = [];
    const themedSatelliteMats: Array<{
      baseHex: number;
      nodeMat: THREE.MeshBasicMaterial;
      haloMat: THREE.MeshBasicMaterial;
      beamMat: THREE.LineBasicMaterial;
    }> = [];

    for (const node of nodes) {
      const [nx, ny, nz] = node.position;
      const nodeColor = !isDark && node.colorHex === 0x9e3d2f ? 0x1e4635 : node.colorHex;

      const nodeGeo = new THREE.OctahedronGeometry(0.13, 0);
      const nodeMat = new THREE.MeshBasicMaterial({ color: nodeColor });
      const nodeMesh = new THREE.Mesh(nodeGeo, nodeMat);
      nodeMesh.position.set(nx, ny, nz);
      orbitGroup.add(nodeMesh);
      disposableGeometries.push(nodeGeo);
      disposableMaterials.push(nodeMat);

      const haloGeo = new THREE.RingGeometry(0.19, 0.24, 24);
      const haloMat = new THREE.MeshBasicMaterial({
        color: nodeColor,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.55,
      });
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.position.set(nx, ny, nz);
      haloMesh.lookAt(0, 0, 0);
      orbitGroup.add(haloMesh);
      satelliteHalos.push(haloMesh);
      disposableGeometries.push(haloGeo);
      disposableMaterials.push(haloMat);

      const beamPoints = [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(nx, ny, nz),
      ];
      const beamGeo = new THREE.BufferGeometry().setFromPoints(beamPoints);
      const beamMat = new THREE.LineBasicMaterial({
        color: nodeColor,
        transparent: true,
        opacity: 0.32,
      });
      const beamLine = new THREE.Line(beamGeo, beamMat);
      orbitGroup.add(beamLine);
      disposableGeometries.push(beamGeo);
      disposableMaterials.push(beamMat);
      themedSatelliteMats.push({
        baseHex: node.colorHex,
        nodeMat,
        haloMat,
        beamMat,
      });
    }

    // 4. Subtle Tactical Spatial Field
    const particleCount = compact ? 70 : 120;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i += 1) {
      const angle = i * 2.39996;
      const r = 2.8 + (i % 9) * 0.22;
      positions[i * 3] = Math.cos(angle) * r;
      positions[i * 3 + 1] = (((i * 17) % 20) / 10 - 1) * 1.9;
      positions[i * 3 + 2] = Math.sin(angle) * r;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const dustMat = new THREE.PointsMaterial({
      color: stoneHex,
      size: 0.032,
      transparent: true,
      opacity: 0.55,
    });
    const dustPoints = new THREE.Points(dustGeo, dustMat);
    rootGroup.add(dustPoints);
    disposableGeometries.push(dustGeo);
    disposableMaterials.push(dustMat);

    // Render one initial crisp frame immediately
    renderer.render(scene, camera);

    const targetTerracotta = new THREE.Color();
    const targetStone = new THREE.Color();
    const targetOchre = new THREE.Color();
    const targetSat = new THREE.Color();

    const blendShieldTheme = (blend: number) => {
      const darkNow = themeRef.current === "dark";
      targetTerracotta.setHex(darkNow ? 0xb24f3f : 0x1e4635);
      targetStone.setHex(darkNow ? 0x91877a : 0x5f6662);
      targetOchre.setHex(darkNow ? 0xdab478 : 0x6e4e10);

      coreSolidMat.color.lerp(targetTerracotta, blend);
      coreWireMat.color.lerp(targetTerracotta, blend);
      primaryRingMat.color.lerp(targetStone, blend);
      secondaryRingMat.color.lerp(targetOchre, blend);
      dustMat.color.lerp(targetStone, blend);

      for (const sat of themedSatelliteMats) {
        targetSat.setHex(!darkNow && sat.baseHex === 0x9e3d2f ? 0x1e4635 : sat.baseHex);
        sat.nodeMat.color.lerp(targetSat, blend);
        sat.haloMat.color.lerp(targetSat, blend);
        sat.beamMat.color.lerp(targetSat, blend);
      }
    };

    const handleThemeSnap = (event: Event) => {
      const nextTheme = (event as CustomEvent<{ theme?: GuardiansTheme }>).detail?.theme;
      if (nextTheme !== "dark" && nextTheme !== "light") return;
      themeRef.current = nextTheme;
      blendShieldTheme(1);
      renderer.render(scene, camera);
    };
    window.addEventListener(THEME_SNAP_EVENT, handleThemeSnap);

    let frameId = 0;
    let clockTime = 0;
    let lastTime = 0;

    const animate = (now: number) => {
      frameId = window.requestAnimationFrame(animate);
      if (document.hidden) return;
      const blendingTheme = now < themeBlendUntilRef.current;
      if (pausedRef.current && !blendingTheme) {
        lastTime = now;
        return;
      }

      const deltaMs = lastTime > 0 ? now - lastTime : 16;
      lastTime = now;
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const blend = reducedMotion ? 1 : computeSmoothBlendFactor(deltaMs, 14);
      blendShieldTheme(blend);

      if (!pausedRef.current) {
        clockTime += 0.012;

        coreWireMesh.rotation.y = clockTime * 0.55;
        coreWireMesh.rotation.x = clockTime * 0.25;
        coreSolidMesh.scale.setScalar(1 + Math.sin(clockTime * 2.2) * 0.04);

        primaryRing.rotation.z = clockTime * 0.4;
        secondaryRing.rotation.z = -clockTime * 0.32;
        orbitGroup.rotation.y = clockTime * 0.28;
        dustPoints.rotation.y = -clockTime * 0.08;

        for (let i = 0; i < satelliteHalos.length; i += 1) {
          const halo = satelliteHalos[i];
          if (halo) {
            const pulse = 1 + Math.sin(clockTime * 3 + i * 1.5) * 0.14;
            halo.scale.setScalar(pulse);
          }
        }

        rootGroup.rotation.x +=
          (pointerTargetRef.current.rotX - rootGroup.rotation.x) * 0.08;
        rootGroup.rotation.y +=
          (pointerTargetRef.current.rotY - rootGroup.rotation.y) * 0.08;
      }

      renderer.render(scene, camera);
    };

    frameId = window.requestAnimationFrame(animate);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextWidth = Math.max(entry.contentRect.width, 1);
      const nextHeight = Math.max(entry.contentRect.height, 1);
      camera.aspect = nextWidth / nextHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(nextWidth, nextHeight);
      renderer.render(scene, camera);
    });
    resizeObserver.observe(container);

    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener(THEME_SNAP_EVENT, handleThemeSnap);
      resizeObserver.disconnect();
      for (const geo of disposableGeometries) geo.dispose();
      for (const mat of disposableMaterials) mat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [compact]);

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    pointerTargetRef.current = clampPointerParallax(nx, ny, 0.32);
  }

  function handlePointerLeave() {
    pointerTargetRef.current = { rotX: 0, rotY: 0 };
  }

  return (
    <div
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`relative flex flex-col overflow-hidden rounded-lg border border-hairline bg-surface ${className}`}
    >
      {/* Top HUD Bar */}
      <div className="flex items-center justify-between border-b border-hairline bg-surface px-3.5 py-2">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="inline-block h-2 w-2 rounded-full bg-terracotta"
          />
          <span className="font-mono-data text-[11px] font-semibold tracking-[0.14em] text-stone uppercase">
            Sovereign 3D Perimeter
          </span>
        </div>

        <button
          type="button"
          onClick={() => setPaused((prev) => !prev)}
          aria-pressed={paused}
          className="inline-flex min-h-11 items-center rounded-md border border-hairline bg-canvas px-3 text-xs font-semibold text-ink transition hover:border-terracotta hover:bg-tag"
        >
          {paused ? "Putar 3D" : "Jeda 3D"}
        </button>
      </div>

      {webglSupported ? (
        <div
          ref={containerRef}
          aria-label="Visualisasi 3D arsitektur keamanan hybrid GUARDIANS"
          role="img"
          className={`cyber-shield-stage relative w-full overflow-hidden cursor-grab active:cursor-grabbing ${heightClassName}`}
        />
      ) : (
        <div
          className={`flex items-center justify-center p-6 text-center text-xs text-stone ${heightClassName}`}
        >
          Perangkat ini menonaktifkan akselerasi WebGL; mode tampilan 2D tetap berjalan penuh.
        </div>
      )}

      {/* Bottom Legend */}
      <div className="border-t border-hairline bg-surface px-3.5 py-2 text-[11px] leading-relaxed text-stone">
        {resolvedCaption}
      </div>
    </div>
  );
}
