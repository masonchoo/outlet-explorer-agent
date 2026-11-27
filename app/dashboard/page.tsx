import Link from "next/link";
import { connection } from "next/server";
import { getServerSession } from "next-auth";
import MapWrapper from "./MapWrapper";
import UserMenu from "../components/UserMenu";
import { LayersIcon, MapPinIcon, SparklesIcon } from "../components/icons";

export default async function DashboardPage() {
  // The session is request-specific; keep the dashboard out of prerendering
  // so NextAuth can read the incoming cookies and headers safely.
  await connection();

  const session = await getServerSession();
  const email = session?.user?.email || "Admin";

  return (
    <div className="flex h-dvh min-h-screen overflow-hidden text-slate-100">
      {/* Sidebar */}
      <aside className="relative z-20 hidden w-64 shrink-0 flex-col border-r border-white/[0.08] bg-slate-950/45 px-5 py-6 backdrop-blur-xl md:flex">
        <Link href="/dashboard" className="flex items-center gap-3">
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

        <nav className="mt-10 flex-1 space-y-1.5">
          <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-600">
            Workspace
          </p>

          <Link
            href="/dashboard"
            className="flex items-center gap-3 rounded-xl border border-indigo-400/20 bg-indigo-500/10 px-3 py-2.5 text-sm font-medium text-indigo-200 shadow-sm shadow-indigo-950/30"
          >
            <MapPinIcon className="h-4 w-4 text-indigo-300" />
            Map Explorer
            <span className="ml-auto h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
          </Link>

          <span className="flex cursor-not-allowed items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-500">
            <LayersIcon className="h-4 w-4" />
            Saved Reports
            <span className="ml-auto rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Soon
            </span>
          </span>
        </nav>

        <div className="mt-6 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
          <div className="flex items-center gap-2 text-indigo-300">
            <SparklesIcon className="h-4 w-4" />
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em]">
              AI analyst
            </p>
          </div>
          <p className="mt-2 text-xs leading-5 text-slate-400">
            Pick any mall, office tower, or landmark, then pair footfall and
            rent assumptions with an instant viability report.
          </p>
        </div>

        <div className="mt-6 border-t border-white/[0.08] pt-4">
          <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-slate-600">
            Signed in as
          </p>
          <p className="mt-1 truncate text-xs font-medium text-slate-300">
            {email}
          </p>
          {/* <p className="mt-3 text-[10px] leading-4 text-slate-600">
            Map data © OpenStreetMap contributors
          </p> */}
        </div>
      </aside>

      {/* Main Content */}
      <main className="relative z-10 flex min-w-0 flex-1 flex-col p-4 sm:p-6 lg:p-8">
        <header className="mb-5 flex shrink-0 items-start justify-between gap-4 sm:mb-6">
          <div className="min-w-0">
            <div className="mb-3 flex items-center gap-3 md:hidden">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-gradient-to-br from-indigo-500 via-indigo-500 to-emerald-400 text-xs font-bold text-white">
                J
              </span>
              <span className="text-sm font-semibold tracking-tight text-white">
                Jewel Cafe OS
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-indigo-300/80">
                Outlet workspace
              </p>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Live OSM search
              </span>
            </div>

            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              Outlet Potential Explorer
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-400">
              Analyze footfall and location viability across your next outlet.
            </p>
          </div>

          <UserMenu email={email} name={session?.user?.name} />
        </header>

        {/* Active Map Container */}
        <div className="relative isolate flex min-h-[360px] flex-1 sm:min-h-[420px] overflow-hidden rounded-2xl border border-white/10 bg-slate-950/40 shadow-2xl shadow-black/50">
          <MapWrapper />
        </div>
      </main>
    </div>
  );
}
