"use client";

/**
 * Hardware-accelerated 3D Gyroscope & Holographic Cube loaders.
 * Uses CSS 3D transforms (preserve-3d) so every action button and loading panel
 * renders crisp 60fps 3D motion without exhausting browser WebGL contexts.
 */
export function Gyro3DSpinner({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`loader3d-scene relative inline-flex shrink-0 items-center justify-center ${className}`}
    >
      <span className="loader3d-ring-1 absolute inset-0 rounded-full border-[1.75px] border-current border-t-transparent border-r-transparent" />
      <span className="loader3d-ring-2 absolute inset-0 rounded-full border-[1.75px] border-current border-b-transparent border-l-transparent opacity-85" />
      <span className="h-[30%] w-[30%] rounded-full bg-current shadow-[0_0_6px_currentColor]" />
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
  const cubeDim = size === "sm" ? 20 : size === "lg" ? 42 : 30;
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
        {/* 3 Counter-Rotating 3D Gyro Rings */}
        <span className="loader3d-ring-1 absolute inset-0 rounded-full border-2 border-teal-400/80 border-t-transparent" />
        <span className="loader3d-ring-2 absolute inset-1 rounded-full border-2 border-sky-400/75 border-b-transparent" />
        <span className="loader3d-ring-3 absolute inset-2 rounded-full border border-teal-300/50 border-l-transparent" />

        {/* Central Rotating 3D Wireframe Cube */}
        <div
          className="loader3d-cube relative"
          style={{ width: `${cubeDim}px`, height: `${cubeDim}px` }}
        >
          <span
            className="absolute inset-0 border border-teal-400/80 bg-teal-500/15"
            style={{ ...faceStyleBase, transform: `translateZ(${half}px)` }}
          />
          <span
            className="absolute inset-0 border border-teal-400/80 bg-teal-500/15"
            style={{ ...faceStyleBase, transform: `rotateY(180deg) translateZ(${half}px)` }}
          />
          <span
            className="absolute inset-0 border border-sky-400/80 bg-sky-500/15"
            style={{ ...faceStyleBase, transform: `rotateY(90deg) translateZ(${half}px)` }}
          />
          <span
            className="absolute inset-0 border border-sky-400/80 bg-sky-500/15"
            style={{ ...faceStyleBase, transform: `rotateY(-90deg) translateZ(${half}px)` }}
          />
          <span
            className="absolute inset-0 border border-teal-300/70 bg-teal-400/10"
            style={{ ...faceStyleBase, transform: `rotateX(90deg) translateZ(${half}px)` }}
          />
          <span
            className="absolute inset-0 border border-teal-300/70 bg-teal-400/10"
            style={{ ...faceStyleBase, transform: `rotateX(-90deg) translateZ(${half}px)` }}
          />
        </div>
      </div>

      {label || sublabel ? (
        <div className="min-w-0">
          {label ? (
            <p className="font-mono-data text-xs font-bold tracking-wider text-teal-300 uppercase">
              {label}
            </p>
          ) : null}
          {sublabel ? (
            <p className="mt-0.5 text-xs text-slate-400">{sublabel}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
