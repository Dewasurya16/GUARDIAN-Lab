"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import {
  THEME_SNAP_EVENT,
  useTheme,
  type GuardiansTheme,
} from "@/components/theme/theme-provider";
import {
  clampPointerParallax,
  computeSmoothBlendFactor,
  resolveStageQuality,
  scrollFraction,
} from "@/components/three/scene-math";

interface LusionStageCanvasProps {
  paused: boolean;
  accentHex: string;
  pulseSignal: number;
  /** 0 to 1: how "charged" the core looks (faster spin, stronger morph, wider rings). Defaults to 0. */
  charge?: number;
  onReactorClick?: () => void;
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

interface StageThemeSpec {
  bg: THREE.Color;
  terracotta: THREE.Color;
  stone: THREE.Color;
  hairline: THREE.Color;
  ochre: THREE.Color;
  safe: THREE.Color;
  coreBase: THREE.Color;
  ambient: THREE.Color;
  ambientIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  key: THREE.Color;
  keyIntensity: number;
  accentPointIntensity: number;
  rimCyan: THREE.Color;
  rimCyanIntensity: number;
  rimAmberIntensity: number;
  exposure: number;
  gridOpacity: number;
  fluidEmissiveIntensity: number;
  fluidMetalness: number;
  fluidRoughness: number;
  fluidClearcoat: number;
  fluidClearcoatRoughness: number;
  cageOpacity: number;
  stars: THREE.Color;
  starsOpacity: number;
}

function buildStageSpec(mode: GuardiansTheme): StageThemeSpec {
  const isDark = mode === "dark";
  return {
    bg: new THREE.Color(isDark ? 0x141312 : 0xf5f6f4),
    terracotta: new THREE.Color(isDark ? 0xb24f3f : 0x1e4635),
    stone: new THREE.Color(isDark ? 0x91877a : 0x454d48),
    hairline: new THREE.Color(isDark ? 0x33302c : 0xd0d6d0),
    ochre: new THREE.Color(isDark ? 0xdab478 : 0x7c5c19),
    safe: new THREE.Color(isDark ? 0x98bd9f : 0x2a5639),
    coreBase: new THREE.Color(isDark ? 0x201e1c : 0x1e4635),
    ambient: new THREE.Color(isDark ? 0x6b6359 : 0xdbe7df),
    ambientIntensity: isDark ? 0.9 : 0.72,
    hemiSky: new THREE.Color(isDark ? 0xebe6dc : 0xeef5f0),
    hemiGround: new THREE.Color(isDark ? 0x141312 : 0x153326),
    hemiIntensity: isDark ? 1.0 : 0.78,
    key: new THREE.Color(isDark ? 0xfaf9f6 : 0xf7faf8),
    keyIntensity: isDark ? 1.8 : 1.35,
    accentPointIntensity: isDark ? 34 : 44,
    rimCyan: new THREE.Color(isDark ? 0x91877a : 0x22543e),
    rimCyanIntensity: isDark ? 20 : 28,
    rimAmberIntensity: isDark ? 16 : 18,
    exposure: isDark ? 1.05 : 1.0,
    gridOpacity: isDark ? 0.25 : 0.56,
    fluidEmissiveIntensity: isDark ? 0.16 : 0.24,
    fluidMetalness: isDark ? 0.35 : 0.18,
    fluidRoughness: isDark ? 0.65 : 0.46,
    fluidClearcoat: isDark ? 0.15 : 0.34,
    fluidClearcoatRoughness: isDark ? 0.55 : 0.36,
    cageOpacity: isDark ? 0.58 : 0.82,
    stars: new THREE.Color(isDark ? 0x94a3b8 : 0x5f6662),
    starsOpacity: isDark ? 0.72 : 0.52,
  };
}

function createDualHorizonGrid(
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

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(edge1 - edge0, 0.0001));
  return t * t * (3 - 2 * t);
}

function isBlockedByUiElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'a, button, input, select, textarea, summary, [role="button"], [role="dialog"], [data-assistant-panel], header, footer, aside, .bg-surface',
    ),
  );
}

