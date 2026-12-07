export interface OrbitalModuleNode {
  moduleKey:
    | "osint-phishing"
    | "malware-scan"
    | "web-security"
    | "network-anomaly";
  label: string;
  colorHex: number;
  position: [number, number, number];
}

export function createOrbitalModuleNodes(radius = 2.35): OrbitalModuleNode[] {
  const safeRadius = Number.isFinite(radius) && radius > 0.5 ? radius : 2.35;

  const specs: Array<{
    moduleKey: OrbitalModuleNode["moduleKey"];
    label: string;
    colorHex: number;
    theta: number;
    phi: number;
  }> = [
    {
      moduleKey: "osint-phishing",
      label: "OSINT & Phising",
      colorHex: 0x9e3d2f,
      theta: 0.35,
      phi: 1.15,
    },
    {
      moduleKey: "malware-scan",
      label: "Malware Sandbox",
      colorHex: 0x9c6b27,
      theta: 1.92,
      phi: 1.38,
    },
    {
      moduleKey: "web-security",
      label: "Web Security",
      colorHex: 0x6b6359,
      theta: 3.48,
      phi: 1.08,
    },
    {
      moduleKey: "network-anomaly",
      label: "SIEM Anomaly (Local)",
      colorHex: 0x2a5639,
      theta: 5.05,
      phi: 1.42,
    },
  ];

  return specs.map((spec) => {
    const x = safeRadius * Math.sin(spec.phi) * Math.cos(spec.theta);
    const y = safeRadius * Math.cos(spec.phi);
    const z = safeRadius * Math.sin(spec.phi) * Math.sin(spec.theta);
    return {
      moduleKey: spec.moduleKey,
      label: spec.label,
      colorHex: spec.colorHex,
      position: [
        Number(x.toFixed(4)),
        Number(y.toFixed(4)),
        Number(z.toFixed(4)),
      ],
    };
  });
}

export function clampPointerParallax(
  normalizedX: number,
  normalizedY: number,
  maxRadians = 0.32,
): { rotX: number; rotY: number } {
  if (
    !Number.isFinite(normalizedX) ||
    !Number.isFinite(normalizedY) ||
    !Number.isFinite(maxRadians)
  ) {
    return { rotX: 0, rotY: 0 };
  }

  const limit = Math.abs(maxRadians);
  const clampedX = Math.max(-1, Math.min(1, normalizedX));
  const clampedY = Math.max(-1, Math.min(1, normalizedY));

  return {
    rotX: Number((clampedY * limit).toFixed(4)),
    rotY: Number((clampedX * limit).toFixed(4)),
  };
}

/**
 * Frame-rate-independent exponential smoothing factor for silky 3D theme transitions.
 * Clamps deltaMs to avoid visual jumps after background tab suspension.
 */
export function computeSmoothBlendFactor(deltaMs: number, speed = 6.2): number {
  if (!Number.isFinite(deltaMs) || deltaMs <= 0 || !Number.isFinite(speed) || speed <= 0) {
    return 0;
  }
  const clampedSeconds = Math.min(deltaMs, 100) / 1000;
  return 1 - Math.exp(-clampedSeconds * speed);
}

export interface StageQuality {
  lite: boolean;
  pixelRatio: number;
  antialias: boolean;
  frameIntervalMs: number;
  fluidDetail: number;
  starCount: number;
}

/**
 * Phones throttle under the full scene (measured: 12-17 fps while scrolling the landing page on
 * CPU-throttled mobile profiles), so touch devices and machines with 4 or fewer threads get a lighter
 * scene: 1x resolution, ~30 fps, a coarser morphing core and half the stars.
 */
export function resolveStageQuality(env: {
  devicePixelRatio: number;
  coarsePointer: boolean;
  cores: number | undefined;
}): StageQuality {
  const dpr = Number.isFinite(env.devicePixelRatio) && env.devicePixelRatio > 0 ? env.devicePixelRatio : 1;
  const lite = env.coarsePointer || (env.cores !== undefined && env.cores <= 4);
  if (lite) {
    return { lite, pixelRatio: 1, antialias: false, frameIntervalMs: 33, fluidDetail: 2, starCount: 160 };
  }
  return {
    lite,
    pixelRatio: Math.min(dpr, 1.25),
    antialias: dpr < 1.25,
    frameIntervalMs: 20,
    fluidDetail: 4,
    starCount: 320,
  };
}

export function scrollFraction(scrollY: number, maxScroll: number): number {
  if (maxScroll <= 0) return scrollY > 0 ? 1 : 0;
  return Math.min(1, Math.max(0, scrollY / maxScroll));
}
