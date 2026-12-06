"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import {
  ORBIT_BASE_RADIUS,
  ORBIT_RINGS,
  ORBIT_RING_GAP,
  SEVERITY_LABEL,
  SEVERITY_ORDER,
  easeOutCubic,
  orbitLayout,
  type IndicatorLink,
} from "@/components/command-center/chart-math";
import {
  ORBIT_THEMES,
  flowStreams,
  towerLayout,
  type ModuleFlowInput,
  type OrbitPalette,
} from "@/components/command-center/flow-math";
import { THEME_SNAP_EVENT } from "@/components/theme/theme-provider";
import type { GuardiansTheme } from "@/components/theme/theme-config";
import type { OrbitCase } from "@/features/command-center/stats";
import { SCAN_MODULE_LABEL } from "@/features/scan-history/labels";
import type { ScanSeverity, ScanSummaryModule } from "@/features/scan-history/summarize";

interface ThreatOrbitCanvasProps {
  cases: OrbitCase[];
  links: IndicatorLink[];
  modules: ModuleFlowInput[];
  totals: { scans: number; dangerous: number; activeCases: number };
  theme: GuardiansTheme;
  highlightedId: string | null;
  focusedId: string | null;
  highlightedModule: ScanSummaryModule | null;
  paused: boolean;
  /** Changing this number sends the camera back to the overview angle. */
  resetSignal: number;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
  onClearFocus: () => void;
  onModuleHover: (module: ScanSummaryModule | null) => void;
  className?: string;
}

interface NodeView {
  id: string;
  elevation: number;
  size: number;
  severity: ScanSeverity;
  group: THREE.Group;
  mesh: THREE.Mesh;
  hit: THREE.Mesh;
  halo: THREE.Mesh;
  haloMaterial: THREE.MeshBasicMaterial;
  stem: THREE.Line;
  spawnAt: number;
  ping: number;
  prevSweepDiff: number;
}

interface LinkView {
  from: NodeView;
  to: NodeView;
  line: THREE.Line;
  material: THREE.LineBasicMaterial;
  positions: Float32Array;
  pulse: THREE.Mesh;
  offset: number;
}

interface TowerView {
  module: ScanSummaryModule;
  group: THREE.Group;
  body: THREE.Mesh;
  bodyMaterial: THREE.ShaderMaterial;
  capMaterial: THREE.ShaderMaterial;
  beamMaterial: THREE.ShaderMaterial;
  cap: THREE.Mesh;
  edgeMaterial: THREE.LineBasicMaterial;
  height: number;
  top: THREE.Vector3;
}

interface StreamParticle {
  tower: number;
  t: number;
  speed: number;
  lift: number;
  danger: boolean;
}

interface OrbitApi {
  build: (cases: OrbitCase[], links: IndicatorLink[]) => void;
  buildTowers: (modules: ModuleFlowInput[]) => void;
  applyTheme: (theme: GuardiansTheme) => void;
  reset: () => void;
  nudge: (theta: number, polar: number) => void;
}

type PaintScope = "static" | "nodes" | "towers";

const FOV = 40;
const TAU = Math.PI * 2;
const OUTER_RADIUS = ORBIT_BASE_RADIUS + (ORBIT_RINGS.length - 1) * ORBIT_RING_GAP;
const BASE_POLAR = Math.atan2(1, 0.38);
const POLAR_MIN = 0.35;
const POLAR_MAX = 1.42;
const RING_POINTS = 129;
const ARC_POINTS = 33;
const SWEEP_WIDTH = 0.9;
const INTRO_SECONDS = 2.8;
const INTRO_NODE_DELAY = 1.3;
const STREAM_POOL = 160;
// Each stream particle draws a short comet tail of fading points behind it.
const TRAIL = 5;
const TRAIL_STEP = 0.016;
const EMISSIONS_PER_CASE = 2;
// Mirrors MAX_ORBIT_NODES in stats.ts, which cannot be imported at runtime here (it pulls node:crypto in).
const MAX_EMISSION_CASES = 40;
const DUST_COUNT = 500;
const DRAG_THRESHOLD_PX = 6;
const WIDE_ASPECT = 1.15;
const TOWER_MAX_HEIGHT = 2.2;
const TOWER_WIDTH = 0.44;
const BLOOM_STRENGTH = 0.55;
// Stable tower order so a tower never jumps position when the range changes and counts reorder.
const MODULE_ORDER: readonly ScanSummaryModule[] = [
  "osint_phishing",
  "qr_phishing",
  "web_security",
  "malware_scan",
  "os_hardening",
  "network_anomaly",
  "other",
];

const clamp01 = (value: number) => Math.min(Math.max(value, 0), 1);
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const positiveMod = (value: number, mod: number) => ((value % mod) + mod) % mod;

function bezier(out: THREE.Vector3, a: THREE.Vector3, control: THREE.Vector3, b: THREE.Vector3, t: number) {
  const u = 1 - t;
  return out.set(
    u * u * a.x + 2 * u * t * control.x + t * t * b.x,
    u * u * a.y + 2 * u * t * control.y + t * t * b.y,
    u * u * a.z + 2 * u * t * control.z + t * t * b.z,
  );
}

/** Overview framing: the tower row behind the orbit, the core, and the orbit's front edge all stay in frame. */
function overviewFraming(aspect: number, target: THREE.Vector3): number {
  const halfFov = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  target.set(0, 0.6, -1.2);
  const halfWidth = aspect >= WIDE_ASPECT ? 5 : OUTER_RADIUS + 0.8;
  return Math.max(10.5, halfWidth / (halfFov * Math.max(aspect, 0.4)));
}

function createSoftParticleTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 32;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const half = size / 2;
  const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.45, "rgba(255,255,255,0.85)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

const FLAT_VERTEX = /* glsl */ `
  varying vec2 vPos;
  varying vec2 vUv;
  void main() {
    vPos = position.xy;
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Ground: concentric rings and radial spokes drawn in the shader, plus a pulse wave travelling out from the core.
// In Light Mode, uFloorOpacity adds a subtle recessed mineral drafting-stage pedestal beneath the orbit.
const GROUND_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uWaveColor;
  uniform vec3 uFloorColor;
  uniform float uFloorOpacity;
  uniform float uRadius;
  uniform float uWave;
  uniform float uWaveStrength;
  uniform float uOpacity;
  varying vec2 vPos;
  float gridLine(float coord) {
    float width = fwidth(coord);
    float dist = abs(fract(coord + 0.5) - 0.5);
    return (1.0 - smoothstep(0.0, width * 1.2, dist)) * clamp(1.0 - width * 5.0, 0.0, 1.0);
  }
  void main() {
    float r = length(vPos);
    float ring = gridLine(r * 1.25);
    float spoke = gridLine(atan(vPos.y, vPos.x) / 6.2831853 * 24.0) * smoothstep(1.0, 1.6, r);
    float wave = exp(-pow((r - uWave) * 3.0, 2.0)) * uWaveStrength;
    float fade = smoothstep(uRadius, uRadius * 0.3, r);
    float disc = smoothstep(uRadius * 0.92, uRadius * 0.18, r) * uFloorOpacity;
    float lineAlpha = (max(ring * 0.55, spoke * 0.3) + wave * 0.5) * fade * uOpacity;
    float alpha = max(disc, lineAlpha);
    vec3 lineColor = mix(uColor, uWaveColor, clamp(wave * 1.6, 0.0, 1.0));
    vec3 finalColor = mix(uFloorColor, lineColor, clamp(lineAlpha / max(alpha, 0.001), 0.0, 1.0));
    gl_FragColor = vec4(finalColor, alpha);
  }
`;

// Soft floor contact shadow for Light Mode studio depth (zero opacity in Dark Mode).
const SHADOW_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float falloff = exp(-d * d * 4.2) * smoothstep(1.0, 0.2, d);
    gl_FragColor = vec4(uColor, falloff * uOpacity);
  }
