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
      label: "OSINT & Phishing",
      colorHex: 0x38bdf8,
      theta: 0.35,
      phi: 1.15,
    },
    {
      moduleKey: "malware-scan",
      label: "Malware Sandbox",
      colorHex: 0xf59e0b,
      theta: 1.92,
      phi: 1.38,
    },
    {
      moduleKey: "web-security",
      label: "Web Security",
      colorHex: 0xf59e0b,
      theta: 3.48,
      phi: 1.08,
    },
    {
      moduleKey: "network-anomaly",
      label: "SIEM Anomaly (Local)",
      colorHex: 0x14b8a6,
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
