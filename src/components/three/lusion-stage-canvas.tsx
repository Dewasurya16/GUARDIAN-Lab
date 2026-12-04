"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { useTheme } from "@/components/theme/theme-provider";
import { clampPointerParallax } from "@/components/three/scene-math";

interface LusionStageCanvasProps {
  paused: boolean;
  accentHex: string;
  pulseSignal: number;
}

interface PacketTrack {
  curve: THREE.QuadraticBezierCurve3;
  mesh: THREE.Mesh;
  progress: number;
  speed: number;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  active: boolean;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(edge1 - edge0, 0.0001));
  return t * t * (3 - 2 * t);
}

export function LusionStageCanvas({
  paused,
  accentHex,
  pulseSignal,
}: LusionStageCanvasProps) {
  const { theme } = useTheme();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(paused);
  const accentColorRef = useRef(new THREE.Color(accentHex));
  const triggerShockwaveRef = useRef<(() => void) | null>(null);
  const [webglReady, setWebglReady] = useState(true);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    try {
      const resolvedHex =
        theme === "light" && accentHex.toLowerCase() === "#9e3d2f"
          ? "#1e4635"
          : theme === "light" && accentHex.toLowerCase() === "#6b6359"
            ? "#5f6662"
            : accentHex;
      accentColorRef.current = new THREE.Color(resolvedHex);
    } catch {
      accentColorRef.current = new THREE.Color(theme === "dark" ? "#9e3d2f" : "#1e4635");
    }
  }, [accentHex, theme]);

  useEffect(() => {
    if (pulseSignal > 0) {
      triggerShockwaveRef.current?.();
    }
  }, [pulseSignal]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    // Full-screen WebGL at DPR 2 + MSAA is the main GPU cost on laptops; cap it.
    const devicePixelRatio = window.devicePixelRatio || 1;
    const cappedPixelRatio = Math.min(devicePixelRatio, 1.25);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: devicePixelRatio < 1.25,
        alpha: false,
        powerPreference: "default",
      });
    } catch {
      setWebglReady(false);
      return;
    }

    const width = window.innerWidth || 1280;
    const height = window.innerHeight || 800;

    const isDark = theme === "dark";
    const bgHex = isDark ? 0x141312 : 0xf5f6f4;
    const terracottaHex = isDark ? 0xb24f3f : 0x1e4635;
    const accentLightHex = isDark ? 0xb24f3f : 0x3a946e;
    const stoneHex = isDark ? 0x91877a : 0x454d48;
    const hairlineHex = isDark ? 0x33302c : 0xd0d6d0;
    const ochreHex = isDark ? 0xdab478 : 0x7c5c19;
    const coreBaseHex = isDark ? 0x201e1c : 0x1e4635;

    renderer.setPixelRatio(cappedPixelRatio);
    renderer.setSize(width, height);
    renderer.setClearColor(bgHex, 1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isDark ? 1.05 : 1.0;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";

    host.innerHTML = "";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.046);

    const camera = new THREE.PerspectiveCamera(
      44,
      width / Math.max(height, 1),
      0.1,
      140,
    );
    camera.position.set(0, 0.35, 7.8);

    const disposableGeometries: THREE.BufferGeometry[] = [];
    const disposableMaterials: THREE.Material[] = [];

    // Calm Architectural Studio Lighting Rig (Dark: warm iron/clay, Light: sculpted forest jade ceramic)
    const ambientLight = new THREE.AmbientLight(
      isDark ? 0x6b6359 : 0xdbe7df,
      isDark ? 0.9 : 0.72,
    );
    scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(
      isDark ? 0xebe6dc : 0xeef5f0,
      isDark ? 0x141312 : 0x153326,
      isDark ? 1.0 : 0.78,
    );
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(
      isDark ? 0xfaf9f6 : 0xf7faf8,
      isDark ? 1.8 : 1.35,
    );
    keyLight.position.set(6, 8, 7);
    scene.add(keyLight);

    const accentPoint = new THREE.PointLight(accentLightHex, isDark ? 34 : 44, 30);
    accentPoint.position.set(4.5, 2.6, 5.0);
    scene.add(accentPoint);

    const rimCyan = new THREE.PointLight(isDark ? stoneHex : 0x22543e, isDark ? 20 : 28, 28);
    rimCyan.position.set(-4.5, -2.5, 4.0);
    scene.add(rimCyan);

    const rimAmber = new THREE.PointLight(ochreHex, isDark ? 16 : 18, 24);
    rimAmber.position.set(2.0, -3.2, 3.0);
    scene.add(rimAmber);

    // =========================================================================
    // 1. ARCHITECTURAL HORIZON DRAFTING GRID
    // =========================================================================
    const gridGroup = new THREE.Group();
    gridGroup.position.set(0, -3.15, -4);
    scene.add(gridGroup);

    const gridA = new THREE.GridHelper(52, 38, terracottaHex, hairlineHex);
    const gridB = new THREE.GridHelper(52, 38, terracottaHex, hairlineHex);
    gridB.position.z = -52;
    gridGroup.add(gridA, gridB);

    const gridMaterials = [
      ...(Array.isArray(gridA.material) ? gridA.material : [gridA.material]),
      ...(Array.isArray(gridB.material) ? gridB.material : [gridB.material]),
    ];
    for (const mat of gridMaterials) {
      mat.transparent = true;
      mat.opacity = isDark ? 0.25 : 0.56;
      disposableMaterials.push(mat);
    }
    disposableGeometries.push(gridA.geometry, gridB.geometry);

    // =========================================================================
    // 2. OCTAGONAL ARCHITECTURAL TUNNEL RINGS
    // =========================================================================
    const tunnelGroup = new THREE.Group();
    scene.add(tunnelGroup);

    const tunnelPortalGeo = new THREE.TorusGeometry(4.4, 0.016, 6, 8);
    disposableGeometries.push(tunnelPortalGeo);

    const tunnelPortals: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; baseZ: number }> = [];
    for (let i = 0; i < 18; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? terracottaHex : i % 3 === 1 ? stoneHex : hairlineHex,
        transparent: true,
        opacity: 0,
      });
      disposableMaterials.push(mat);
      const mesh = new THREE.Mesh(tunnelPortalGeo, mat);
      const baseZ = -i * 3.4 - 6;
      mesh.position.z = baseZ;
      mesh.rotation.z = i * 0.22;
      tunnelGroup.add(mesh);
      tunnelPortals.push({ mesh, mat, baseZ });
    }

    // =========================================================================
    // 3. TACTILE MINERAL CORE + ARCHITECTURAL GYRO CAGE
    // =========================================================================
    const reactorRig = new THREE.Group();
    const isDesktop = width >= 1024;
    reactorRig.position.set(isDesktop ? 2.25 : 0, isDesktop ? 0.1 : -1.15, 0);
    scene.add(reactorRig);

    const fluidGeo = new THREE.IcosahedronGeometry(1.04, 4);
    const posAttr = fluidGeo.attributes.position as THREE.BufferAttribute;
    const baseFluidPositions = new Float32Array(posAttr.array.length);
    baseFluidPositions.set(posAttr.array);

    const fluidMat = new THREE.MeshPhysicalMaterial({
      color: coreBaseHex,
      emissive: isDark ? terracottaHex : 0x184d32,
      emissiveIntensity: isDark ? 0.16 : 0.24,
      metalness: isDark ? 0.35 : 0.18,
      roughness: isDark ? 0.65 : 0.46,
      clearcoat: isDark ? 0.15 : 0.34,
      clearcoatRoughness: isDark ? 0.55 : 0.36,
    });
    const fluidMesh = new THREE.Mesh(fluidGeo, fluidMat);
    reactorRig.add(fluidMesh);
    disposableGeometries.push(fluidGeo);
    disposableMaterials.push(fluidMat);

    const cageGeo = new THREE.IcosahedronGeometry(1.48, 1);
    const cageEdgesGeo = new THREE.EdgesGeometry(cageGeo);
    const cageEdgesMat = new THREE.LineBasicMaterial({
      color: terracottaHex,
      transparent: true,
      opacity: isDark ? 0.58 : 0.82,
    });
    const cageMesh = new THREE.LineSegments(cageEdgesGeo, cageEdgesMat);
    reactorRig.add(cageMesh);
    disposableGeometries.push(cageGeo, cageEdgesGeo);
    disposableMaterials.push(cageEdgesMat);

    const gyroRing1Geo = new THREE.TorusGeometry(1.92, 0.016, 16, 128);
    const gyroRing1Mat = new THREE.MeshStandardMaterial({
      color: stoneHex,
      emissive: stoneHex,
      emissiveIntensity: 0.12,
      metalness: 0.45,
      roughness: 0.55,
    });
    const gyroRing1 = new THREE.Mesh(gyroRing1Geo, gyroRing1Mat);
    reactorRig.add(gyroRing1);
    disposableGeometries.push(gyroRing1Geo);
    disposableMaterials.push(gyroRing1Mat);

    const gyroRing2Geo = new THREE.TorusGeometry(2.26, 0.014, 16, 128);
    const gyroRing2Mat = new THREE.MeshStandardMaterial({
      color: terracottaHex,
      emissive: terracottaHex,
      emissiveIntensity: 0.18,
      metalness: 0.45,
      roughness: 0.5,
    });
    const gyroRing2 = new THREE.Mesh(gyroRing2Geo, gyroRing2Mat);
    gyroRing2.rotation.x = Math.PI / 2.2;
    reactorRig.add(gyroRing2);
    disposableGeometries.push(gyroRing2Geo);
    disposableMaterials.push(gyroRing2Mat);

    const gyroRing3Geo = new THREE.TorusGeometry(2.62, 0.01, 12, 128);
    const gyroRing3Mat = new THREE.MeshStandardMaterial({
      color: ochreHex,
      emissive: ochreHex,
      emissiveIntensity: 0.12,
      metalness: 0.4,
      roughness: 0.6,
    });
    const gyroRing3 = new THREE.Mesh(gyroRing3Geo, gyroRing3Mat);
    gyroRing3.rotation.y = Math.PI / 3;
    reactorRig.add(gyroRing3);
    disposableGeometries.push(gyroRing3Geo);
    disposableMaterials.push(gyroRing3Mat);

    // =========================================================================
    // 4. 4 SATELLITES + CURVED BEZIER ARCS + DATA PACKETS
    // =========================================================================
    const orbitalGroup = new THREE.Group();
    reactorRig.add(orbitalGroup);

    const satellitePositions: Array<{ pos: THREE.Vector3; color: number }> = [
      { pos: new THREE.Vector3(2.45, 0.95, 0.7), color: terracottaHex },
      { pos: new THREE.Vector3(-2.15, 1.15, 1.05), color: ochreHex },
      { pos: new THREE.Vector3(1.85, -1.35, -1.2), color: stoneHex },
      { pos: new THREE.Vector3(-2.35, -0.95, -0.85), color: isDark ? 0x98bd9f : 0x2a5639 },
    ];

    const satCoreGeo = new THREE.OctahedronGeometry(0.14, 0);
    const satHaloGeo = new THREE.TorusGeometry(0.24, 0.012, 10, 32);
    const packetGeo = new THREE.SphereGeometry(0.046, 10, 10);
    disposableGeometries.push(satCoreGeo, satHaloGeo, packetGeo);

    const packetTracks: PacketTrack[] = [];
    const satHalos: THREE.Mesh[] = [];

    for (let s = 0; s < satellitePositions.length; s += 1) {
      const spec = satellitePositions[s];
      if (!spec) continue;

      const satMat = new THREE.MeshStandardMaterial({
        color: spec.color,
        emissive: spec.color,
        emissiveIntensity: 0.72,
        metalness: 0.7,
        roughness: 0.2,
      });
      const satMesh = new THREE.Mesh(satCoreGeo, satMat);
      satMesh.position.copy(spec.pos);
      orbitalGroup.add(satMesh);
      disposableMaterials.push(satMat);

      const haloMat = new THREE.MeshBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: 0.7,
      });
      const haloMesh = new THREE.Mesh(satHaloGeo, haloMat);
      haloMesh.position.copy(spec.pos);
      haloMesh.lookAt(0, 0, 0);
      orbitalGroup.add(haloMesh);
      satHalos.push(haloMesh);
      disposableMaterials.push(haloMat);

      const controlPoint = spec.pos
        .clone()
        .multiplyScalar(0.55)
        .add(new THREE.Vector3(0, s % 2 === 0 ? 1.05 : -1.05, 0.8));
      const curve = new THREE.QuadraticBezierCurve3(
        spec.pos.clone(),
        controlPoint,
        new THREE.Vector3(0, 0, 0),
      );

      const curvePoints = curve.getPoints(36);
      const curveGeo = new THREE.BufferGeometry().setFromPoints(curvePoints);
      const curveMat = new THREE.LineBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: 0.34,
      });
      const curveLine = new THREE.Line(curveGeo, curveMat);
      orbitalGroup.add(curveLine);
      disposableGeometries.push(curveGeo);
      disposableMaterials.push(curveMat);

      for (let p = 0; p < 6; p += 1) {
        const pMat = new THREE.MeshBasicMaterial({ color: spec.color });
        disposableMaterials.push(pMat);
        const pMesh = new THREE.Mesh(packetGeo, pMat);
        orbitalGroup.add(pMesh);
        packetTracks.push({
          curve,
          mesh: pMesh,
          progress: p / 6,
          speed: 0.0058 + (s % 2) * 0.0018,
        });
      }
    }

    // =========================================================================
    // 5. INTERACTIVE 3D SONAR SHOCKWAVES
    // =========================================================================
    const shockwaveGeo = new THREE.TorusGeometry(1.1, 0.022, 12, 96);
    disposableGeometries.push(shockwaveGeo);
    const shockwaves: ShockwaveRing[] = [];

    for (let i = 0; i < 3; i += 1) {
      const swMat = new THREE.MeshBasicMaterial({
        color: terracottaHex,
        transparent: true,
        opacity: 0,
      });
      disposableMaterials.push(swMat);
      const swMesh = new THREE.Mesh(shockwaveGeo, swMat);
      swMesh.rotation.x = Math.PI / 2.2;
      reactorRig.add(swMesh);
      shockwaves.push({
        mesh: swMesh,
        material: swMat,
        age: 1,
        active: false,
      });
    }

    let nextWaveIndex = 0;
    const fireShockwave = () => {
      const wave = shockwaves[nextWaveIndex % shockwaves.length];
      nextWaveIndex += 1;
      if (!wave) return;
      wave.age = 0;
      wave.active = true;
      wave.material.color.copy(accentColorRef.current);
      wave.mesh.scale.setScalar(1);
      wave.material.opacity = 0.92;
    };
    triggerShockwaveRef.current = fireShockwave;

    // =========================================================================
    // 6. HYPERSPACE WARP STARFIELD (Flies Toward Camera on Scroll)
    // =========================================================================
    const starCount = 320;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i += 1) {
      const angle = i * 2.3999632297;
      const spread = 2.8 + (i % 16) * 0.9;
      starPositions[i * 3] = Math.cos(angle) * spread;
      starPositions[i * 3 + 1] = (((i * 29) % 100) / 50 - 1) * 7.5;
      starPositions[i * 3 + 2] = -((i * 19) % 52) + 8;
    }
    const starsGeo = new THREE.BufferGeometry();
    const starPosAttr = new THREE.BufferAttribute(starPositions, 3);
    starsGeo.setAttribute("position", starPosAttr);
    const starsMat = new THREE.PointsMaterial({
      color: isDark ? 0x94a3b8 : 0x5f6662,
      size: 0.052,
      transparent: true,
      opacity: isDark ? 0.72 : 0.52,
    });
    const stars = new THREE.Points(starsGeo, starsMat);
    scene.add(stars);
    disposableGeometries.push(starsGeo);
    disposableMaterials.push(starsMat);

    // Scroll & Pointer state
    let scrollTarget = 0;
    let scrollSmooth = 0;
    let pointerTarget = { rotX: 0, rotY: 0 };

    const updateScroll = () => {
      const maxScroll = Math.max(
        document.documentElement.scrollHeight - window.innerHeight,
        1,
      );
      scrollTarget = clamp01(window.scrollY / maxScroll);
    };

    const handlePointerMove = (event: MouseEvent) => {
      const nx = (event.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      const ny = (event.clientY / Math.max(window.innerHeight, 1)) * 2 - 1;
      pointerTarget = clampPointerParallax(nx, ny, 0.36);
    };

    const handleResize = () => {
      const w = window.innerWidth || 1280;
      const h = window.innerHeight || 800;
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.render(scene, camera);
    };

    updateScroll();
    window.addEventListener("scroll", updateScroll, { passive: true });
    window.addEventListener("mousemove", handlePointerMove, { passive: true });
    window.addEventListener("resize", handleResize);

    fireShockwave();
    renderer.render(scene, camera);

    let frameId = 0;
    let elapsed = 0;
    let autoPulseTimer = 0;
    let lastFrameTime = 0;
    const scratchLightColor = new THREE.Color();
    // ~50 fps ceiling keeps motion smooth while freeing GPU time for the UI thread.
    const MIN_FRAME_INTERVAL_MS = 20;

    const animate = (now: number) => {
      frameId = window.requestAnimationFrame(animate);
      if (document.hidden || pausedRef.current) {
        return;
      }
      if (now - lastFrameTime < MIN_FRAME_INTERVAL_MS) {
        return;
      }
      lastFrameTime = now;

      elapsed += 0.014;
      autoPulseTimer += 0.014;
      if (autoPulseTimer > 4.2) {
        autoPulseTimer = 0;
        fireShockwave();
      }

      const prevScroll = scrollSmooth;
      scrollSmooth += (scrollTarget - scrollSmooth) * 0.075;
      const scrollVelocity = scrollSmooth - prevScroll;
      const absVelocity = Math.min(Math.abs(scrollVelocity) * 60, 1.5);

      // Cinematic scroll-velocity FOV warp punch!
      const desiredFov = 44 + absVelocity * 11;
      if (Math.abs(camera.fov - desiredFov) > 0.05) {
        camera.fov += (desiredFov - camera.fov) * 0.14;
        camera.updateProjectionMatrix();
      }

      // Compute 4-Act Scroll Phases
      const act2Explode = smoothstep(0.16, 0.42, scrollSmooth) * (1 - smoothstep(0.55, 0.78, scrollSmooth));
      const act3Tunnel = smoothstep(0.42, 0.68, scrollSmooth);
      const act4Finale = smoothstep(0.78, 0.98, scrollSmooth);

      // Dynamic accent lighting (Light Mode lifts accent luminance so dark forest pigment casts crisp emerald specular highlights)
      scratchLightColor.copy(accentColorRef.current);
      if (!isDark) {
        scratchLightColor.offsetHSL(0, 0.06, 0.18);
      }
      accentPoint.color.lerp(scratchLightColor, 0.06);
      cageEdgesMat.color.lerp(accentColorRef.current, 0.06);
      fluidMat.emissive.lerp(accentColorRef.current, 0.05);

      // 1. Real-time Ferrofluid Vertex Displacement (intensifies when scrolling!)
      const morphAmp = 0.12 + absVelocity * 0.08 + act2Explode * 0.05;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        const bx = baseFluidPositions[i] ?? 0;
        const by = baseFluidPositions[i + 1] ?? 0;
        const bz = baseFluidPositions[i + 2] ?? 0;
        const wave =
          Math.sin(bx * 3.1 + elapsed * 2.4 + scrollSmooth * 5.0) *
          Math.cos(by * 3.1 - elapsed * 2.0) *
          Math.sin(bz * 2.6 + elapsed * 1.7);
        const scale = 1 + wave * morphAmp;
        arr[i] = bx * scale;
        arr[i + 1] = by * scale;
        arr[i + 2] = bz * scale;
      }
      posAttr.needsUpdate = true;
      fluidGeo.computeVertexNormals();

      // 2. Act 2 Exploded-View Reactor Expansion (rings physically expand apart!)
      const explodeScale = 1 + act2Explode * 0.42;
      cageMesh.scale.setScalar(1 + act2Explode * 0.35);
      gyroRing1.scale.setScalar(explodeScale);
      gyroRing2.scale.setScalar(1 + act2Explode * 0.52);
      gyroRing3.scale.setScalar(1 + act2Explode * 0.62);
      orbitalGroup.scale.setScalar(1 + act2Explode * 0.35);

      // Gyroscopic rotations driven by BOTH time and scroll!
      const scrollSpin = scrollSmooth * Math.PI * 3.2;
      fluidMesh.rotation.y = elapsed * 0.55 + scrollSpin * 0.6;
      fluidMesh.rotation.x = elapsed * 0.25 + scrollSpin * 0.25;
      cageMesh.rotation.y = -elapsed * 0.35 - scrollSpin * 0.8;
      cageMesh.rotation.z = elapsed * 0.22;

      gyroRing1.rotation.x = elapsed * 0.65 + scrollSpin;
      gyroRing1.rotation.y = elapsed * 0.42;

      gyroRing2.rotation.y = -elapsed * 0.52 - scrollSpin * 0.85;
      gyroRing2.rotation.z = elapsed * 0.34;

      gyroRing3.rotation.x = -elapsed * 0.38;
      gyroRing3.rotation.z = elapsed * 0.48 + scrollSpin * 0.9;

      orbitalGroup.rotation.y = elapsed * 0.36 + scrollSpin * 0.5;
      orbitalGroup.rotation.x = Math.sin(elapsed * 0.5) * 0.16;

      // 3. Flying 24 data packets accelerate with scroll velocity!
      const speedBoost = 1 + absVelocity * 2.4 + act2Explode * 0.8;
      for (let i = 0; i < packetTracks.length; i += 1) {
        const track = packetTracks[i];
        if (!track) continue;
        track.progress = (track.progress + track.speed * speedBoost) % 1;
        track.curve.getPointAt(track.progress, track.mesh.position);
      }

      for (let i = 0; i < satHalos.length; i += 1) {
        const halo = satHalos[i];
        if (halo) {
          halo.scale.setScalar(1 + Math.sin(elapsed * 3.5 + i * 1.4) * 0.16);
        }
      }

      // 4. Sonar Shockwaves
      for (const wave of shockwaves) {
        if (!wave.active) continue;
        wave.age += 0.016;
        wave.mesh.scale.setScalar(1 + wave.age * 3.4);
        wave.material.opacity = Math.max(0, (1 - wave.age) * 0.8);
        if (wave.age >= 1) {
          wave.active = false;
          wave.material.opacity = 0;
        }
      }

      // 5. Act 3-4 Octagonal Cyber Tunnel Flight synced directly to scroll!
      const tunnelOffset = scrollSmooth * 42 + elapsed * 1.4;
      for (let i = 0; i < tunnelPortals.length; i += 1) {
        const portal = tunnelPortals[i];
        if (!portal) continue;
        let z = portal.baseZ + tunnelOffset;
        while (z > 10) z -= 18 * 3.4;
        while (z < -56) z += 18 * 3.4;
        portal.mesh.position.z = z;
        portal.mesh.rotation.z = i * 0.22 + scrollSmooth * 2.4 + elapsed * 0.18;
        const depthFade = clamp01(1 - Math.abs(z + 10) / 36);
        portal.mat.opacity = act3Tunnel * 0.34 * depthFade;
      }

      // 6. Hyperspace Starfield flying past camera on scroll!
      const starArr = starPosAttr.array as Float32Array;
      const starFly = 0.05 + scrollVelocity * 38;
      for (let i = 2; i < starArr.length; i += 3) {
        let z = (starArr[i] ?? 0) + starFly;
        if (z > 10) z -= 54;
        if (z < -44) z += 54;
        starArr[i] = z;
      }
      starPosAttr.needsUpdate = true;

      // 7. Perspective Cyber Horizon Grid (accelerates smoothly with scroll)
      gridGroup.position.z = ((elapsed * 2.4 + scrollSmooth * 52) % 52) - 4;
      gridGroup.position.y = -3.15 + act3Tunnel * 0.45;

      // 8. 4-Act Cinematic Camera & Reactor Trajectory
      const wideScreen = window.innerWidth >= 1024;
      const heroX = wideScreen ? 2.25 : 0;
      const act2X = wideScreen ? -2.35 : 0;
      const finaleX = wideScreen ? 0 : 0;

      const phase12 = smoothstep(0.15, 0.42, scrollSmooth);
      const phase23 = smoothstep(0.55, 0.85, scrollSmooth);

      const targetReactorX =
        heroX * (1 - phase12) +
        act2X * phase12 * (1 - phase23) +
        finaleX * phase23;
      const targetReactorY = wideScreen
        ? 0.1 + Math.sin(elapsed * 1.1) * 0.15 + act4Finale * 0.4
        : -1.15 + scrollSmooth * 0.8;
      const targetReactorZ = -act3Tunnel * 3.2 + act4Finale * 1.2;

      reactorRig.position.x += (targetReactorX - reactorRig.position.x) * 0.08;
      reactorRig.position.y += (targetReactorY - reactorRig.position.y) * 0.08;
      reactorRig.position.z += (targetReactorZ - reactorRig.position.z) * 0.08;

      reactorRig.rotation.x +=
        (pointerTarget.rotX - reactorRig.rotation.x) * 0.07;
      reactorRig.rotation.y +=
        (pointerTarget.rotY - reactorRig.rotation.y) * 0.07;

      // Drone-style subtle camera banking during scroll flight!
      const camTargetX =
        pointerTarget.rotY * 0.95 + Math.sin(scrollSmooth * Math.PI * 2) * 0.75;
      const camTargetY =
        0.35 - pointerTarget.rotX * 0.65 + Math.sin(scrollSmooth * Math.PI) * 0.45;
      const camTargetZ = 7.8 - act2Explode * 0.9 - act3Tunnel * 1.1 + act4Finale * 0.6;

      camera.position.x += (camTargetX - camera.position.x) * 0.05;
      camera.position.y += (camTargetY - camera.position.y) * 0.05;
      camera.position.z += (camTargetZ - camera.position.z) * 0.06;
      camera.rotation.z = -scrollVelocity * 1.6;
      camera.lookAt(0, -0.05, -2.5);

      renderer.render(scene, camera);
    };

    frameId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener("scroll", updateScroll);
      window.removeEventListener("mousemove", handlePointerMove);
      window.removeEventListener("resize", handleResize);
      triggerShockwaveRef.current = null;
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
