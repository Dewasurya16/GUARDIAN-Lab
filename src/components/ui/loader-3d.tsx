"use client";

/**
 * Hardware-accelerated CSS 3D architectural wireframe loaders.
 * Zero WebGL overhead, zero neon glow, pure terracotta & mineral stone hairlines.
 */
export function Gyro3DSpinner({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`loader3d-scene relative inline-flex shrink-0 items-center justify-center ${className}`}
    >
      <span className="loader3d-ring-1 absolute inset-0 rounded-full border-[1.5px] border-current border-t-transparent border-r-transparent" />
      <span className="loader3d-ring-2 absolute inset-0 rounded-full border-[1.5px] border-current border-b-transparent border-l-transparent opacity-70" />
      <span className="h-[26%] w-[26%] rounded-full bg-current" />
    </span>
  );
}

export function Holo3DCubeLoader({
  size = "md",
  label,
  sublabel,
}: {
  size?: "sm" | "md" | "lg";
  label?: string;
  sublabel?: string;
}) {
  const cubeDim = size === "sm" ? 20 : size === "lg" ? 40 : 28;
  const half = cubeDim / 2;
  const stageClass =
    size === "sm"
      ? "h-10 w-10"
      : size === "lg"
        ? "h-24 w-24"
        : "h-16 w-16";

  const faceStyleBase = {
    width: `${cubeDim}px`,
    height: `${cubeDim}px`,
  };

  return (
    <div className="flex items-center gap-4">
      <div
        aria-hidden="true"
        className={`loader3d-scene relative flex shrink-0 items-center justify-center ${stageClass}`}
      >
        <span className="loader3d-ring-1 absolute inset-0 rounded-full border border-terracotta border-t-transparent" />
        <span className="loader3d-ring-2 absolute inset-1 rounded-full border border-stone border-b-transparent opacity-75" />
        <span className="loader3d-ring-3 absolute inset-2 rounded-full border border-hairline border-l-transparent" />

        <div
          className="loader3d-cube relative"
          style={{ width: `${cubeDim}px`, height: `${cubeDim}px` }}
        >
          <span
            className="absolute inset-0 border border-terracotta bg-[var(--accent-tint-bg)] opacity-75"
            style={{ ...faceStyleBase, transform: `translateZ(${half}px)` }}
          />
          <span
            className="absolute inset-0 border border-terracotta bg-[var(--accent-tint-bg)] opacity-75"
            style={{ ...faceStyleBase, transform: `rotateY(180deg) translateZ(${half}px)` }}
          />
          <span
            className="absolute inset-0 border border-stone bg-tag opacity-65"
            style={{ ...faceStyleBase, transform: `rotateY(90deg) translateZ(${half}px)` }}
          />
          <span
            className="absolute inset-0 border border-stone bg-tag opacity-65"
            style={{ ...faceStyleBase, transform: `rotateY(-90deg) translateZ(${half}px)` }}
          />
          <span
            className="absolute inset-0 border border-terracotta bg-[var(--accent-tint-bg)] opacity-55"
            style={{ ...faceStyleBase, transform: `rotateX(90deg) translateZ(${half}px)` }}
          />
          <span
            className="absolute inset-0 border border-terracotta bg-[var(--accent-tint-bg)] opacity-55"
            style={{ ...faceStyleBase, transform: `rotateX(-90deg) translateZ(${half}px)` }}
          />
        </div>
      </div>

      {label || sublabel ? (
        <div className="min-w-0">
          {label ? (
            <p className="font-mono-data text-xs font-bold tracking-[0.14em] text-terracotta uppercase">
              {label}
            </p>
          ) : null}
          {sublabel ? (
            <p className="mt-0.5 text-xs text-stone">{sublabel}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
