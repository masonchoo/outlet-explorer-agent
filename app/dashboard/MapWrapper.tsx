"use client";
import dynamic from "next/dynamic";

// The dynamic import with ssr: false is perfectly valid here in a Client Component
const DynamicMap = dynamic(() => import("./MapComponent"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 bg-slate-950/30">
      <span className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-400/25 border-t-indigo-400" />
      <div className="text-center">
        <p className="text-sm font-medium text-slate-300">
          Booting MapLibre engine
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Loading dark vector tiles...
        </p>
      </div>
    </div>
  ),
});

export default function MapWrapper() {
  return <DynamicMap />;
}
