import { Holo3DCubeLoader } from "@/components/ui/loader-3d";
import { LoadingSkeletonRows } from "@/components/ui/state-views";

export default function DashboardLoading() {
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-center rounded-lg border border-hairline bg-surface px-6 py-10">
        <Holo3DCubeLoader
          size="lg"
          label="Menyiapkan Ruang Komando SOC"
          sublabel="Menyelaraskan sesi analis, metrik insiden, dan modul sensor..."
        />
      </div>
      <LoadingSkeletonRows rows={3} label="Memuat panel operasional..." />
    </div>
  );
}
