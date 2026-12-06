"use client";

import dynamic from "next/dynamic";
import type {
  ModuleStageState,
  ModuleStageVariant,
  ModuleVisualStageProps,
} from "@/components/three/module-visual-stage-canvas";

export type { ModuleStageState, ModuleStageVariant, ModuleVisualStageProps };

const ModuleVisualStageCanvas = dynamic(
  () =>
    import("@/components/three/module-visual-stage-canvas").then(
      (mod) => mod.ModuleVisualStageCanvas,
    ),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        className="flex h-full min-h-[290px] items-center justify-center rounded-lg border border-hairline bg-surface p-6 text-xs text-stone"
      >
        <span className="font-mono-data animate-pulse">
          Menyiapkan visualisasi 3D...
        </span>
      </div>
    ),
  },
);

export function ModuleVisualStage(props: ModuleVisualStageProps) {
  return <ModuleVisualStageCanvas {...props} />;
}
