"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import {
  THEME_SNAP_EVENT,
  useTheme,
  type GuardiansTheme,
} from "@/components/theme/theme-provider";
import { computeSmoothBlendFactor } from "@/components/three/scene-math";

interface AmbientThemeSpec {
  bg: THREE.Color;
  gridPrimary: THREE.Color;
  gridSecondary: THREE.Color;
  stone: THREE.Color;
  gridOpacity: number;
  ringAOpacity: number;
  ringBOpacity: number;
  ptsOpacity: number;
}

function buildAmbientSpec(mode: GuardiansTheme): AmbientThemeSpec {
  const isDark = mode === "dark";
  return {
    bg: new THREE.Color(isDark ? 0x141312 : 0xf5f6f4),
    gridPrimary: new THREE.Color(isDark ? 0xb24f3f : 0x1e4635),
    gridSecondary: new THREE.Color(isDark ? 0x33302c : 0xd3d9d3),
    stone: new THREE.Color(isDark ? 0x91877a : 0x4b544f),
    gridOpacity: isDark ? 0.24 : 0.54,
    ringAOpacity: isDark ? 0.24 : 0.36,
    ringBOpacity: isDark ? 0.22 : 0.36,
    ptsOpacity: isDark ? 0.38 : 0.35,
  };
}

function createAmbientGrid(
  size: number,
  divisions: number,
  primaryMat: THREE.LineBasicMaterial,
  secondaryMat: THREE.LineBasicMaterial,
): { group: THREE.Group; geometries: THREE.BufferGeometry[] } {
  const half = size / 2;
  const step = size / divisions;
  const centerIdx = Math.round(divisions / 2);
  const primaryVerts: number[] = [];
  const secondaryVerts: number[] = [];

  for (let i = 0; i <= divisions; i += 1) {
    const k = -half + i * step;
    const target = i === centerIdx ? primaryVerts : secondaryVerts;
    target.push(-half, 0, k, half, 0, k);
    target.push(k, 0, -half, k, 0, half);
  }

  const primaryGeo = new THREE.BufferGeometry();
  primaryGeo.setAttribute("position", new THREE.Float32BufferAttribute(primaryVerts, 3));
  const secondaryGeo = new THREE.BufferGeometry();
  secondaryGeo.setAttribute("position", new THREE.Float32BufferAttribute(secondaryVerts, 3));

  const group = new THREE.Group();
  group.add(new THREE.LineSegments(secondaryGeo, secondaryMat));
  group.add(new THREE.LineSegments(primaryGeo, primaryMat));
  return { group, geometries: [primaryGeo, secondaryGeo] };
}

/**
 * Lightweight architectural 3D WebGL backdrop for SOC Dashboard workspaces.
 * Interpolates smoothly in real time between Light Mode (#F5F6F4) and Dark Mode (#141312)
 * without tearing down WebGL context.
 */
