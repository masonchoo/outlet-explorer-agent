import Link from "next/link";
import {
  ArrowRightIcon,
  LayersIcon,
  MapPinIcon,
  ShieldIcon,
  SparklesIcon,
} from "./components/icons";

const features = [
  {
    icon: MapPinIcon,
    title: "Search any landmark",
    description:
      "Find malls, office towers, landmarks, and transit hubs with improved OpenStreetMap geocoding.",
  },
  {
    icon: LayersIcon,
    title: "Map the trade area",
    description:
      "Drop a target pin, inspect the surrounding address, and keep the map centered on the opportunity.",
  },
  {
    icon: SparklesIcon,
    title: "Generate a verdict",
    description:
      "Pair footfall and rent assumptions with an AI analyst that weighs growth potential and risks.",
  },
];

export default function Home() {
  return (
    <main className="relative flex min-h-dvh flex-col px-5 py-6 sm:px-8 lg:px-10">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-32 top-0 h-96 w-96 rounded-full bg-indigo-600/20 blur-3xl" />
        <div className="absolute -right-32 top-1/3 h-96 w-96 rounded-full bg-emerald-500/10 blur-3xl" />
      </div>

      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-gradient-to-br from-indigo-500 via-indigo-500 to-emerald-400 text-sm font-bold text-white shadow-lg shadow-indigo-950/40">
            J
          </span>
          <span>
            <span className="block text-base font-semibold tracking-tight text-white">
              Jewel Cafe OS
            </span>
            <span className="block text-[10px] font-medium uppercase tracking-[0.18em] text-slate-500">
              Location intelligence
            </span>
          </span>
        </Link>

        <div className="flex items-center gap-2">
          <Link
            href="/login"
            className="hidden rounded-xl px-3 py-2 text-sm font-medium text-slate-400 transition hover:bg-white/[0.05] hover:text-slate-100 sm:inline-flex"
          >
            Sign in
          </Link>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-3.5 py-2 text-sm font-semibold text-slate-100 transition hover:border-indigo-400/30 hover:bg-indigo-500/10"
          >
            Open dashboard
            <ArrowRightIcon className="h-4 w-4" />
          </Link>
        </div>
      </header>

      <section className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center py-16 sm:py-24">
        <div className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
          Live OpenStreetMap search
        </div>

        <h1 className="mt-6 max-w-4xl text-4xl font-semibold leading-[1.06] tracking-tight text-white sm:text-6xl">
          Find the next outlet before the competition does.
        </h1>

        <p className="mt-6 max-w-2xl text-base leading-7 text-slate-400 sm:text-lg sm:leading-8">
          Search any shopping mall, office building, or landmark, then pair
          footfall and rent assumptions with an AI-backed viability report — all
          from one dark, focused workspace.
        </p>

        <div className="mt-9 flex flex-wrap items-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-950/40 transition hover:bg-indigo-400"
          >
            Start exploring
            <ArrowRightIcon className="h-4 w-4" />
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-5 py-3 text-sm font-semibold text-slate-200 transition hover:border-white/20 hover:bg-white/[0.07]"
          >
            <ShieldIcon className="h-4 w-4 text-slate-400" />
            Staff sign in
          </Link>
        </div>

        <div className="mt-16 grid gap-3 sm:grid-cols-3">
          {features.map((feature) => (
            <div
              key={feature.title}
              className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5 backdrop-blur-sm transition hover:border-white/[0.14] hover:bg-white/[0.05]"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-indigo-300">
                <feature.icon className="h-5 w-5" />
              </span>
              <h2 className="mt-4 text-sm font-semibold text-slate-100">
                {feature.title}
              </h2>
              <p className="mt-1.5 text-xs leading-5 text-slate-500">
                {feature.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      <footer className="relative z-10 mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-3 border-t border-white/[0.08] py-5 text-[10px] text-slate-600 sm:flex-row">
        <p>Jewel Cafe OS · Outlet potential intelligence</p>
        {/* <p className="flex items-center gap-1.5">
          <BuildingIcon className="h-3.5 w-3.5" />
          Map data ©{" "}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
            className="text-slate-500 underline decoration-white/20 underline-offset-2 transition hover:text-slate-300"
          >
            OpenStreetMap
          </a>{" "}
          contributors
        </p> */}
      </footer>
    </main>
  );
}
