import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { getServerSession } from "next-auth";
import ReactMarkdown from "react-markdown";
import { authOptions } from "@/app/lib/auth";
import { prisma } from "@/app/lib/prisma";
import { parseGrowthAreas, parseSummary } from "@/app/lib/report-types";
import { namesLikelySameSite } from "@/app/lib/site-match";
import AppShell from "../../components/AppShell";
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
  const growthAreas = parseGrowthAreas(report.growthAreas).filter(
    (area) => !namesLikelySameSite(area.name, report.areaName),
  );

  return (
    <AppShell
      email={email}
      name={session?.user?.name}
      active="reports"
      eyebrow="Saved outlet report"
      title={report.areaName}
      subtitle={`${report.lat.toFixed(5)}, ${report.lng.toFixed(5)} · ${formatDate(report.createdAt)}`}
      badge={
        summary ? { label: `${summary.score}/100 · ${summary.band}` } : null
      }
    >
      <div className="w-full max-w-4xl">
        <div className="flex justify-end">
          <DeleteReportButton reportId={report.id} />
        </div>

        {summary ? (
          <div className="mt-3 space-y-2">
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
                  Visitor volume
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

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
            <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Visitor volume input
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
          <section className="mt-4 rounded-2xl border border-emerald-400/15 bg-emerald-400/[0.04] p-4">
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

        <section className="mt-4 rounded-2xl border border-white/10 bg-[#050a17]/95 p-5 shadow-2xl shadow-black/40 sm:p-6">
          <div className="ai-markdown">
            <ReactMarkdown>{report.analysis}</ReactMarkdown>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