export function DashboardAmbientCanvas({ paused }: { paused: boolean }) {
  const { theme } = useTheme();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const themeRef = useRef<GuardiansTheme>(theme);
  const themeBlendUntilRef = useRef(0);
  const pausedRef = useRef(paused);
  const [webglReady, setWebglReady] = useState(true);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    themeRef.current = theme;
    if (typeof performance !== "undefined") {
      themeBlendUntilRef.current = performance.now() + 420;
    }
  }, [theme]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: false,
        powerPreference: "low-power",
      });
    } catch {
      setWebglReady(false);
      return;
    }

    const width = window.innerWidth || 1280;
    const height = window.innerHeight || 800;

    const specs: Record<GuardiansTheme, AmbientThemeSpec> = {
      dark: buildAmbientSpec("dark"),
      light: buildAmbientSpec("light"),
    };
    const initSpec = specs[themeRef.current];
    const currentBg = initSpec.bg.clone();

    renderer.setPixelRatio(1);
    renderer.setSize(width, height);
    renderer.setClearColor(currentBg, 1);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";

    host.innerHTML = "";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = currentBg;
    const fog = new THREE.FogExp2(currentBg.getHex(), 0.065);
    scene.fog = fog;

    const camera = new THREE.PerspectiveCamera(
      45,
      width / Math.max(height, 1),
      0.1,
      90,
    );
    camera.position.set(0, 1.4, 8.5);
    camera.lookAt(0, -0.4, -4);

    const disposableGeometries: THREE.BufferGeometry[] = [];
    const disposableMaterials: THREE.Material[] = [];

    // Subtle Moving Horizon Grid
    const gridGroup = new THREE.Group();
    gridGroup.position.set(0, -3.4, -6);
    scene.add(gridGroup);

    const gridPrimaryMat = new THREE.LineBasicMaterial({
      color: initSpec.gridPrimary,
      transparent: true,
      opacity: initSpec.gridOpacity,
    });
    const gridSecondaryMat = new THREE.LineBasicMaterial({
      color: initSpec.gridSecondary,
      transparent: true,
      opacity: initSpec.gridOpacity,
    });
    disposableMaterials.push(gridPrimaryMat, gridSecondaryMat);

    const grid = createAmbientGrid(54, 34, gridPrimaryMat, gridSecondaryMat);
    disposableGeometries.push(...grid.geometries);
    gridGroup.add(grid.group);

    // Distant Rotating Architectural Ring in Upper-Right Backdrop
    const ringRig = new THREE.Group();
    ringRig.position.set(4.8, 1.8, -6);
    scene.add(ringRig);

    const ringGeoA = new THREE.TorusGeometry(2.4, 0.01, 10, 96);
    const ringMatA = new THREE.MeshBasicMaterial({
      color: initSpec.gridPrimary,
      transparent: true,
      opacity: initSpec.ringAOpacity,
    });
    const ringA = new THREE.Mesh(ringGeoA, ringMatA);
    ringA.rotation.x = Math.PI / 2.4;
    ringRig.add(ringA);
    disposableGeometries.push(ringGeoA);
    disposableMaterials.push(ringMatA);

    const ringGeoB = new THREE.TorusGeometry(1.7, 0.008, 10, 84);
    const ringMatB = new THREE.MeshBasicMaterial({
      color: initSpec.stone,
      transparent: true,
      opacity: initSpec.ringBOpacity,
    });
    const ringB = new THREE.Mesh(ringGeoB, ringMatB);
    ringB.rotation.y = Math.PI / 3;
    ringRig.add(ringB);
    disposableGeometries.push(ringGeoB);
    disposableMaterials.push(ringMatB);

    // Subtle Telemetry Particles
    const count = 130;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const angle = i * 2.39996;
      const r = 4 + (i % 12) * 0.9;
      positions[i * 3] = Math.cos(angle) * r;
      positions[i * 3 + 1] = (((i * 23) % 100) / 50 - 1) * 5;
      positions[i * 3 + 2] = -((i * 17) % 28) - 2;
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const ptsMat = new THREE.PointsMaterial({
      color: initSpec.stone,
      size: 0.035,
      transparent: true,
      opacity: initSpec.ptsOpacity,
    });
    const pts = new THREE.Points(ptsGeo, ptsMat);
    scene.add(pts);
    disposableGeometries.push(ptsGeo);
    disposableMaterials.push(ptsMat);

    const handleResize = () => {
      const w = window.innerWidth || 1280;
      const h = window.innerHeight || 800;
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.render(scene, camera);
    };

    const blendTheme = (blend: number) => {
      const target = specs[themeRef.current];
      currentBg.lerp(target.bg, blend);
      fog.color.copy(currentBg);
      renderer.setClearColor(currentBg, 1);

      gridPrimaryMat.color.lerp(target.gridPrimary, blend);
      gridSecondaryMat.color.lerp(target.gridSecondary, blend);
      gridPrimaryMat.opacity += (target.gridOpacity - gridPrimaryMat.opacity) * blend;
      gridSecondaryMat.opacity += (target.gridOpacity - gridSecondaryMat.opacity) * blend;

      ringMatA.color.lerp(target.gridPrimary, blend);
      ringMatA.opacity += (target.ringAOpacity - ringMatA.opacity) * blend;
      ringMatB.color.lerp(target.stone, blend);
      ringMatB.opacity += (target.ringBOpacity - ringMatB.opacity) * blend;

      ptsMat.color.lerp(target.stone, blend);
      ptsMat.opacity += (target.ptsOpacity - ptsMat.opacity) * blend;
    };

    const handleThemeSnap = (event: Event) => {
      const nextTheme = (event as CustomEvent<{ theme?: GuardiansTheme }>).detail?.theme;
      if (nextTheme !== "dark" && nextTheme !== "light") return;
      themeRef.current = nextTheme;
      blendTheme(1);
      renderer.render(scene, camera);
    };

    window.addEventListener("resize", handleResize);
    window.addEventListener(THEME_SNAP_EVENT, handleThemeSnap);
    renderer.render(scene, camera);

    let frameId = 0;
    let elapsed = 0;
    let lastFrameTime = 0;
    // Background ambience only needs ~30 fps; the analyst workspace gets the GPU headroom.
    const MIN_FRAME_INTERVAL_MS = 33;

    const animate = (now: number) => {
      frameId = window.requestAnimationFrame(animate);
      if (document.hidden) {
        return;
      }
      const blendingTheme = now < themeBlendUntilRef.current;
      if (pausedRef.current && !blendingTheme) {
        lastFrameTime = now;
        return;
      }
      if (now - lastFrameTime < MIN_FRAME_INTERVAL_MS) {
        return;
      }
      const deltaMs = lastFrameTime > 0 ? now - lastFrameTime : 33;
      lastFrameTime = now;

      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const blend = reducedMotion ? 1 : computeSmoothBlendFactor(deltaMs, 14);
      blendTheme(blend);

      if (!pausedRef.current) {
        elapsed += 0.016;
        gridGroup.position.z = ((elapsed * 1.4) % 16) - 10;
        ringA.rotation.z = elapsed * 0.25;
        ringB.rotation.x = -elapsed * 0.22;
        ringRig.rotation.y = elapsed * 0.14;
        pts.rotation.y = elapsed * 0.025;
      }

      renderer.render(scene, camera);
    };

    frameId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener(THEME_SNAP_EVENT, handleThemeSnap);
      for (const geo of disposableGeometries) geo.dispose();
      for (const mat of disposableMaterials) mat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (!webglReady) {
    return (
      <div
        aria-hidden="true"
        className="tactical-grid-bg pointer-events-none fixed inset-0 z-0"
      />
    );
  }

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 bg-canvas"
    />
  );
}
