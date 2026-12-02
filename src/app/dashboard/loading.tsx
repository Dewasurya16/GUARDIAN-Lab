import { LoadingSkeletonRows } from "@/components/ui/state-views";

export default function DashboardLoading() {
  return (
    <div className="space-y-5">
      <div className="h-24 animate-pulse rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5" />
      <LoadingSkeletonRows rows={4} label="Menyiapkan ruang komando SOC..." />
    </div>
  );
}
