import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/lib/auth";
import { prisma } from "@/app/lib/prisma";
import { parseSummary } from "@/app/lib/report-types";
import UserMenu from "../components/UserMenu";
import {
  ArrowLeftIcon,
  BookmarkIcon,
  MapPinIcon,
} from "../components/icons";
import DeleteReportButton from "./DeleteReportButton";

export const metadata = {
  title: "Saved reports",
};

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("en-MY", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kuala_Lumpur",
  }).format(date);
}

function scoreClass(band: string | undefined) {
  if (band === "Strong") {
    return "border-emerald-400/25 bg-emerald-400/10 text-emerald-300";
  }
  if (band === "Secondary") {
    return "border-amber-400/25 bg-amber-400/10 text-amber-300";
  }
  return "border-white/10 bg-white/[0.04] text-slate-300";
}

export default async function SavedReportsPage() {
  await connection();

  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim();

  if (!email) redirect("/login");

  const user = await prisma.user.findUnique({ where: { email } });

  if (!user) redirect("/login");

  const reports = await prisma.savedReport.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      areaName: true,
      lat: true,
      lng: true,
      footfall: true,
      rent: true,
      competitors: true,
      summary: true,
      createdAt: true,
    },
  });

  return (
    <div className="min-h-dvh text-slate-100">
      <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        <header className="flex items-center justify-between gap-4">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/[0.06]"
          >
            <ArrowLeftIcon className="h-4 w-4" />
            Back to map
          </Link>
          <UserMenu email={email} name={session?.user?.name} />
        </header>

        <div className="mt-10">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-indigo-400/20 bg-indigo-500/10 text-indigo-300">
              <BookmarkIcon className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-indigo-300/80">
                Workspace archive
              </p>
              <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-white">
                Saved reports
              </h1>
            </div>
          </div>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">
            Reopen any saved outlet analysis without spending another AI
            request. Reports are private to your staff account.
          </p>
        </div>

        {reports.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-white/10 bg-white/[0.03] p-10 text-center">
            <BookmarkIcon className="mx-auto h-8 w-8 text-slate-500" />
            <p className="mt-4 text-sm font-medium text-slate-200">
              No saved reports yet
            </p>
            <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-slate-500">
              Run an AI analysis from the map, then use “Save report” in the
              report window to keep it here.
            </p>
            <Link
              href="/dashboard"
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-400"
            >
              <MapPinIcon className="h-4 w-4" />
              Explore the map
            </Link>
          </div>
        ) : (
          <div className="mt-8 grid gap-3 sm:grid-cols-2">
            {reports.map((report) => {
              const summary = parseSummary(report.summary);

              return (
                <article
                  key={report.id}
                  className="group flex flex-col justify-between rounded-2xl border border-white/10 bg-white/[0.03] p-4 transition hover:border-indigo-400/25 hover:bg-white/[0.05]"
                >
                  <Link href={`/reports/${report.id}`} className="block">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500">
                          {formatDate(report.createdAt)}
                        </p>
                        <h2 className="mt-1 line-clamp-2 text-sm font-semibold text-white">
                          {report.areaName}
                        </h2>
                      </div>
                      <span
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-xs font-bold ${scoreClass(summary?.band)}`}
                      >
                        {summary?.score ?? "—"}
                      </span>
                    </div>

                    <p className="mt-2 text-[11px] font-medium text-slate-400">
                      {summary
                        ? `${summary.band} · ${summary.asking_rent}`
                        : "Summary unavailable"}
                    </p>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-slate-500">
                      {summary?.footfall_estimate ||
                        "Open the report for the full analysis."}
                    </p>
                  </Link>

                  <div className="mt-4 flex items-end justify-between gap-3 border-t border-white/[0.06] pt-3">
                    <Link
                      href={`/reports/${report.id}`}
                      className="text-[11px] font-semibold text-indigo-300 transition group-hover:text-indigo-200"
                    >
                      View report →
                    </Link>
                    <DeleteReportButton reportId={report.id} />
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