`;

const FRESNEL_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vLocal;
  void main() {
    vLocal = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

// Hologram core: transparent center, bright rim (fresnel), with slow energy bands drifting across it.
const CORE_FRAGMENT = /* glsl */ `
  uniform vec3 uInner;
  uniform vec3 uRim;
  uniform float uTime;
  uniform float uOpacity;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vLocal;
  void main() {
    // Interpolated normals are not unit length; normalize and clamp so pow() never gets a negative base.
    float fresnel = pow(1.0 - clamp(abs(dot(normalize(vNormal), normalize(vView))), 0.0, 1.0), 2.2);
    float bands = 0.5 + 0.5 * sin(vLocal.y * 18.0 - uTime * 2.0);
    float alpha = (0.12 + fresnel * 0.85 + bands * 0.08) * uOpacity;
    gl_FragColor = vec4(mix(uInner, uRim, fresnel), alpha);
  }
`;

// Hologram tower: translucent body, brighter faces at grazing angles, and scanlines climbing upward.
const TOWER_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uEdge;
  uniform float uTime;
  uniform float uOpacity;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vLocal;
  void main() {
    float fresnel = pow(1.0 - clamp(abs(dot(normalize(vNormal), normalize(vView))), 0.0, 1.0), 1.6);
    float scan = smoothstep(0.85, 1.0, fract(vLocal.y * 7.0 - uTime * 0.9));
    float rim = smoothstep(0.42, 0.5, max(abs(vLocal.x), abs(vLocal.z)));
    float alpha = min((0.26 + fresnel * 0.28 + scan * 0.26 + rim * 0.24) * uOpacity, 0.92);
    gl_FragColor = vec4(mix(uColor, uEdge, clamp(fresnel + scan * 0.6, 0.0, 1.0)), alpha);
  }
`;

// Uplink beam above each tower: fades from the tower top into nothing.
const BEAM_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    gl_FragColor = vec4(uColor, pow(1.0 - vUv.y, 2.0) * uOpacity);
  }
