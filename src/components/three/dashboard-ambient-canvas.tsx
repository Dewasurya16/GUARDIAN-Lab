"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { useTheme } from "@/components/theme/theme-provider";

/**
 * Lightweight architectural 3D WebGL backdrop for SOC Dashboard workspaces.
 * Adapts smoothly between Light Mode (Mineral Paper #F5F6F4) and Dark Mode (Raw Iron #141312).
 */
export function DashboardAmbientCanvas({ paused }: { paused: boolean }) {
  const { theme } = useTheme();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(paused);
  const [webglReady, setWebglReady] = useState(true);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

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

    const isDark = theme === "dark";
    const bgHex = isDark ? 0x141312 : 0xf5f6f4;
    const gridPrimaryHex = isDark ? 0xb24f3f : 0x1e4635;
    const gridSecondaryHex = isDark ? 0x33302c : 0xd3d9d3;
    const stoneHex = isDark ? 0x91877a : 0x4b544f;

    renderer.setPixelRatio(1);
    renderer.setSize(width, height);
    renderer.setClearColor(bgHex, 1);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";

    host.innerHTML = "";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.065);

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

    const grid = new THREE.GridHelper(54, 34, gridPrimaryHex, gridSecondaryHex);
    const gridMats = Array.isArray(grid.material) ? grid.material : [grid.material];
    for (const m of gridMats) {
      m.transparent = true;
      m.opacity = isDark ? 0.24 : 0.54;
      disposableMaterials.push(m);
    }
    disposableGeometries.push(grid.geometry);
    gridGroup.add(grid);

    // Distant Rotating Architectural Ring in Upper-Right Backdrop
    const ringRig = new THREE.Group();
    ringRig.position.set(4.8, 1.8, -6);
    scene.add(ringRig);

    const ringGeoA = new THREE.TorusGeometry(2.4, 0.01, 10, 96);
    const ringMatA = new THREE.MeshBasicMaterial({
      color: gridPrimaryHex,
      transparent: true,
      opacity: isDark ? 0.24 : 0.36,
    });
    const ringA = new THREE.Mesh(ringGeoA, ringMatA);
    ringA.rotation.x = Math.PI / 2.4;
    ringRig.add(ringA);
    disposableGeometries.push(ringGeoA);
    disposableMaterials.push(ringMatA);

    const ringGeoB = new THREE.TorusGeometry(1.7, 0.008, 10, 84);
    const ringMatB = new THREE.MeshBasicMaterial({
      color: stoneHex,
      transparent: true,
      opacity: isDark ? 0.22 : 0.36,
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
      color: stoneHex,
      size: 0.035,
      transparent: true,
      opacity: isDark ? 0.38 : 0.35,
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

    window.addEventListener("resize", handleResize);
    renderer.render(scene, camera);

    let frameId = 0;
    let elapsed = 0;
    let lastFrameTime = 0;
    // Background ambience only needs ~30 fps; the analyst workspace gets the GPU headroom.
    const MIN_FRAME_INTERVAL_MS = 33;

    const animate = (now: number) => {
      frameId = window.requestAnimationFrame(animate);
      if (document.hidden || pausedRef.current) {
        return;
      }
      if (now - lastFrameTime < MIN_FRAME_INTERVAL_MS) {
        return;
      }
      lastFrameTime = now;

      elapsed += 0.016;
      gridGroup.position.z = ((elapsed * 1.4) % 16) - 10;
      ringA.rotation.z = elapsed * 0.25;
      ringB.rotation.x = -elapsed * 0.22;
      ringRig.rotation.y = elapsed * 0.14;
      pts.rotation.y = elapsed * 0.025;

      renderer.render(scene, camera);
    };

    frameId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener("resize", handleResize);
      for (const geo of disposableGeometries) geo.dispose();
      for (const mat of disposableMaterials) mat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, [theme]);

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
