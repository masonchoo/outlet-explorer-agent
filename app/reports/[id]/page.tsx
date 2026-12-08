import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { getServerSession } from "next-auth";
import ReactMarkdown from "react-markdown";
import { authOptions } from "@/app/lib/auth";
import { prisma } from "@/app/lib/prisma";
import { parseGrowthAreas, parseSummary } from "@/app/lib/report-types";
import UserMenu from "../../components/UserMenu";
import {
  ArrowLeftIcon,
  BookmarkIcon,
  MapPinIcon,
} from "../../components/icons";
import DeleteReportButton from "../DeleteReportButton";

export const metadata = {
  title: "Saved report",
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

export default async function SavedReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();

  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim();

  if (!email) redirect("/login");

  const user = await prisma.user.findUnique({ where: { email } });

  if (!user) redirect("/login");

  const { id } = await params;
  const reportId = Number(id);

  if (!Number.isInteger(reportId)) notFound();

  const report = await prisma.savedReport.findFirst({
    where: { id: reportId, userId: user.id },
  });

  if (!report) notFound();

  const summary = parseSummary(report.summary);
  const growthAreas = parseGrowthAreas(report.growthAreas);

  return (
    <div className="min-h-dvh text-slate-100">
      <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
        <header className="flex items-center justify-between gap-4">
          <Link
            href="/reports"
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/[0.06]"
          >
            <ArrowLeftIcon className="h-4 w-4" />
            Saved reports
          </Link>
          <UserMenu email={email} name={session?.user?.name} />
        </header>

        <div className="mt-10 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-indigo-300/80">
              <BookmarkIcon className="h-3.5 w-3.5" />
              Saved outlet report
            </div>
            <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              {report.areaName}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1">
                <MapPinIcon className="h-3.5 w-3.5" />
                {report.lat.toFixed(5)}, {report.lng.toFixed(5)}
              </span>
              <span>{formatDate(report.createdAt)}</span>
            </div>
          </div>
          <DeleteReportButton reportId={report.id} />
        </div>

        {summary ? (
          <div className="mt-6 space-y-2">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div
                className={`rounded-xl border p-3 ${scoreClass(summary.band)}`}
              >
                <p className="text-[9px] font-semibold uppercase tracking-[0.12em] opacity-60">
                  Score rating
                </p>
                <p className="mt-1 text-sm font-semibold">
                  {summary.score}/100 · {summary.band}
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
                <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                  Estimated rent
                </p>
                <p className="mt-1 line-clamp-3 text-[11px] font-medium leading-4 text-slate-200">
                  {summary.estimated_rent_range}
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
                <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                  Asking rent
                </p>
                <p className="mt-1 line-clamp-3 text-[11px] font-medium leading-4 text-slate-200">
                  {summary.asking_rent}
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
                <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                  Footfall
                </p>
                <p className="mt-1 line-clamp-3 text-[11px] font-medium leading-4 text-slate-200">
                  {summary.footfall_estimate}
                </p>
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2.5">
              <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                Rent comparison
              </p>
              <p className="mt-1 text-[11px] leading-4 text-slate-400">
                {summary.rent_comparison}
              </p>
            </div>
          </div>
        ) : null}

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
            <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Footfall input
            </p>
            <p className="mt-1 text-xs text-slate-300">
              {report.footfall || "Not provided"}
            </p>
          </div>
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
            <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Rent input
            </p>
            <p className="mt-1 text-xs text-slate-300">
              {report.rent ? `RM ${report.rent}` : "Not provided"}
            </p>
          </div>
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
            <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Competition
            </p>
            <p className="mt-1 text-xs text-slate-300">
              {report.competitors || "Not provided"}
            </p>
          </div>
        </div>

        {growthAreas.length > 0 ? (
          <section className="mt-6 rounded-2xl border border-emerald-400/15 bg-emerald-400/[0.04] p-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-300/80">
              Nearby growth areas
            </p>
            <div className="mt-3 grid gap-2">
              {growthAreas.map((area) => (
                <div
                  key={area.id}
                  className="flex items-start gap-3 rounded-xl border border-white/[0.08] bg-slate-950/45 p-2.5"
                >
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-xs font-bold ${scoreClass(area.band)}`}
                  >
                    {area.score}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-100">
                      {area.name}{" "}
                      <span className="text-[9px] font-medium uppercase tracking-[0.08em] text-slate-500">
                        {area.category} · {area.band}
                      </span>
                    </p>
                    <p className="mt-1 text-[11px] leading-4 text-slate-400">
                      {area.rationale}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <section className="mt-6 rounded-2xl border border-white/10 bg-[#050a17]/95 p-5 shadow-2xl shadow-black/40 sm:p-6">
          <div className="ai-markdown">
            <ReactMarkdown>{report.analysis}</ReactMarkdown>
          </div>
        </section>
      </div>
    </div>
  );
}
