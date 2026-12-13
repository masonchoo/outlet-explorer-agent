import Link from "next/link";
import type { ReactNode } from "react";
import ScoringGuide from "./ScoringGuide";
import UserMenu from "./UserMenu";
import { LayersIcon, MapPinIcon, SparklesIcon } from "./icons";

type ShellBadge = {
  label: string;
  live?: boolean;
};

type AppShellProps = {
  email: string;
  name?: string | null;
  active: "map" | "reports";
  eyebrow: string;
  title: string;
  subtitle: string;
  badge?: ShellBadge | null;
  mainClassName?: string;
  children: ReactNode;
};

function navClass(isActive: boolean) {
  return `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
    isActive
      ? "border border-indigo-400/20 bg-indigo-500/10 text-indigo-200 shadow-sm shadow-indigo-950/30"
      : "text-slate-300 hover:bg-white/[0.04] hover:text-slate-100"
  }`;
}

export default function AppShell({
  email,
  name,
  active,
  eyebrow,
  title,
  subtitle,
  badge,
  mainClassName = "overflow-y-auto",
  children,
}: AppShellProps) {
  return (
    <div className="flex h-dvh min-h-screen overflow-hidden text-slate-100">
      <aside className="custom-scrollbar relative z-20 hidden w-64 shrink-0 flex-col overflow-y-auto border-r border-white/[0.08] bg-slate-950/45 px-5 py-6 backdrop-blur-xl md:flex">
        <Link href="/dashboard" className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-gradient-to-br from-indigo-500 via-indigo-500 to-emerald-400 text-sm font-bold text-white shadow-lg shadow-indigo-950/40">
            J
          </span>
          <span>
            <span className="block text-base font-semibold tracking-tight text-white">
              JC GridScout
            </span>
            <span className="block text-[10px] font-medium uppercase tracking-[0.18em] text-slate-500">
              Location intelligence
            </span>
          </span>
        </Link>

        <nav className="mt-10 flex-1 space-y-1.5">
          <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-600">
            Workspace
          </p>

          <Link href="/dashboard" className={navClass(active === "map")}>
            <MapPinIcon
              className={`h-4 w-4 ${
                active === "map" ? "text-indigo-300" : "text-slate-400"
              }`}
            />
            Map Explorer
            {active === "map" && (
              <span className="ml-auto h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
            )}
          </Link>

          <Link href="/reports" className={navClass(active === "reports")}>
            <LayersIcon
              className={`h-4 w-4 ${
                active === "reports" ? "text-indigo-300" : "text-slate-400"
              }`}
            />
            Saved Reports
          </Link>
        </nav>

        <div className="mt-5 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5">
          <div className="flex items-center gap-2 text-indigo-300">
            <SparklesIcon className="h-4 w-4" />
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em]">
              AI analyst
            </p>
          </div>
          <p className="mt-2 text-xs leading-5 text-slate-400">
            Pick any mall, office building, or commercial building, then pair
            visitor volume and rent assumptions with an instant viability report.
          </p>
        </div>

        <div className="mt-4 border-t border-white/[0.08] pt-3">
          <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-slate-600">
            Signed in as
          </p>
          <p className="mt-1 truncate text-xs font-medium text-slate-300">
            {email}
          </p>
        </div>
      </aside>

      <main
        className={`relative z-10 flex min-w-0 flex-1 flex-col p-4 sm:p-6 lg:p-8 ${mainClassName}`}
      >
        <header className="mb-5 flex shrink-0 items-start justify-between gap-4 sm:mb-6">
          <div className="min-w-0">
            <div className="mb-3 flex items-center gap-3 md:hidden">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-gradient-to-br from-indigo-500 via-indigo-500 to-emerald-400 text-xs font-bold text-white">
                J
              </span>
              <span className="text-sm font-semibold tracking-tight text-white">
                JC GridScout
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-indigo-300/80">
                {eyebrow}
              </p>
              {badge && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] ${
                    badge.live
                      ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-300"
                      : "border-white/10 bg-white/[0.04] text-slate-400"
                  }`}
                >
                  {badge.live && (
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  )}
                  {badge.label}
                </span>
              )}
            </div>

            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              {title}
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-400">
              {subtitle}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <ScoringGuide />
            <UserMenu email={email} name={name} />
          </div>
        </header>

        {children}
      </main>
    </div>
  );
}