export function LusionStageCanvas({
  paused,
  accentHex,
  pulseSignal,
  charge = 0,
  onReactorClick,
}: LusionStageCanvasProps) {
  const { theme } = useTheme();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const themeRef = useRef<GuardiansTheme>(theme);
  const themeBlendUntilRef = useRef(0);
  const pausedRef = useRef(paused);
  const accentColorRef = useRef(new THREE.Color(accentHex));
  const triggerShockwaveRef = useRef<(() => void) | null>(null);
  const chargeRef = useRef(charge);
  const onReactorClickRef = useRef(onReactorClick);
  const [webglReady, setWebglReady] = useState(true);

  useEffect(() => {
    onReactorClickRef.current = onReactorClick;
  }, [onReactorClick]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const accentHexRef = useRef(accentHex);

  useEffect(() => {
    accentHexRef.current = accentHex;
  }, [accentHex]);

  useEffect(() => {
    themeRef.current = theme;
    if (typeof performance !== "undefined") {
      themeBlendUntilRef.current = performance.now() + 420;
    }
  }, [theme]);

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
      accentColorRef.current = new THREE.Color(theme === "dark" ? "#b24f3f" : "#1e4635");
    }
  }, [accentHex, theme]);

  useEffect(() => {
    chargeRef.current = Math.min(Math.max(charge, 0), 1);
  }, [charge]);

  useEffect(() => {
    if (pulseSignal > 0) {
      triggerShockwaveRef.current?.();
    }
  }, [pulseSignal]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const quality = resolveStageQuality({
      devicePixelRatio: window.devicePixelRatio || 1,
      coarsePointer: window.matchMedia("(pointer: coarse)").matches,
      cores: navigator.hardwareConcurrency,
    });
    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: quality.antialias,
        alpha: false,
        powerPreference: "default",
      });
    } catch {
      setWebglReady(false);
      return;
    }

    const width = window.innerWidth || 1280;
    const height = window.innerHeight || 800;

    const specs: Record<GuardiansTheme, StageThemeSpec> = {
      dark: buildStageSpec("dark"),
      light: buildStageSpec("light"),
    };
    const initSpec = specs[themeRef.current];
    const currentBgColor = initSpec.bg.clone();

    renderer.setPixelRatio(quality.pixelRatio);
    renderer.setSize(width, height);
    renderer.setClearColor(currentBgColor, 1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = initSpec.exposure;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";

    host.innerHTML = "";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = currentBgColor;
    const fog = new THREE.FogExp2(currentBgColor.getHex(), 0.046);
    scene.fog = fog;

    const camera = new THREE.PerspectiveCamera(
      44,
      width / Math.max(height, 1),
      0.1,
      140,
    );
    camera.position.set(0, 0.35, 7.8);

    const disposableGeometries: THREE.BufferGeometry[] = [];
    const disposableMaterials: THREE.Material[] = [];

    // Calm Architectural Studio Lighting Rig (smoothly interpolates between Light & Dark)
    const ambientLight = new THREE.AmbientLight(initSpec.ambient, initSpec.ambientIntensity);
    scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(
      initSpec.hemiSky,
      initSpec.hemiGround,
      initSpec.hemiIntensity,
    );
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(initSpec.key, initSpec.keyIntensity);
    keyLight.position.set(6, 8, 7);
    scene.add(keyLight);

    const initAccentLight = initSpec.terracotta.clone();
    if (themeRef.current === "light") {
      initAccentLight.offsetHSL(0, 0.06, 0.18);
    }
    const accentPoint = new THREE.PointLight(
      initAccentLight,
      initSpec.accentPointIntensity,
      30,
    );
    accentPoint.position.set(4.5, 2.6, 5.0);
    scene.add(accentPoint);

    const rimCyan = new THREE.PointLight(initSpec.rimCyan, initSpec.rimCyanIntensity, 28);
    rimCyan.position.set(-4.5, -2.5, 4.0);
    scene.add(rimCyan);

    const rimAmber = new THREE.PointLight(initSpec.ochre, initSpec.rimAmberIntensity, 24);
    rimAmber.position.set(2.0, -3.2, 3.0);
    scene.add(rimAmber);

    // =========================================================================
    // 1. ARCHITECTURAL HORIZON DRAFTING GRID (Separate mats for silky color lerp)
    // =========================================================================
    const gridGroup = new THREE.Group();
    gridGroup.position.set(0, -3.15, -4);
    scene.add(gridGroup);

    const gridPrimaryMat = new THREE.LineBasicMaterial({
      color: initSpec.terracotta,
      transparent: true,
      opacity: initSpec.gridOpacity,
    });
    const gridSecondaryMat = new THREE.LineBasicMaterial({
      color: initSpec.hairline,
      transparent: true,
      opacity: initSpec.gridOpacity,
    });
    disposableMaterials.push(gridPrimaryMat, gridSecondaryMat);

    const gridA = createDualHorizonGrid(52, 38, gridPrimaryMat, gridSecondaryMat);
    const gridB = createDualHorizonGrid(52, 38, gridPrimaryMat, gridSecondaryMat);
    gridB.group.position.z = -52;
    gridGroup.add(gridA.group, gridB.group);
    disposableGeometries.push(...gridA.geometries, ...gridB.geometries);

    // =========================================================================
    // 2. OCTAGONAL ARCHITECTURAL TUNNEL RINGS
    // =========================================================================
    const tunnelGroup = new THREE.Group();
    scene.add(tunnelGroup);

    const tunnelPortalGeo = new THREE.TorusGeometry(4.4, 0.016, 6, 8);
    disposableGeometries.push(tunnelPortalGeo);

    const tunnelPortals: Array<{
      mesh: THREE.Mesh;
      mat: THREE.MeshBasicMaterial;
      baseZ: number;
      slot: 0 | 1 | 2;
    }> = [];
    for (let i = 0; i < 18; i += 1) {
      const slot = (i % 3) as 0 | 1 | 2;
      const mat = new THREE.MeshBasicMaterial({
        color:
          slot === 0 ? initSpec.terracotta : slot === 1 ? initSpec.stone : initSpec.hairline,
        transparent: true,
        opacity: 0,
      });
      disposableMaterials.push(mat);
      const mesh = new THREE.Mesh(tunnelPortalGeo, mat);
      const baseZ = -i * 3.4 - 6;
      mesh.position.z = baseZ;
      mesh.rotation.z = i * 0.22;
      tunnelGroup.add(mesh);
      tunnelPortals.push({ mesh, mat, baseZ, slot });
    }

    // =========================================================================
    // 3. TACTILE MINERAL CORE + ARCHITECTURAL GYRO CAGE
    // =========================================================================
    const reactorRig = new THREE.Group();
    const isDesktop = width >= 1024;
    reactorRig.position.set(isDesktop ? 2.25 : 0, isDesktop ? 0.1 : -1.15, 0);
    scene.add(reactorRig);

    const fluidGeo = new THREE.IcosahedronGeometry(1.04, quality.fluidDetail);
    const posAttr = fluidGeo.attributes.position as THREE.BufferAttribute;
    const baseFluidPositions = new Float32Array(posAttr.array.length);
    baseFluidPositions.set(posAttr.array);

    const fluidMat = new THREE.MeshPhysicalMaterial({
      color: initSpec.coreBase,
      emissive: initSpec.terracotta,
      emissiveIntensity: initSpec.fluidEmissiveIntensity,
      metalness: initSpec.fluidMetalness,
      roughness: initSpec.fluidRoughness,
      clearcoat: initSpec.fluidClearcoat,
      clearcoatRoughness: initSpec.fluidClearcoatRoughness,
    });
    const fluidMesh = new THREE.Mesh(fluidGeo, fluidMat);
    reactorRig.add(fluidMesh);
    disposableGeometries.push(fluidGeo);
    disposableMaterials.push(fluidMat);

    const cageGeo = new THREE.IcosahedronGeometry(1.48, 1);
    const cageEdgesGeo = new THREE.EdgesGeometry(cageGeo);
    const cageEdgesMat = new THREE.LineBasicMaterial({
      color: initSpec.terracotta,
      transparent: true,
      opacity: initSpec.cageOpacity,
    });
    const cageMesh = new THREE.LineSegments(cageEdgesGeo, cageEdgesMat);
    reactorRig.add(cageMesh);
    disposableGeometries.push(cageGeo, cageEdgesGeo);
    disposableMaterials.push(cageEdgesMat);

    const gyroRing1Geo = new THREE.TorusGeometry(1.92, 0.016, 16, 128);
    const gyroRing1Mat = new THREE.MeshStandardMaterial({
      color: initSpec.stone,
      emissive: initSpec.stone,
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
      color: initSpec.terracotta,
      emissive: initSpec.terracotta,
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
      color: initSpec.ochre,
      emissive: initSpec.ochre,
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

    type SatRole = "terracotta" | "ochre" | "stone" | "safe";
    const satelliteDefs: Array<{ pos: THREE.Vector3; role: SatRole }> = [
      { pos: new THREE.Vector3(2.45, 0.95, 0.7), role: "terracotta" },
      { pos: new THREE.Vector3(-2.15, 1.15, 1.05), role: "ochre" },
      { pos: new THREE.Vector3(1.85, -1.35, -1.2), role: "stone" },
      { pos: new THREE.Vector3(-2.35, -0.95, -0.85), role: "safe" },
    ];

    const satCoreGeo = new THREE.OctahedronGeometry(0.14, 0);
    const satHaloGeo = new THREE.TorusGeometry(0.24, 0.012, 10, 32);
    const packetGeo = new THREE.SphereGeometry(0.046, 10, 10);
    disposableGeometries.push(satCoreGeo, satHaloGeo, packetGeo);

    const packetTracks: PacketTrack[] = [];
    const satHalos: THREE.Mesh[] = [];
    const satMaterialGroups: Array<{
      role: SatRole;
      satMat: THREE.MeshStandardMaterial;
      haloMat: THREE.MeshBasicMaterial;
      curveMat: THREE.LineBasicMaterial;
      packetMats: THREE.MeshBasicMaterial[];
    }> = [];

    for (let s = 0; s < satelliteDefs.length; s += 1) {
      const def = satelliteDefs[s];
      if (!def) continue;
      const initColor = initSpec[def.role];

      const satMat = new THREE.MeshStandardMaterial({
        color: initColor,
        emissive: initColor,
        emissiveIntensity: 0.72,
        metalness: 0.7,
        roughness: 0.2,
      });
      const satMesh = new THREE.Mesh(satCoreGeo, satMat);
      satMesh.position.copy(def.pos);
      orbitalGroup.add(satMesh);
      disposableMaterials.push(satMat);

      const haloMat = new THREE.MeshBasicMaterial({
        color: initColor,
        transparent: true,
        opacity: 0.7,
      });
      const haloMesh = new THREE.Mesh(satHaloGeo, haloMat);
      haloMesh.position.copy(def.pos);
      haloMesh.lookAt(0, 0, 0);
      orbitalGroup.add(haloMesh);
      satHalos.push(haloMesh);
      disposableMaterials.push(haloMat);

      const controlPoint = def.pos
        .clone()
        .multiplyScalar(0.55)
        .add(new THREE.Vector3(0, s % 2 === 0 ? 1.05 : -1.05, 0.8));
      const curve = new THREE.QuadraticBezierCurve3(
        def.pos.clone(),
        controlPoint,
        new THREE.Vector3(0, 0, 0),
      );

      const curvePoints = curve.getPoints(36);
      const curveGeo = new THREE.BufferGeometry().setFromPoints(curvePoints);
      const curveMat = new THREE.LineBasicMaterial({
        color: initColor,
        transparent: true,
        opacity: 0.34,
      });
      const curveLine = new THREE.Line(curveGeo, curveMat);
      orbitalGroup.add(curveLine);
      disposableGeometries.push(curveGeo);
      disposableMaterials.push(curveMat);

      const packetMats: THREE.MeshBasicMaterial[] = [];
      for (let p = 0; p < 6; p += 1) {
        const pMat = new THREE.MeshBasicMaterial({ color: initColor });
        disposableMaterials.push(pMat);
        packetMats.push(pMat);
        const pMesh = new THREE.Mesh(packetGeo, pMat);
        orbitalGroup.add(pMesh);
        packetTracks.push({
          curve,
          mesh: pMesh,
          progress: p / 6,
          speed: 0.0058 + (s % 2) * 0.0018,
        });
      }

      satMaterialGroups.push({
        role: def.role,
        satMat,
        haloMat,
        curveMat,
        packetMats,
      });
    }

    // =========================================================================
    // 5. INTERACTIVE 3D SONAR SHOCKWAVES
    // =========================================================================
    const shockwaveGeo = new THREE.TorusGeometry(1.1, 0.022, 12, 96);
    disposableGeometries.push(shockwaveGeo);
    const shockwaves: ShockwaveRing[] = [];

    for (let i = 0; i < 3; i += 1) {
      const swMat = new THREE.MeshBasicMaterial({
        color: initSpec.terracotta,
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
    const starCount = quality.starCount;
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
      color: initSpec.stars,
      size: 0.052,
      transparent: true,
      opacity: initSpec.starsOpacity,
    });
    const stars = new THREE.Points(starsGeo, starsMat);
    scene.add(stars);
    disposableGeometries.push(starsGeo);
    disposableMaterials.push(starsMat);

    // Scroll, Pointer & Direct 3D Orb Raycasting state
    let scrollTarget = 0;
    let scrollSmooth = 0;
    let pointerTarget = { rotX: 0, rotY: 0 };
    let clickImpulse = 0;
    let isHoveringReactor = false;
    let pointerDownX = 0;
    let pointerDownY = 0;

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const hitWorldPos = new THREE.Vector3();
    const hitSphere = new THREE.Sphere();

    const hitsReactorOrb = (clientX: number, clientY: number): boolean => {
      const w = Math.max(window.innerWidth, 1);
      const h = Math.max(window.innerHeight, 1);
      pointerNdc.set((clientX / w) * 2 - 1, -(clientY / h) * 2 + 1);
      raycaster.setFromCamera(pointerNdc, camera);
      reactorRig.getWorldPosition(hitWorldPos);
      // Cover the central mineral core and surrounding gyroscopic rings cleanly.
      const hitRadius = 2.35 * Math.max(1, cageMesh.scale.x);
      hitSphere.set(hitWorldPos, hitRadius);
      return raycaster.ray.intersectsSphere(hitSphere);
    };

    const setReactorCursor = (hovering: boolean) => {
      if (isHoveringReactor === hovering) return;
      isHoveringReactor = hovering;
      document.body.style.cursor = hovering ? "pointer" : "";
    };

    // Reading scrollHeight inside the scroll handler forced a synchronous layout on every scroll
    // event (15% of main-thread time on a throttled phone); measure it only when the page resizes.
    let maxScroll = 0;
    const measureMaxScroll = () => {
      maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    };
    const updateScroll = () => {
      scrollTarget = scrollFraction(window.scrollY, maxScroll);
    };
    const pageSizeObserver = new ResizeObserver(() => {
      measureMaxScroll();
      updateScroll();
    });
    pageSizeObserver.observe(document.body);

    const handlePointerMove = (event: MouseEvent) => {
      const nx = (event.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      const ny = (event.clientY / Math.max(window.innerHeight, 1)) * 2 - 1;
      pointerTarget = clampPointerParallax(nx, ny, 0.36);

      if (isBlockedByUiElement(event.target)) {
        setReactorCursor(false);
        return;
      }
      setReactorCursor(hitsReactorOrb(event.clientX, event.clientY));
    };

    const handlePointerDown = (event: PointerEvent) => {
      pointerDownX = event.clientX;
      pointerDownY = event.clientY;
    };

    const handleWindowClick = (event: MouseEvent) => {
      if (event.button !== 0) return;
      if (isBlockedByUiElement(event.target)) return;
      const dragDist = Math.hypot(event.clientX - pointerDownX, event.clientY - pointerDownY);
      if (dragDist > 8) return;
      if ((window.getSelection()?.toString().trim().length ?? 0) > 0) return;

      if (hitsReactorOrb(event.clientX, event.clientY)) {
        pausedRef.current = false;
        accentColorRef.current.copy(specs[themeRef.current].terracotta);
        clickImpulse = 1;
        fireShockwave();
        onReactorClickRef.current?.();
      }
    };

    const handleResize = () => {
      const w = window.innerWidth || 1280;
      const h = window.innerHeight || 800;
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.render(scene, camera);
      measureMaxScroll();
    };

    measureMaxScroll();
    updateScroll();
    window.addEventListener("scroll", updateScroll, { passive: true });
    window.addEventListener("mousemove", handlePointerMove, { passive: true });
    window.addEventListener("pointerdown", handlePointerDown, { passive: true });
    window.addEventListener("click", handleWindowClick);
    window.addEventListener("resize", handleResize);

    fireShockwave();

    const scratchLightColor = new THREE.Color();
    const blendThemeMaterials = (blend: number) => {
      const isDarkNow = themeRef.current === "dark";
      const target = specs[themeRef.current];

      currentBgColor.lerp(target.bg, blend);
      fog.color.copy(currentBgColor);
      renderer.setClearColor(currentBgColor, 1);
      renderer.toneMappingExposure +=
        (target.exposure - renderer.toneMappingExposure) * blend;

      ambientLight.color.lerp(target.ambient, blend);
      ambientLight.intensity += (target.ambientIntensity - ambientLight.intensity) * blend;

      hemiLight.color.lerp(target.hemiSky, blend);
      hemiLight.groundColor.lerp(target.hemiGround, blend);
      hemiLight.intensity += (target.hemiIntensity - hemiLight.intensity) * blend;

      keyLight.color.lerp(target.key, blend);
      keyLight.intensity += (target.keyIntensity - keyLight.intensity) * blend;

      scratchLightColor.copy(accentColorRef.current);
      if (!isDarkNow) {
        scratchLightColor.offsetHSL(0, 0.06, 0.18);
      }
      accentPoint.color.lerp(scratchLightColor, blend);
      accentPoint.intensity +=
        (target.accentPointIntensity - accentPoint.intensity) * blend;

      rimCyan.color.lerp(target.rimCyan, blend);
      rimCyan.intensity += (target.rimCyanIntensity - rimCyan.intensity) * blend;

      rimAmber.color.lerp(target.ochre, blend);
      rimAmber.intensity += (target.rimAmberIntensity - rimAmber.intensity) * blend;

      fluidMat.color.lerp(target.coreBase, blend);
      fluidMat.emissive.lerp(accentColorRef.current, blend);
      fluidMat.emissiveIntensity +=
        (target.fluidEmissiveIntensity - fluidMat.emissiveIntensity) * blend;
      fluidMat.metalness += (target.fluidMetalness - fluidMat.metalness) * blend;
      fluidMat.roughness += (target.fluidRoughness - fluidMat.roughness) * blend;
      fluidMat.clearcoat += (target.fluidClearcoat - fluidMat.clearcoat) * blend;
      fluidMat.clearcoatRoughness +=
        (target.fluidClearcoatRoughness - fluidMat.clearcoatRoughness) * blend;

      cageEdgesMat.color.lerp(accentColorRef.current, blend);
      cageEdgesMat.opacity += (target.cageOpacity - cageEdgesMat.opacity) * blend;

      gyroRing1Mat.color.lerp(target.stone, blend);
      gyroRing1Mat.emissive.lerp(target.stone, blend);
      gyroRing2Mat.color.lerp(target.terracotta, blend);
      gyroRing2Mat.emissive.lerp(target.terracotta, blend);
      gyroRing3Mat.color.lerp(target.ochre, blend);
      gyroRing3Mat.emissive.lerp(target.ochre, blend);

      gridPrimaryMat.color.lerp(target.terracotta, blend);
      gridSecondaryMat.color.lerp(target.hairline, blend);
      gridPrimaryMat.opacity += (target.gridOpacity - gridPrimaryMat.opacity) * blend;
      gridSecondaryMat.opacity += (target.gridOpacity - gridSecondaryMat.opacity) * blend;

      for (const portal of tunnelPortals) {
        const portalTarget =
          portal.slot === 0
            ? target.terracotta
            : portal.slot === 1
              ? target.stone
              : target.hairline;
        portal.mat.color.lerp(portalTarget, blend);
      }

      for (const grp of satMaterialGroups) {
        const satTarget = target[grp.role];
        grp.satMat.color.lerp(satTarget, blend);
        grp.satMat.emissive.lerp(satTarget, blend);
        grp.haloMat.color.lerp(satTarget, blend);
        grp.curveMat.color.lerp(satTarget, blend);
        for (const pMat of grp.packetMats) {
          pMat.color.lerp(satTarget, blend);
        }
      }

      starsMat.color.lerp(target.stars, blend);
      starsMat.opacity += (target.starsOpacity - starsMat.opacity) * blend;
    };

    const handleThemeSnap = (event: Event) => {
      const nextTheme = (event as CustomEvent<{ theme?: GuardiansTheme }>).detail?.theme;
      if (nextTheme !== "dark" && nextTheme !== "light") return;
      themeRef.current = nextTheme;
      const rawAccent = accentHexRef.current.toLowerCase();
      const resolvedHex =
        nextTheme === "light" && rawAccent === "#9e3d2f"
          ? "#1e4635"
          : nextTheme === "light" && rawAccent === "#6b6359"
            ? "#5f6662"
            : nextTheme === "dark" && rawAccent === "#9e3d2f"
              ? "#b24f3f"
              : accentHexRef.current;
      try {
        accentColorRef.current.set(resolvedHex);
      } catch {
        accentColorRef.current.set(nextTheme === "dark" ? "#b24f3f" : "#1e4635");
      }
      blendThemeMaterials(1);
      renderer.render(scene, camera);
    };

    window.addEventListener(THEME_SNAP_EVENT, handleThemeSnap);

    let frameId = 0;
    let elapsed = 0;
    let autoPulseTimer = 0;
    let chargeSmooth = 0;
    let lastFrameTime = 0;
    // ~50 fps ceiling (30 in lite mode) keeps motion smooth while freeing time for the UI thread.
    const MIN_FRAME_INTERVAL_MS = quality.frameIntervalMs;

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
      const deltaMs = lastFrameTime > 0 ? now - lastFrameTime : 20;
      lastFrameTime = now;

      const themeAlpha = reducedMotionQuery.matches
        ? 1
        : computeSmoothBlendFactor(deltaMs, 14);
      blendThemeMaterials(themeAlpha);

      if (pausedRef.current) {
        renderer.render(scene, camera);
        return;
      }

      // Eased toward the target so a jump in charge (a whole field filled at once) still reads as a smooth spin-up.
      chargeSmooth += (chargeRef.current - chargeSmooth) * 0.05;
      elapsed += 0.014 * (1 + chargeSmooth * 0.9);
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
      const act2Explode =
        smoothstep(0.16, 0.42, scrollSmooth) * (1 - smoothstep(0.55, 0.78, scrollSmooth));
      const act3Tunnel = smoothstep(0.42, 0.68, scrollSmooth);
      const act4Finale = smoothstep(0.78, 0.98, scrollSmooth);

      // 1. Real-time Ferrofluid Vertex Displacement (intensifies when scrolling!)
      const morphAmp = 0.12 + absVelocity * 0.08 + act2Explode * 0.05 + chargeSmooth * 0.1;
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

      // 2. Act 2 Exploded-View Reactor Expansion + subtle tactile bounce on direct orb click
      clickImpulse *= 0.88;
      if (clickImpulse < 0.004) clickImpulse = 0;
      const clickBounce = 1 + clickImpulse * 0.08;
      const explodeScale = (1 + act2Explode * 0.42) * clickBounce;
      fluidMesh.scale.setScalar(1 + clickImpulse * 0.07);
      cageMesh.scale.setScalar((1 + act2Explode * 0.35) * clickBounce);
      gyroRing1.scale.setScalar(explodeScale);
      gyroRing2.scale.setScalar((1 + act2Explode * 0.52) * clickBounce);
      gyroRing3.scale.setScalar((1 + act2Explode * 0.62) * clickBounce);
      orbitalGroup.scale.setScalar((1 + act2Explode * 0.35 + chargeSmooth * 0.14) * clickBounce);
      gyroRing1.scale.multiplyScalar(1 + chargeSmooth * 0.12);
      gyroRing3.scale.multiplyScalar(1 + chargeSmooth * 0.18);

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
      const finaleX = 0;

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

    // A synchronous first render compiles every shader and blocks the main thread (about 1s on a
    // throttled phone, while the page hydrates). Compile in the background, then start the loop.
    let disposed = false;
    // The canvas is opaque (alpha: false): until the first frame it would show black. Clearing draws
    // the theme background without compiling any shader.
    renderer.clear();
    const startLoop = () => {
      if (!disposed) frameId = window.requestAnimationFrame(animate);
    };
    renderer.compileAsync(scene, camera).then(startLoop, startLoop);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      setReactorCursor(false);
      window.removeEventListener("scroll", updateScroll);
      pageSizeObserver.disconnect();
      window.removeEventListener("mousemove", handlePointerMove);
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("click", handleWindowClick);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener(THEME_SNAP_EVENT, handleThemeSnap);
      triggerShockwaveRef.current = null;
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