`;

const SWEEP_VERTEX = /* glsl */ `
  varying vec2 vPos;
  void main() {
    vPos = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// The sector fades from transparent at its trailing edge to strongest at the leading edge, like a radar trail.
const SWEEP_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uWidth;
  uniform float uRadius;
  uniform float uOpacity;
  varying vec2 vPos;
  void main() {
    float angle = atan(vPos.y, vPos.x);
    if (angle < 0.0) angle += 6.2831853;
    float trail = pow(clamp(angle / uWidth, 0.0, 1.0), 2.6);
    float r = length(vPos) / uRadius;
    float alpha = trail * smoothstep(1.0, 0.8, r) * smoothstep(0.05, 0.3, r) * uOpacity;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

export function ThreatOrbitCanvas({
  cases,
  links,
  modules,
  totals,
  theme,
  highlightedId,
  focusedId,
  highlightedModule,
  paused,
  resetSignal,
  onHover,
  onSelect,
  onClearFocus,
  onModuleHover,
  className = "",
}: ThreatOrbitCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const caseLabelRef = useRef<HTMLDivElement | null>(null);
  const stageLabelRefs = useRef<Array<HTMLDivElement | null>>([]);
  const towerLabelRefs = useRef(new Map<ScanSummaryModule, HTMLDivElement>());
  const apiRef = useRef<OrbitApi | null>(null);
  const pausedRef = useRef(paused);
  const highlightRef = useRef(highlightedId);
  const focusRef = useRef(focusedId);
  const moduleRef = useRef(highlightedModule);
  const casesRef = useRef(cases);
  const linksRef = useRef(links);
  const modulesRef = useRef(modules);
  const themeRef = useRef(theme);
  const callbacksRef = useRef({ onHover, onSelect, onModuleHover });
  const [webglSupported, setWebglSupported] = useState(true);
  const [pointerOnNode, setPointerOnNode] = useState(false);

  callbacksRef.current = { onHover, onSelect, onModuleHover };
  casesRef.current = cases;
  linksRef.current = links;
  modulesRef.current = modules;
  themeRef.current = theme;
  pausedRef.current = paused;
  highlightRef.current = highlightedId;
  focusRef.current = focusedId;
  moduleRef.current = highlightedModule;

  const towerModules = [...modules].sort((a, b) => MODULE_ORDER.indexOf(a.module) - MODULE_ORDER.indexOf(b.module));

  useEffect(() => {
    const mount = mountRef.current;
    const caseLabel = caseLabelRef.current;
    if (!mount || !caseLabel) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    } catch {
      setWebglSupported(false);
      return;
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    const startWidth = Math.max(mount.clientWidth, 1);
    const startHeight = Math.max(mount.clientHeight, 1);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(startWidth, startHeight);
    renderer.domElement.style.display = "block";
    mount.appendChild(renderer.domElement);

    let palette: OrbitPalette = ORBIT_THEMES[themeRef.current];
    const scene = new THREE.Scene();
    const fog = new THREE.FogExp2(palette.background, 0.035);
    scene.fog = fog;
    const camera = new THREE.PerspectiveCamera(FOV, startWidth / startHeight, 0.1, 120);

    const composer = new EffectComposer(renderer);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(startWidth, startHeight);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(startWidth, startHeight), BLOOM_STRENGTH, 0.12, 0.55);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    // Every themed material registers a paint function, so a theme switch recolors the scene in place.
    const paints: Record<PaintScope, Array<(next: OrbitPalette) => void>> = { static: [], nodes: [], towers: [] };
    const paint = (scope: PaintScope, fn: (next: OrbitPalette) => void) => {
      paints[scope].push(fn);
      fn(palette);
    };
    const setGlow = (material: THREE.Material, next: OrbitPalette) => {
      const blending = next.glow ? THREE.AdditiveBlending : THREE.NormalBlending;
      if (material.blending !== blending) {
        material.blending = blending;
        material.needsUpdate = true;
      }
    };
    const fade = { transparent: true, depthWrite: false } as const;

    const disposables: Array<THREE.BufferGeometry | THREE.Material | THREE.Texture> = [];
    const track = <T extends THREE.BufferGeometry | THREE.Material | THREE.Texture>(item: T): T => {
      disposables.push(item);
      return item;
    };

    // Studio 3-point lighting gives Light Mode ceramic/architectural 3D volume; kept dim in Dark Mode so bloom stays identical.
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0xb2c4b9, 0.2);
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.2);
    keyLight.position.set(6, 11, 8);
    const rimLight = new THREE.DirectionalLight(0xd0e8da, 0.15);
    rimLight.position.set(-7, 5, -6);
    scene.add(hemiLight, keyLight, rimLight);

    const particleSprite = createSoftParticleTexture();
    if (particleSprite) track(particleSprite);

    const applyStudioMaterial = (mat: THREE.MeshStandardMaterial, hex: string, next: OrbitPalette, metal = 0.16, rough = 0.26) => {
      mat.color.set(hex);
      mat.emissive.set(hex);
      mat.emissiveIntensity = next.glow ? 1.0 : 0.14;
      mat.metalness = next.glow ? 0 : metal;
      mat.roughness = next.glow ? 1 : rough;
    };

    paint("static", (next) => {
      hemiLight.intensity = next.glow ? 0.2 : 1.15;
      keyLight.intensity = next.glow ? 0.2 : 1.45;
      rimLight.intensity = next.glow ? 0.15 : 0.72;
    });

    const groundRadius = OUTER_RADIUS + 4.5;
    const groundMaterial = track(
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color() },
          uWaveColor: { value: new THREE.Color() },
          uFloorColor: { value: new THREE.Color("#e4ebe6") },
          uFloorOpacity: { value: 0 },
          uRadius: { value: groundRadius },
          uWave: { value: 0 },
          uWaveStrength: { value: 0 },
          uOpacity: { value: 0 },
        },
        vertexShader: FLAT_VERTEX,
        fragmentShader: GROUND_FRAGMENT,
        ...fade,
      }),
    );
    paint("static", (next) => {
      (groundMaterial.uniforms.uColor!.value as THREE.Color).set(next.grid);
      (groundMaterial.uniforms.uWaveColor!.value as THREE.Color).set(next.core);
      groundMaterial.uniforms.uFloorOpacity!.value = next.glow ? 0 : 0.55;
      setGlow(groundMaterial, next);
    });
    const ground = new THREE.Mesh(track(new THREE.CircleGeometry(groundRadius, 96)), groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.01;
    scene.add(ground);

    const shadowGeometry = track(new THREE.PlaneGeometry(1, 1));
    const shadowMaterial = track(
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color("#173629") }, uOpacity: { value: 0 } },
        vertexShader: FLAT_VERTEX,
        fragmentShader: SHADOW_FRAGMENT,
        ...fade,
      }),
    );
    paint("static", (next) => {
      shadowMaterial.uniforms.uOpacity!.value = next.glow ? 0 : 0.24;
    });
    const coreShadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
    coreShadow.rotation.x = -Math.PI / 2;
    coreShadow.position.y = 0.003;
    coreShadow.scale.set(2.15, 2.15, 1);
    scene.add(coreShadow);

    // Stage 2, the analysis core: a bright seed inside a fresnel hologram shell, a wire lattice, and gyroscope rings.
    const coreSeedMaterial = track(new THREE.MeshStandardMaterial());
    const coreWireMaterial = track(new THREE.MeshBasicMaterial({ wireframe: true, ...fade, opacity: 0.55 }));
    const coreHoloMaterial = track(
      new THREE.ShaderMaterial({
        uniforms: { uInner: { value: new THREE.Color() }, uRim: { value: new THREE.Color() }, uTime: { value: 0 }, uOpacity: { value: 0 } },
        vertexShader: FRESNEL_VERTEX,
        fragmentShader: CORE_FRAGMENT,
        side: THREE.DoubleSide,
        ...fade,
      }),
    );
    const gyroMaterial = track(new THREE.MeshStandardMaterial({ ...fade, opacity: 0.45 }));
    paint("static", (next) => {
      applyStudioMaterial(coreSeedMaterial, next.coreInner, next, 0.25, 0.2);
      coreWireMaterial.color.set(next.core);
      coreWireMaterial.opacity = next.glow ? 0.55 : 0.72;
      (coreHoloMaterial.uniforms.uInner!.value as THREE.Color).set(next.core);
      (coreHoloMaterial.uniforms.uRim!.value as THREE.Color).set(next.coreInner);
      applyStudioMaterial(gyroMaterial, next.glow ? next.coreInner : next.core, next, 0.35, 0.25);
      gyroMaterial.opacity = next.glow ? 0.45 : 0.78;
      setGlow(coreWireMaterial, next);
      setGlow(coreHoloMaterial, next);
      setGlow(gyroMaterial, next);
    });
    const coreInner = new THREE.Mesh(track(new THREE.IcosahedronGeometry(0.2, 2)), coreSeedMaterial);
    const coreWire = new THREE.Mesh(track(new THREE.IcosahedronGeometry(0.42, 1)), coreWireMaterial);
    const coreHolo = new THREE.Mesh(track(new THREE.SphereGeometry(0.62, 48, 32)), coreHoloMaterial);
    const gyroRings = [0.82, 0.96, 1.1].map((radius) => new THREE.Mesh(track(new THREE.TorusGeometry(radius, 0.007, 6, 128)), gyroMaterial));
    scene.add(coreInner, coreWire, coreHolo, ...gyroRings);

    const ringMaterial = track(new THREE.LineBasicMaterial({ transparent: true, opacity: 0.95 }));
    paint("static", (next) => ringMaterial.color.set(next.ring));
    const ringLines: THREE.Line[] = [];
    const ringGroups = ORBIT_RINGS.map((_, ring) => {
      const radius = ORBIT_BASE_RADIUS + ring * ORBIT_RING_GAP;
      const points = Array.from({ length: RING_POINTS }, (_, i) => {
        const angle = (i / (RING_POINTS - 1)) * TAU;
        return new THREE.Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
      });
      const line = new THREE.Line(track(new THREE.BufferGeometry().setFromPoints(points)), ringMaterial);
      if (!reducedMotion) line.geometry.setDrawRange(0, 0);
      ringLines.push(line);
      scene.add(line);
      const group = new THREE.Group();
      scene.add(group);
      return group;
    });

    // Radar sweep: the sector lies in its local XY plane, laid flat, then spun around Y.
    const sweepGroup = new THREE.Group();
    const sweepPlane = new THREE.Group();
    sweepPlane.rotation.x = -Math.PI / 2;
    const sweepRadius = OUTER_RADIUS + 0.5;
    const sweepMaterial = track(
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color() },
          uWidth: { value: SWEEP_WIDTH },
          uRadius: { value: sweepRadius },
          uOpacity: { value: 0 },
        },
        vertexShader: SWEEP_VERTEX,
        fragmentShader: SWEEP_FRAGMENT,
        side: THREE.DoubleSide,
        ...fade,
      }),
    );
    const sweepEdgeMaterial = track(new THREE.LineBasicMaterial({ ...fade, opacity: 0 }));
    paint("static", (next) => {
      (sweepMaterial.uniforms.uColor!.value as THREE.Color).set(next.sweep);
      sweepEdgeMaterial.color.set(next.sweep);
      setGlow(sweepMaterial, next);
      setGlow(sweepEdgeMaterial, next);
    });
    sweepPlane.add(
      new THREE.Mesh(track(new THREE.CircleGeometry(sweepRadius, 64, 0, SWEEP_WIDTH)), sweepMaterial),
      new THREE.Line(
        track(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(0, 0, 0),
            new THREE.Vector3(Math.cos(SWEEP_WIDTH) * sweepRadius, Math.sin(SWEEP_WIDTH) * sweepRadius, 0),
          ]),
        ),
        sweepEdgeMaterial,
      ),
    );
    sweepGroup.add(sweepPlane);
    scene.add(sweepGroup);

    const dustPositions = new Float32Array(DUST_COUNT * 3);
    for (let i = 0; i < DUST_COUNT; i += 1) {
      const r = 5 + Math.random() * 9;
      const theta = Math.random() * TAU;
      const phi = Math.acos(2 * Math.random() - 1);
      dustPositions.set([r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi) * 0.5, r * Math.sin(phi) * Math.sin(theta)], i * 3);
    }
    const dustGeometry = track(new THREE.BufferGeometry());
    dustGeometry.setAttribute("position", new THREE.BufferAttribute(dustPositions, 3));
    const dustMaterial = track(
      new THREE.PointsMaterial({
        size: 0.045,
        map: particleSprite,
        alphaTest: 0.04,
        transparent: true,
        opacity: 0.5,
      }),
    );
    paint("static", (next) => {
      dustMaterial.color.set(next.dust);
      dustMaterial.size = next.glow ? 0.042 : 0.056;
    });
    const dust = new THREE.Points(dustGeometry, dustMaterial);
    scene.add(dust);

    // Stage 1 to 2: one particle stream per module, from its tower top into the core. Colors carry real data:
    // the share of flow-danger particles equals the module's share of high and critical scans.
    const streamPositions = new Float32Array(STREAM_POOL * TRAIL * 3);
    const streamColors = new Float32Array(STREAM_POOL * TRAIL * 4);
    const streamGeometry = track(new THREE.BufferGeometry());
    streamGeometry.setAttribute("position", new THREE.BufferAttribute(streamPositions, 3));
    streamGeometry.setAttribute("color", new THREE.BufferAttribute(streamColors, 4));
    streamGeometry.setDrawRange(0, 0);
    const streamMaterial = track(
      new THREE.PointsMaterial({
        size: 0.11,
        map: particleSprite,
        alphaTest: 0.04,
        vertexColors: true,
        ...fade,
      }),
    );
    const streamPoints = new THREE.Points(streamGeometry, streamMaterial);
    streamPoints.frustumCulled = false;
    scene.add(streamPoints);
    let streamParticles: StreamParticle[] = [];
    const paintStream = (next: OrbitPalette) => {
      const safe = new THREE.Color(next.flowSafe);
      const danger = new THREE.Color(next.flowDanger);
      streamParticles.forEach((particle, i) => {
        const color = particle.danger ? danger : safe;
        for (let k = 0; k < TRAIL; k += 1) streamColors.set([color.r, color.g, color.b, 1], (i * TRAIL + k) * 4);
      });
      streamGeometry.attributes.color!.needsUpdate = true;
      streamMaterial.size = next.glow ? 0.11 : 0.145;
      setGlow(streamMaterial, next);
    };
    paint("static", paintStream);

    // Stage 2 to 3: the core emits particles out to each active case, colored by the case's severity.
    const emissionPositions = new Float32Array(MAX_EMISSION_CASES * EMISSIONS_PER_CASE * 3);
    const emissionColors = new Float32Array(MAX_EMISSION_CASES * EMISSIONS_PER_CASE * 4);
    const emissionGeometry = track(new THREE.BufferGeometry());
    emissionGeometry.setAttribute("position", new THREE.BufferAttribute(emissionPositions, 3));
    emissionGeometry.setAttribute("color", new THREE.BufferAttribute(emissionColors, 4));
    emissionGeometry.setDrawRange(0, 0);
    const emissionMaterial = track(
      new THREE.PointsMaterial({
        size: 0.08,
        map: particleSprite,
        alphaTest: 0.04,
        vertexColors: true,
        ...fade,
      }),
    );
    const emissionPoints = new THREE.Points(emissionGeometry, emissionMaterial);
    emissionPoints.frustumCulled = false;
    scene.add(emissionPoints);

    const severityMaterials = Object.fromEntries(
      SEVERITY_ORDER.map((severity) => [severity, track(new THREE.MeshStandardMaterial())]),
    ) as Record<ScanSeverity, THREE.MeshStandardMaterial>;
    paint("static", (next) => {
      for (const severity of SEVERITY_ORDER) {
        applyStudioMaterial(severityMaterials[severity], next.severity[severity], next, 0.22, 0.24);
      }
      emissionMaterial.size = next.glow ? 0.08 : 0.115;
    });
    const nodeGeometry = track(new THREE.IcosahedronGeometry(1, 2));
    // Invisible but raycastable: small nodes get a larger hover target than their drawn size.
    const hitGeometry = track(new THREE.SphereGeometry(0.28, 8, 6));
    const hitMaterial = track(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    const haloGeometry = track(new THREE.RingGeometry(0.86, 1, 40));
    const stemMaterial = track(new THREE.LineBasicMaterial({ transparent: true, opacity: 0 }));
    const pulseGeometry = track(new THREE.SphereGeometry(0.045, 10, 8));
    const pulseMaterial = track(new THREE.MeshStandardMaterial());
    paint("static", (next) => {
      stemMaterial.color.set(next.ring);
      applyStudioMaterial(pulseMaterial, next.link, next, 0.3, 0.2);
    });

    const towerGeometry = track(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
    const beamGeometry = track(new THREE.CylinderGeometry(0.03, 0.16, 1.8, 16, 1, true).translate(0, 0.9, 0));
    const towerEdges = track(new THREE.EdgesGeometry(towerGeometry));
    const towerBaseGeometry = track(new THREE.RingGeometry(0.42, 0.47, 48));

    // Focus reticle: two camera-facing arcs that spin around the focused case.
    const reticle = new THREE.Group();
    const reticleSpin = new THREE.Group();
    const reticleMaterial = track(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, ...fade, opacity: 0.95 }));
    paint("static", (next) => {
      reticleMaterial.color.set(next.link);
      setGlow(reticleMaterial, next);
    });
    reticleSpin.add(
      new THREE.Mesh(track(new THREE.RingGeometry(0.92, 1, 32, 1, 0, 1.3)), reticleMaterial),
      new THREE.Mesh(track(new THREE.RingGeometry(0.92, 1, 32, 1, Math.PI, 1.3)), reticleMaterial),
    );
    reticle.add(reticleSpin);
    reticle.visible = false;
    scene.add(reticle);

    let nodes: NodeView[] = [];
    let nodeById = new Map<string, NodeView>();
    let linkViews: LinkView[] = [];
    let towers: TowerView[] = [];
    const nodeDisposables: Array<THREE.BufferGeometry | THREE.Material> = [];
    const towerDisposables: Array<THREE.BufferGeometry | THREE.Material> = [];
    let builtNodes = false;

    let elapsed = 0;
    let clock = 0;
    let last = 0;
    let spin = pausedRef.current ? 0 : 1;
    let sweepAngle = 0;
    let theta = 0;
    let polar = BASE_POLAR;
    let thetaVel = 0;
    let swayAmount = 0;
    let swayClock = 0;
    let lastBuildAt = 0;
    let visible = true;
    let dirty = true;
    let hoverId: string | null = null;
    let hoverModule: ScanSummaryModule | null = null;
    let pointer: THREE.Vector2 | null = null;
    let drag: { x: number; y: number; moved: boolean; pointerId: number } | null = null;
    let wide = camera.aspect >= WIDE_ASPECT;
    const overviewTarget = new THREE.Vector3();
    let overviewDistance = overviewFraming(camera.aspect, overviewTarget);
    let camRadius = overviewDistance;
    const camTarget = overviewTarget.clone();
    const desiredTarget = new THREE.Vector3();
    const ringAngles = ORBIT_RINGS.map((_, ring) => ring * 0.5);
    const raycaster = new THREE.Raycaster();
    const origin = new THREE.Vector3();
    const tmpA = new THREE.Vector3();
    const tmpB = new THREE.Vector3();
    const tmpC = new THREE.Vector3();
    const tmpD = new THREE.Vector3();

    const placeTowers = () => {
      const spots = towerLayout(towers.length, wide);
      towers.forEach((tower, index) => {
        const spot = spots[index]!;
        tower.group.position.set(spot.x, 0, spot.z);
        tower.top.set(spot.x, tower.height + 0.12, spot.z);
      });
    };

    const buildTowers = (nextModules: ModuleFlowInput[]) => {
      for (const tower of towers) tower.group.removeFromParent();
      for (const item of towerDisposables) item.dispose();
      towerDisposables.length = 0;
      paints.towers.length = 0;

      const ordered = [...nextModules].sort((a, b) => MODULE_ORDER.indexOf(a.module) - MODULE_ORDER.indexOf(b.module));
      const max = Math.max(1, ...ordered.map((entry) => entry.count));
      towers = ordered.map((entry) => {
        const height = entry.count > 0 ? 0.25 + (TOWER_MAX_HEIGHT - 0.25) * (entry.count / max) : 0.08;
        const capHeight = entry.dangerous > 0 ? Math.max(height * (entry.dangerous / entry.count), 0.07) : 0;
        const group = new THREE.Group();
        const bodyMaterial = new THREE.ShaderMaterial({
          uniforms: { uColor: { value: new THREE.Color() }, uEdge: { value: new THREE.Color() }, uTime: { value: 0 }, uOpacity: { value: 1 } },
          vertexShader: FRESNEL_VERTEX,
          fragmentShader: TOWER_FRAGMENT,
          ...fade,
        });
        const capMaterial = new THREE.ShaderMaterial({
          uniforms: { uColor: { value: new THREE.Color() }, uEdge: { value: new THREE.Color() }, uTime: { value: 0 }, uOpacity: { value: 1 } },
          vertexShader: FRESNEL_VERTEX,
          fragmentShader: TOWER_FRAGMENT,
          ...fade,
        });
        const beamMaterial = new THREE.ShaderMaterial({
          uniforms: { uColor: { value: new THREE.Color() }, uOpacity: { value: 0 } },
          vertexShader: FLAT_VERTEX,
          fragmentShader: BEAM_FRAGMENT,
          side: THREE.DoubleSide,
          ...fade,
        });
        const edgeMaterial = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.9 });
        const towerBaseMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, ...fade, opacity: 0.7 });
        towerDisposables.push(bodyMaterial, capMaterial, beamMaterial, edgeMaterial, towerBaseMaterial);
        const allDangerous = entry.count > 0 && entry.dangerous >= entry.count;
        paint("towers", (next) => {
          (bodyMaterial.uniforms.uColor!.value as THREE.Color).set(next.tower);
          (bodyMaterial.uniforms.uEdge!.value as THREE.Color).set(next.core);
          (capMaterial.uniforms.uColor!.value as THREE.Color).set(next.flowDanger).multiplyScalar(0.48);
          (capMaterial.uniforms.uEdge!.value as THREE.Color).set(next.flowDanger);
          (beamMaterial.uniforms.uColor!.value as THREE.Color).set(entry.dangerous > 0 ? next.flowDanger : next.core);
          edgeMaterial.color.set(allDangerous ? next.flowDanger : next.core);
          towerBaseMaterial.color.set(allDangerous ? next.flowDanger : next.core);
          setGlow(beamMaterial, next);
        });
        const safeHeight = Math.max(height - capHeight, 0);
        const body = new THREE.Mesh(towerGeometry, bodyMaterial);
        body.scale.set(TOWER_WIDTH, Math.max(safeHeight, 0.0001), TOWER_WIDTH);
        body.visible = safeHeight > 0.001;
        body.userData.module = entry.module;
        const cap = new THREE.Mesh(towerGeometry, capMaterial);
        cap.scale.set(TOWER_WIDTH, Math.max(capHeight, 0.0001), TOWER_WIDTH);
        cap.position.y = safeHeight;
        cap.visible = capHeight > 0;
        cap.userData.module = entry.module;
        const edges = new THREE.LineSegments(towerEdges, edgeMaterial);
        edges.scale.set(TOWER_WIDTH + 0.025, height, TOWER_WIDTH + 0.025);
        const base = new THREE.Mesh(towerBaseGeometry, towerBaseMaterial);
        base.rotation.x = -Math.PI / 2;
        base.position.y = 0.01;
        const towerShadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
        towerShadow.rotation.x = -Math.PI / 2;
        towerShadow.position.y = 0.004;
        towerShadow.scale.set(1.2, 1.2, 1);
        const beam = new THREE.Mesh(beamGeometry, beamMaterial);
        beam.position.y = height;
        beam.visible = entry.count > 0;
        group.add(body, cap, edges, base, towerShadow, beam);
        group.scale.y = reducedMotion ? 1 : 0.0001;
        scene.add(group);
        return { module: entry.module, group, body, bodyMaterial, capMaterial, beamMaterial, cap, edgeMaterial, height, top: new THREE.Vector3() };
      });
      placeTowers();

      const streams = flowStreams(ordered, STREAM_POOL);
      streamParticles = streams.flatMap((stream, tower) =>
        Array.from({ length: stream.particles }, (_, i) => ({
          tower,
          t: Math.random(),
          speed: 0.22 + Math.random() * 0.16,
          lift: 0.9 + Math.random() * 0.7,
          danger: i < stream.dangerousParticles,
        })),
      );
      streamGeometry.setDrawRange(0, streamParticles.length * TRAIL);
      paintStream(palette);
      dirty = true;
    };

    const build = (nextCases: OrbitCase[], nextLinks: IndicatorLink[]) => {
      const previousIds = new Set(nodes.map((node) => node.id));
      for (const node of nodes) {
        node.group.removeFromParent();
        node.stem.removeFromParent();
      }
      for (const link of linkViews) {
        link.line.removeFromParent();
        link.pulse.removeFromParent();
      }
      for (const item of nodeDisposables) item.dispose();
      nodeDisposables.length = 0;
      paints.nodes.length = 0;

      const severityById = new Map(nextCases.map((record) => [record.id, record.severity]));
      nodes = orbitLayout(nextCases).map((layout, index) => {
        const severity = severityById.get(layout.id) ?? "medium";
        const x = Math.cos(layout.angle) * layout.radius;
        const z = Math.sin(layout.angle) * layout.radius;
        const group = new THREE.Group();
        group.position.set(x, layout.elevation, z);

        const mesh = new THREE.Mesh(nodeGeometry, severityMaterials[severity]);
        const hit = new THREE.Mesh(hitGeometry, hitMaterial);
        hit.userData.id = layout.id;
        const haloMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, ...fade, opacity: 0 });
        nodeDisposables.push(haloMaterial);
        paint("nodes", (next) => {
          haloMaterial.color.set(next.severity[severity]);
          setGlow(haloMaterial, next);
        });
        const halo = new THREE.Mesh(haloGeometry, haloMaterial);
        halo.rotation.x = -Math.PI / 2;
        group.add(mesh, hit, halo);

        const stemGeometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, 0, z), new THREE.Vector3(x, layout.elevation, z)]);
        nodeDisposables.push(stemGeometry);
        const stem = new THREE.Line(stemGeometry, stemMaterial);
        const nodeShadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
        nodeShadow.rotation.x = -Math.PI / 2;
        nodeShadow.position.set(x, 0.005, z);
        const shadowSize = layout.size * 3.8 / (1 + layout.elevation * 0.22);
        nodeShadow.scale.set(shadowSize, shadowSize, 1);
        stem.add(nodeShadow);
        ringGroups[layout.ring]!.add(group, stem);

        const landed = previousIds.has(layout.id) || reducedMotion;
        mesh.scale.setScalar(landed ? layout.size : 0.0001);
        return {
          id: layout.id,
          elevation: layout.elevation,
          size: layout.size,
          severity,
          group,
          mesh,
          hit,
          halo,
          haloMaterial,
          stem,
          spawnAt: landed ? -Infinity : builtNodes ? elapsed + index * 0.02 : INTRO_NODE_DELAY + index * 0.035,
          ping: 0,
          prevSweepDiff: 0,
        };
      });
      nodeById = new Map(nodes.map((node) => [node.id, node]));

      linkViews = nextLinks.flatMap((link, index) => {
        const from = nodeById.get(link.from);
        const to = nodeById.get(link.to);
        if (!from || !to) return [];
        const positions = new Float32Array(ARC_POINTS * 3);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
        const material = new THREE.LineBasicMaterial({ ...fade, opacity: 0 });
        nodeDisposables.push(geometry, material);
        paint("nodes", (next) => {
          material.color.set(next.link);
          setGlow(material, next);
        });
        const line = new THREE.Line(geometry, material);
        line.frustumCulled = false;
        const pulse = new THREE.Mesh(pulseGeometry, pulseMaterial);
        scene.add(line, pulse);
        return [{ from, to, line, material, positions, pulse, offset: (index * 0.37) % 1 }];
      });

      const paintEmissions = (next: OrbitPalette) => {
        nodes.slice(0, MAX_EMISSION_CASES).forEach((node, n) => {
          const color = new THREE.Color(next.severity[node.severity]);
          for (let k = 0; k < EMISSIONS_PER_CASE; k += 1) emissionColors.set([color.r, color.g, color.b, 1], (n * EMISSIONS_PER_CASE + k) * 4);
        });
        emissionGeometry.attributes.color!.needsUpdate = true;
        setGlow(emissionMaterial, next);
      };
      paint("nodes", paintEmissions);
      emissionGeometry.setDrawRange(0, Math.min(nodes.length, MAX_EMISSION_CASES) * EMISSIONS_PER_CASE);

      builtNodes = true;
      lastBuildAt = elapsed;
      dirty = true;
    };

    const applyTheme = (next: GuardiansTheme) => {
      palette = ORBIT_THEMES[next];
      // The clear runs inside the composer's render target, where three writes the clear color sRGB-encoded,
      // and the OutputPass then encodes to sRGB again (measured: #0b0a09 came out as #3e3c38). Decoding once
      // up front cancels the extra encode, so the screen shows the palette color.
      const clear = new THREE.Color(palette.background);
      renderer.setClearColor(new THREE.Color().setRGB(clear.r, clear.g, clear.b, THREE.SRGBColorSpace), 1);
      fog.color.set(palette.background);
      bloom.enabled = palette.glow;
      for (const scope of Object.keys(paints) as PaintScope[]) for (const fn of paints[scope]) fn(palette);
      dirty = true;
    };
    applyTheme(themeRef.current);

    const pick = (ndc: THREE.Vector2): { id: string | null; module: ScanSummaryModule | null } => {
      raycaster.setFromCamera(ndc, camera);
      scene.updateMatrixWorld();
      const nodeHit = raycaster.intersectObjects(nodes.map((node) => node.hit), false)[0];
      if (nodeHit) return { id: (nodeHit.object.userData.id as string | undefined) ?? null, module: null };
      const towerHit = raycaster.intersectObjects(towers.flatMap((tower) => [tower.body, tower.cap]), false)[0];
      return { id: null, module: (towerHit?.object.userData.module as ScanSummaryModule | undefined) ?? null };
    };

    const setHover = (next: { id: string | null; module: ScanSummaryModule | null }) => {
      if (next.id !== hoverId) {
        hoverId = next.id;
        setPointerOnNode(next.id !== null);
        callbacksRef.current.onHover(next.id);
        dirty = true;
      }
      if (next.module !== hoverModule) {
        hoverModule = next.module;
        callbacksRef.current.onModuleHover(next.module);
        dirty = true;
      }
    };

    apiRef.current = {
      build,
      buildTowers,
      applyTheme,
      reset: () => {
        theta = 0;
        polar = BASE_POLAR;
        thetaVel = 0;
        dirty = true;
      },
      nudge: (dTheta, dPolar) => {
        thetaVel += dTheta * 0.12;
        polar = Math.min(Math.max(polar + dPolar, POLAR_MIN), POLAR_MAX);
        dirty = true;
      },
    };

    const handleThemeSnap = (event: Event) => {
      const next = (event as CustomEvent<{ theme?: GuardiansTheme }>).detail?.theme;
      if (next === "light" || next === "dark") applyTheme(next);
    };
    window.addEventListener(THEME_SNAP_EVENT, handleThemeSnap);

    const toNdc = (event: PointerEvent) => {
      const rect = mount.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -(((event.clientY - rect.top) / rect.height) * 2 - 1));
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      drag = { x: event.clientX, y: event.clientY, moved: false, pointerId: event.pointerId };
    };
    const handlePointerMove = (event: PointerEvent) => {
      pointer = toNdc(event);
      if (!drag) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      if (!drag.moved) {
        drag.moved = true;
        mount.setPointerCapture(drag.pointerId);
        setHover({ id: null, module: null });
      }
      theta -= dx * 0.007;
      polar = Math.min(Math.max(polar - dy * 0.005, POLAR_MIN), POLAR_MAX);
      thetaVel = -dx * 0.007;
      drag.x = event.clientX;
      drag.y = event.clientY;
      dirty = true;
    };
    const handlePointerUp = (event: PointerEvent) => {
      const wasClick = drag !== null && !drag.moved;
      if (drag?.moved && mount.hasPointerCapture(drag.pointerId)) mount.releasePointerCapture(drag.pointerId);
      drag = null;
      if (!wasClick) return;
      const ndc = toNdc(event);
      const hit = ndc ? pick(ndc) : null;
      if (hit?.id) callbacksRef.current.onSelect(hit.id);
    };
    const handlePointerCancel = () => {
      drag = null;
    };
    const handlePointerLeave = () => {
      pointer = null;
      if (!drag) setHover({ id: null, module: null });
    };

    mount.addEventListener("pointerdown", handlePointerDown);
    mount.addEventListener("pointermove", handlePointerMove);
    mount.addEventListener("pointerup", handlePointerUp);
    mount.addEventListener("pointercancel", handlePointerCancel);
    mount.addEventListener("pointerleave", handlePointerLeave);

    const placeLabel = (element: HTMLElement | null | undefined, world: THREE.Vector3, show: boolean, lift = "-50%", shift = "-50%") => {
      if (!element) return;
      tmpD.copy(world).project(camera);
      const onScreen = show && tmpD.z < 1 && Math.abs(tmpD.x) < 1.05 && Math.abs(tmpD.y) < 1.05;
      element.style.opacity = onScreen ? "1" : "0";
      if (!onScreen) return;
      const y = (-tmpD.y * 0.5 + 0.5) * mount.clientHeight;
      // Keep the whole label inside the viewport, so edge anchors on narrow screens do not clip it.
      const width = element.offsetWidth;
      const shiftFraction = shift === "-100%" ? -1 : shift === "0%" ? 0 : -0.5;
      const anchorX = (tmpD.x * 0.5 + 0.5) * mount.clientWidth + shiftFraction * width;
      const x = Math.min(Math.max(anchorX, 6), Math.max(mount.clientWidth - width - 6, 6));
      element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(0, ${lift})`;
    };

    let frameId = 0;
    const animate = (now: number) => {
      frameId = window.requestAnimationFrame(animate);
      if (document.hidden || !visible) {
        last = 0;
        return;
      }
      const dt = last > 0 ? Math.min(now - last, 64) / 1000 : 1 / 60;
      last = now;
      elapsed += dt;

      const isPaused = pausedRef.current;
      const motion = isPaused ? 0 : dt;
      clock += motion;
      const focusNode = focusRef.current ? nodeById.get(focusRef.current) : undefined;
      const emphasisId = hoverId ?? highlightRef.current ?? focusRef.current;
      const emphasisModule = hoverModule ?? moduleRef.current;
      const intro = reducedMotion ? 1 : clamp01(elapsed / INTRO_SECONDS);
      const introEase = easeInOutCubic(intro);
      const ease = (rate: number) => 1 - Math.exp(-dt * rate);
      const glowScale = palette.glow ? 1 : 0.95;

      // Rings slow to a stop while a case is focused, so the focused node holds still under the reticle.
      spin += ((focusNode || isPaused ? 0 : 1) - spin) * ease(2.5);
      ringGroups.forEach((group, ring) => {
        ringAngles[ring]! += dt * spin * (0.12 / (ring + 1));
        group.rotation.y = ringAngles[ring]!;
        const drawn = reducedMotion ? 1 : clamp01((elapsed - 0.5 - ring * 0.12) / 0.7);
        ringLines[ring]!.geometry.setDrawRange(0, Math.floor(RING_POINTS * easeOutCubic(drawn)));
      });

      const sceneFade = reducedMotion ? 1 : clamp01((elapsed - 0.4) / 1);
      const wavePhase = positiveMod(clock, 4) / 4;
      groundMaterial.uniforms.uOpacity!.value = (palette.glow ? 0.3 : 0.92) * sceneFade;
      groundMaterial.uniforms.uWave!.value = 0.6 + wavePhase * (OUTER_RADIUS + 2.5);
      groundMaterial.uniforms.uWaveStrength!.value = isPaused ? 0 : (1 - wavePhase) ** 1.5 * glowScale;
      sweepAngle += motion * 0.6;
      sweepGroup.rotation.y = sweepAngle;
      // A frozen sweep reads as a stray wedge, so it fades back while the orbit is paused.
      sweepMaterial.uniforms.uOpacity!.value = (palette.glow ? 0.3 : 0.28) * sceneFade * (1 - (1 - spin) * 0.7);
      sweepEdgeMaterial.opacity = (palette.glow ? 0.65 : 0.84) * sceneFade;
      dust.rotation.y = clock * 0.01;
      dustMaterial.opacity = (palette.glow ? 0.5 : 0.68) * sceneFade;

      coreWire.rotation.y = clock * 0.3;
      coreWire.rotation.x = clock * 0.1;
      const coreIn = reducedMotion ? 1 : easeOutCubic(clamp01((elapsed - 0.2) / 0.8));
      coreInner.scale.setScalar((1 + Math.sin(clock * 2.4) * 0.08) * coreIn);
      coreHolo.scale.setScalar((1 + Math.sin(clock * 1.2) * 0.025) * coreIn);
      coreShadow.scale.setScalar(Math.max((2.15 + Math.sin(clock * 1.2) * 0.06) * coreIn, 0.0001));
      coreHoloMaterial.uniforms.uTime!.value = clock;
      coreHoloMaterial.uniforms.uOpacity!.value = (palette.glow ? 0.6 : 0.88) * coreIn;
      gyroRings.forEach((ring, index) => {
        ring.rotation.x = Math.PI / 2 + Math.sin(clock * 0.4 + index * 2.1) * (0.5 + index * 0.25);
        ring.rotation.y = clock * (0.5 - index * 0.18);
        ring.scale.setScalar(coreIn);
      });

      // Stage 1: towers grow in, then their streams start flowing toward the core.
      const towersFade = reducedMotion ? 1 : clamp01((elapsed - 0.3) / 0.9);
      towers.forEach((tower, index) => {
        const grow = reducedMotion ? 1 : easeOutCubic(clamp01((elapsed - 0.3 - index * 0.08) / 0.8));
        tower.group.scale.y = Math.max(grow, 0.0001);
        const dim = emphasisModule !== null && emphasisModule !== tower.module;
        const bodyOpacity = tower.bodyMaterial.uniforms.uOpacity!;
        const targetBody = dim ? 0.25 : palette.glow ? 1 : 1.15;
        bodyOpacity.value = (bodyOpacity.value as number) + (targetBody - (bodyOpacity.value as number)) * ease(8);
        tower.bodyMaterial.uniforms.uTime!.value = clock;
        tower.capMaterial.uniforms.uOpacity!.value = bodyOpacity.value;
        tower.capMaterial.uniforms.uTime!.value = clock;
        tower.beamMaterial.uniforms.uOpacity!.value = (dim ? 0.04 : (palette.glow ? 0.3 : 0.48) * (0.85 + Math.sin(clock * 3 + index) * 0.15)) * grow;
        tower.edgeMaterial.opacity += ((dim ? 0.2 : 0.9) - tower.edgeMaterial.opacity) * ease(8);
      });

      const flowFade = reducedMotion ? 1 : clamp01((elapsed - 1) / 0.8);
      streamParticles.forEach((particle, i) => {
        const tower = towers[particle.tower];
        if (!tower) return;
        particle.t += motion * particle.speed;
        if (particle.t > 1) particle.t -= 1;
        tmpC.addVectors(tower.top, origin).multiplyScalar(0.5);
        tmpC.y += particle.lift;
        const dim = emphasisModule !== null && emphasisModule !== tower.module;
        for (let k = 0; k < TRAIL; k += 1) {
          const t = Math.max(particle.t - k * TRAIL_STEP, 0);
          bezier(tmpA, tower.top, tmpC, origin, t);
          const slot = i * TRAIL + k;
          streamPositions.set([tmpA.x, tmpA.y, tmpA.z], slot * 3);
          // Particles fade in leaving the tower and out entering the core, so the stream has no hard ends.
          const ends = Math.min(t / 0.12, (1 - t) / 0.12, 1);
          streamColors[slot * 4 + 3] = (dim ? 0.1 : 1) * ends * flowFade * (1 - k / TRAIL) ** 1.6;
        }
      });
      streamGeometry.attributes.position!.needsUpdate = true;
      streamGeometry.attributes.color!.needsUpdate = true;

      scene.updateMatrixWorld();
      const sweepEdge = SWEEP_WIDTH + sweepAngle;
      let settling = false;
      nodes.forEach((node, n) => {
        const landing = reducedMotion ? 1 : clamp01((elapsed - node.spawnAt) / 0.7);
        const landed = easeOutCubic(landing);
        if (landing < 1) settling = true;
        node.group.position.y = node.elevation + (1 - landed) * 2.4;

        node.group.getWorldPosition(tmpA);
        const diff = positiveMod(sweepEdge - Math.atan2(-tmpA.z, tmpA.x), TAU);
        if (!isPaused && diff < node.prevSweepDiff - Math.PI) node.ping = 1;
        node.prevSweepDiff = diff;
        node.ping = Math.max(0, node.ping - dt * 0.9);
        if (node.ping > 0) settling = true;

        const emphasis = node.id === emphasisId;
        const targetScale = Math.max(node.size * landed * (emphasis ? 1.7 : 1) * (1 + node.ping * 0.3), 0.0001);
        node.mesh.scale.setScalar(node.mesh.scale.x + (targetScale - node.mesh.scale.x) * ease(10));

        const critical = node.severity === "critical";
        const critPulse = critical ? (isPaused ? 0.18 : 0.18 + Math.sin(clock * 2.2) * 0.1) : 0;
        node.haloMaterial.opacity = Math.max(critPulse, node.ping * 0.7) * landed;
        const spread = node.ping > 0 ? 1 + (1 - node.ping) * 1.6 : 1.1 + Math.sin(clock * 2.2) * 0.1;
        node.halo.scale.setScalar(node.size * 2.2 * spread);

        for (let k = 0; k < EMISSIONS_PER_CASE && n < MAX_EMISSION_CASES; k += 1) {
          const index = n * EMISSIONS_PER_CASE + k;
          const t = positiveMod(clock * (0.25 + node.elevation * 0.25) + k / EMISSIONS_PER_CASE + n * 0.13, 1);
          tmpB.copy(tmpA).multiplyScalar(t);
          tmpB.y = tmpA.y * t * t;
          emissionPositions.set([tmpB.x, tmpB.y, tmpB.z], index * 3);
          const dim = emphasisId !== null && emphasisId !== node.id;
          emissionColors[index * 4 + 3] = Math.min(t / 0.15, (1 - t) / 0.15, 1) * landed * (dim ? 0.15 : 0.85);
        }
      });
      emissionGeometry.attributes.position!.needsUpdate = true;
      emissionGeometry.attributes.color!.needsUpdate = true;
      stemMaterial.opacity = 0.6 * (reducedMotion ? 1 : clamp01((elapsed - INTRO_NODE_DELAY - 0.6) / 0.5));

      const linkFade = reducedMotion ? 1 : clamp01((elapsed - INTRO_NODE_DELAY - 0.9) / 0.7);
      for (const link of linkViews) {
        link.from.group.getWorldPosition(tmpA);
        link.to.group.getWorldPosition(tmpB);
        tmpC.addVectors(tmpA, tmpB).multiplyScalar(0.5);
        tmpC.y += 0.5 + tmpA.distanceTo(tmpB) * 0.22;
        for (let i = 0; i < ARC_POINTS; i += 1) {
          bezier(tmpD, tmpA, tmpC, tmpB, i / (ARC_POINTS - 1));
          link.positions.set([tmpD.x, tmpD.y, tmpD.z], i * 3);
        }
        link.line.geometry.attributes.position!.needsUpdate = true;
        const active = !emphasisId || link.from.id === emphasisId || link.to.id === emphasisId;
        link.material.opacity = linkFade * (active ? 0.85 : 0.1);
        bezier(link.pulse.position, tmpA, tmpC, tmpB, positiveMod(clock * 0.4 + link.offset, 1));
        link.pulse.visible = active && linkFade > 0.5;
      }

      if (pointer && !drag) setHover(pick(pointer));

      if (!drag) {
        theta += thetaVel;
        thetaVel *= Math.exp(-dt * 3.5);
      }
      // A gentle sway around the overview angle instead of a full turn, so the left-to-right flow stays readable.
      swayAmount += ((focusNode || isPaused || intro < 1 ? 0 : 1) - swayAmount) * ease(1.5);
      swayClock += dt * swayAmount;
      const viewTheta = theta + Math.sin(swayClock * 0.18) * 0.22 * swayAmount;
      const desiredRadius = focusNode ? overviewDistance * 0.45 : overviewDistance;
      if (focusNode) focusNode.group.getWorldPosition(desiredTarget);
      else desiredTarget.copy(overviewTarget);
      camRadius += (desiredRadius - camRadius) * ease(2.6);
      camTarget.lerp(desiredTarget, ease(2.6));
      const phi = THREE.MathUtils.lerp(0.1, polar, introEase);
      const radius = camRadius * THREE.MathUtils.lerp(1.45, 1, introEase);
      camera.position.set(
        camTarget.x + radius * Math.sin(phi) * Math.sin(viewTheta),
        camTarget.y + radius * Math.cos(phi),
        camTarget.z + radius * Math.sin(phi) * Math.cos(viewTheta),
      );
      camera.lookAt(camTarget);

      reticle.visible = Boolean(focusNode);
      if (focusNode) {
        focusNode.group.getWorldPosition(reticle.position);
        reticle.quaternion.copy(camera.quaternion);
        reticle.scale.setScalar(focusNode.size * 3.2);
        reticleSpin.rotation.z = elapsed * 1.2;
      }

      // HTML labels pinned to 3D anchors: flow stages, module towers, and the emphasized case.
      // Narrow viewports skip the stage labels: the header KPIs right above already name the three stages.
      const stagesShown = wide && !focusNode && intro >= 0.6;
      if (towers.length > 0) {
        tmpA.set(0, 0, 0);
        for (const tower of towers) tmpA.add(tower.group.position);
        tmpA.divideScalar(towers.length);
        tmpA.y = TOWER_MAX_HEIGHT + 0.9;
        placeLabel(stageLabelRefs.current[0], tmpA, stagesShown, "-100%");
      }
      // Left of the core: above it sit the tower labels, and below it the nearest (largest) cases.
      placeLabel(stageLabelRefs.current[1], tmpB.set(-1.05, 0.1, 0), stagesShown, "-50%", "-100%");
      placeLabel(
        stageLabelRefs.current[2],
        tmpB.set(OUTER_RADIUS * 0.85, 0.9, OUTER_RADIUS * 0.55),
        stagesShown,
        "-100%",
      );
      for (const tower of towers) {
        tmpB.copy(tower.group.position);
        tmpB.y = -0.15;
        placeLabel(towerLabelRefs.current.get(tower.module), tmpB, !focusNode && towersFade > 0.5, "0%");
      }

      const labelNode = emphasisId ? nodeById.get(emphasisId) : undefined;
      const labelCase = labelNode ? casesRef.current.find((record) => record.id === labelNode.id) : undefined;
      if (labelNode && labelCase && labelNode.mesh.scale.x > labelNode.size * 0.5) {
        const text = `${labelCase.code} · ${SEVERITY_LABEL[labelCase.severity]}`;
        if (caseLabel.textContent !== text) caseLabel.textContent = text;
        placeLabel(caseLabel, labelNode.group.getWorldPosition(tmpA), true, "-170%");
      } else {
        caseLabel.style.opacity = "0";
      }

      const cameraSettled =
        Math.abs(thetaVel) < 1e-4 && Math.abs(desiredRadius - camRadius) < 1e-3 && camTarget.distanceTo(desiredTarget) < 1e-3;
      const idle = isPaused && !dirty && !drag && !settling && cameraSettled && spin < 1e-3 && intro >= 1 && elapsed - lastBuildAt > 1.5;
      if (idle) return;
      composer.render(dt);
      dirty = false;
    };
    frameId = window.requestAnimationFrame(animate);

    const resizeObserver = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const width = Math.max(entry.contentRect.width, 1);
      const height = Math.max(entry.contentRect.height, 1);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      composer.setSize(width, height);
      overviewDistance = overviewFraming(camera.aspect, overviewTarget);
      const nextWide = camera.aspect >= WIDE_ASPECT;
      if (nextWide !== wide) {
        wide = nextWide;
        placeTowers();
      }
      dirty = true;
    });
    resizeObserver.observe(mount);

    const intersectionObserver = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true;
    });
    intersectionObserver.observe(mount);

    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener(THEME_SNAP_EVENT, handleThemeSnap);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      mount.removeEventListener("pointerdown", handlePointerDown);
      mount.removeEventListener("pointermove", handlePointerMove);
      mount.removeEventListener("pointerup", handlePointerUp);
      mount.removeEventListener("pointercancel", handlePointerCancel);
      mount.removeEventListener("pointerleave", handlePointerLeave);
      apiRef.current = null;
      for (const item of nodeDisposables) item.dispose();
      for (const item of towerDisposables) item.dispose();
      for (const item of disposables) item.dispose();
      bloom.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, []);

  // Rebuild scene objects only when their data actually changes, not on every refresh.
  const caseSignature = cases.map((record) => `${record.id}:${record.severity}:${record.sourceModule}`).join("|");
  const linkSignature = links.map((link) => `${link.from}>${link.to}`).join("|");
  const moduleSignature = modules.map((entry) => `${entry.module}:${entry.count}:${entry.dangerous}`).join("|");

  useEffect(() => {
    apiRef.current?.build(casesRef.current, linksRef.current);
  }, [caseSignature, linkSignature, webglSupported]);

  useEffect(() => {
    apiRef.current?.buildTowers(modulesRef.current);
  }, [moduleSignature, webglSupported]);

  useEffect(() => {
    apiRef.current?.applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (resetSignal > 0) apiRef.current?.reset();
  }, [resetSignal]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = 0.35;
    if (event.key === "ArrowLeft") apiRef.current?.nudge(step, 0);
    else if (event.key === "ArrowRight") apiRef.current?.nudge(-step, 0);
    else if (event.key === "ArrowUp") apiRef.current?.nudge(0, -0.12);
    else if (event.key === "ArrowDown") apiRef.current?.nudge(0, 0.12);
    else if (event.key === "Escape" && focusedId) onClearFocus();
    else if (event.key === "Enter" && cases.length > 0) {
      // Cases arrive most severe first, so Enter opens the gravest case, then walks down the list.
      const current = cases.findIndex((record) => record.id === focusedId);
      const next = cases[(current + 1) % cases.length];
      if (next) onSelect(next.id);
    } else return;
    event.preventDefault();
  }

  if (!webglSupported) {
    return (
      <div className={`flex flex-col gap-3 overflow-y-auto p-4 pt-16 text-sm ${className}`}>
        <p className="text-stone">Browser ini tidak bisa menampilkan peta 3D. Kasus aktif tetap bisa dibuka dari daftar ini.</p>
        {cases.length === 0 ? (
          <p className="font-semibold text-ink">Tidak ada kasus aktif.</p>
        ) : (
          <ul aria-label="Kasus aktif" className="divide-y divide-hairline rounded-md border border-hairline bg-surface">
            {cases.map((record) => (
              <li key={record.id}>
                <button
                  type="button"
                  aria-pressed={record.id === focusedId}
                  onClick={() => onSelect(record.id)}
                  className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left hover:bg-[var(--table-row-hover)] aria-pressed:bg-[var(--table-row-hover)] aria-pressed:font-semibold"
                >
                  <span className="font-mono-data shrink-0 text-xs font-bold text-terracotta">{record.code}</span>
                  <span className="min-w-0 flex-1 truncate text-ink">{record.title}</span>
                  <span className="shrink-0 text-xs text-stone">{SEVERITY_LABEL[record.severity]}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  const labelBase =
    "pointer-events-none absolute top-0 left-0 rounded border border-hairline bg-[color-mix(in_srgb,var(--bg-surface)_88%,transparent)] px-2 py-1 whitespace-nowrap text-ink opacity-0 transition-opacity duration-200";
  const stages = [
    { step: "1", label: "Diperiksa", value: `${totals.scans}` },
    { step: "2", label: "Dianalisis", value: `${totals.dangerous} berbahaya` },
    { step: "3", label: "Jadi kasus", value: `${totals.activeCases}` },
  ];

  return (
    <div className={`relative w-full overflow-hidden ${className}`}>
      <div
        ref={mountRef}
        tabIndex={0}
        role="img"
        aria-label={`Peta 3D alur keamanan. Tahap 1: ${totals.scans} tautan, berkas, dan perangkat diperiksa oleh menara alat pemeriksa. Tahap 2: ${totals.dangerous} di antaranya berbahaya. Tahap 3: ${totals.activeCases} kasus terbuka, tampil sebagai titik; makin tinggi titiknya makin gawat. ${links.length} garis menghubungkan kasus dari sumber yang sama. Tekan Enter untuk membuka kasus paling gawat lalu kasus berikutnya, panah untuk memutar peta, Escape untuk kembali.`}
        onKeyDown={handleKeyDown}
        className={`absolute inset-0 touch-pan-y select-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent-primary)] ${
          pointerOnNode ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"
        }`}
      />
      {stages.map((stage, index) => (
        <div
          key={stage.step}
          ref={(element) => {
            stageLabelRefs.current[index] = element;
          }}
          aria-hidden="true"
          className={`${labelBase} flex items-center gap-1.5 text-[11px]`}
        >
          <span className="font-mono-data inline-flex h-4 w-4 items-center justify-center rounded-sm bg-[var(--accent-primary)] text-[10px] font-bold text-[var(--accent-fg)]">
            {stage.step}
          </span>
          <span className="font-semibold">{stage.label}</span>
          <span className="font-mono-data text-stone tabular-nums">{stage.value}</span>
        </div>
      ))}
      {towerModules.map((entry) => (
        <div
          key={entry.module}
          ref={(element) => {
            if (element) towerLabelRefs.current.set(entry.module, element);
            else towerLabelRefs.current.delete(entry.module);
          }}
          aria-hidden="true"
          className={`${labelBase} px-1.5 py-0.5 text-[10px] ${highlightedModule === entry.module ? "border-[var(--accent-primary)]" : ""}`}
        >
          <span className="hidden sm:inline">{SCAN_MODULE_LABEL[entry.module]} </span>
          <span className="font-mono-data font-semibold tabular-nums">{entry.count}</span>
        </div>
      ))}
      <div ref={caseLabelRef} aria-hidden="true" className={`${labelBase} font-mono-data text-[11px] font-semibold`} />
    </div>
  );
}
