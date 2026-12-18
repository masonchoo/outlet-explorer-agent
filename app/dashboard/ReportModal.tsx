"use client";

import Link from "next/link";
import ReactMarkdown from "react-markdown";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertIcon,
  BookmarkIcon,
  CloseIcon,
  MapPinIcon,
  SparklesIcon,
} from "../components/icons";
import type {
  AnalysisSummary,
  CachedReport,
  GrowthArea,
  ReportInputs,
} from "@/app/lib/analysis-types";
import { namesLikelySameSite } from "@/app/lib/site-match";

type ReportModalProps = {
  areaName: string;
  lat: number;
  lng: number;
  onClose: () => void;
  onGrowthAreas: (areas: GrowthArea[]) => void;
  onFocusArea: (area: GrowthArea) => void;
  onShowOnMap: () => void;
  cachedReport?: CachedReport | null;
  onReportGenerated?: (report: CachedReport) => void;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isGrowthArea(value: unknown): value is GrowthArea {
  if (!isObject(value)) return false;

  return (
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    Number.isFinite(Number(value.lat)) &&
    Number.isFinite(Number(value.lng)) &&
    Number.isFinite(Number(value.score)) &&
    typeof value.rationale === "string" &&
    (value.band === "Strong" ||
      value.band === "Secondary" ||
      value.band === "Weak")
  );
}

function isSummary(value: unknown): value is AnalysisSummary {
  if (!isObject(value)) return false;

  return (
    Number.isFinite(Number(value.score)) &&
    (value.band === "Strong" ||
      value.band === "Secondary" ||
      value.band === "Weak") &&
    typeof value.estimated_rent_range === "string" &&
    typeof value.asking_rent === "string" &&
    typeof value.rent_comparison === "string" &&
    typeof value.footfall_estimate === "string"
  );
}

function SummaryMetric({
  label,
  value,
  hint,
  tone = "slate",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "emerald" | "amber" | "slate";
}) {
  const toneClass =
    tone === "emerald"
      ? "border-emerald-400/20 bg-emerald-400/[0.06] text-emerald-200"
      : tone === "amber"
        ? "border-amber-400/20 bg-amber-400/[0.06] text-amber-200"
        : "border-white/[0.08] bg-white/[0.03] text-slate-200";

  return (
    <div className={`rounded-xl border p-2.5 ${toneClass}`}>
      <p className="text-[9px] font-semibold uppercase tracking-[0.12em] opacity-60">
        {label}
      </p>
      <p className="mt-1 line-clamp-3 text-[11px] font-medium leading-4">
        {value}
      </p>
      {hint ? (
        <p className="mt-1 text-[9px] uppercase tracking-[0.08em] opacity-60">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function scoreBadgeClass(score: number): string {
  if (score >= 80) {
    return "border-emerald-400/25 bg-emerald-400/10 text-emerald-300";
  }
  if (score >= 65) {
    return "border-amber-400/25 bg-amber-400/10 text-amber-300";
  }

  return "border-white/10 bg-white/[0.04] text-slate-300";
}

export default function ReportModal({
  areaName,
  lat,
  lng,
  onClose,
  onGrowthAreas,
  onFocusArea,
  onShowOnMap,
  cachedReport = null,
  onReportGenerated,
}: ReportModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const [footfall, setFootfall] = useState(
    cachedReport?.inputs.footfall ?? "",
  );
  const [rent, setRent] = useState(cachedReport?.inputs.rent ?? "");
  const [competitors, setCompetitors] = useState(
    cachedReport?.inputs.competitors || "Low (0-1 stores)",
  );
  const [aiAnalysis, setAiAnalysis] = useState(cachedReport?.analysis ?? "");
  const [summary, setSummary] = useState<AnalysisSummary | null>(
    cachedReport?.summary ?? null,
  );
  const [growthAreas, setGrowthAreas] = useState<GrowthArea[]>(
    (cachedReport?.growthAreas ?? []).filter(
      (area) => !namesLikelySameSite(area.name, areaName),
    ),
  );
  const [reportInputs, setReportInputs] = useState<ReportInputs | null>(
    cachedReport?.inputs ?? null,
  );
  const [savedId, setSavedId] = useState<number | null>(
    cachedReport?.savedReportId ?? null,
  );
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    if (!cachedReport || !areaName) return;

    const filtered = cachedReport.growthAreas.filter(
      (area) => !namesLikelySameSite(area.name, areaName),
    );

    if (filtered.length === cachedReport.growthAreas.length) return;

    setGrowthAreas(filtered);
    onGrowthAreas(filtered);
    onReportGenerated?.({
      ...cachedReport,
      growthAreas: filtered,
    });
  }, [
    areaName,
    cachedReport,
    onGrowthAreas,
    onReportGenerated,
  ]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);
    closeButtonRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  async function generateAIReport() {
    if (!areaName || isAnalyzing) return;

    setIsAnalyzing(true);
    setAiAnalysis("");
    setSummary(null);
    setGrowthAreas([]);
    setReportInputs(null);
    setSavedId(null);
    setSaveError("");
    onGrowthAreas([]);
    setError("");

    const inputs: ReportInputs = {
      footfall: footfall.trim(),
      rent: rent.trim(),
      competitors,
    };

    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          area: areaName,
          lat,
          lng,
          ...inputs,
        }),
      });

      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        const message =
          isObject(payload) && typeof payload.error === "string"
            ? payload.error
            : "Failed to generate the AI report.";
        throw new Error(message);
      }

      const analysis =
        isObject(payload) && typeof payload.analysis === "string"
          ? payload.analysis.trim()
          : "";

      const areas =
        isObject(payload) && Array.isArray(payload.growth_areas)
          ? (payload.growth_areas as unknown[])
              .filter(isGrowthArea)
              .filter(
                (area) => !namesLikelySameSite(area.name, areaName),
              )
          : [];
      const nextSummary =
        isObject(payload) && isSummary(payload.summary)
          ? payload.summary
          : null;

      if (!analysis && areas.length === 0) {
        throw new Error("The AI service returned an empty response.");
      }

      const nextAnalysis =
        analysis ||
        "Nearby growth areas were identified from the selected location.";

      setAiAnalysis(nextAnalysis);
      setSummary(nextSummary);
      setGrowthAreas(areas);
      setReportInputs(inputs);
      onGrowthAreas(areas);
      onReportGenerated?.({
        analysis: nextAnalysis,
        summary: nextSummary,
        growthAreas: areas,
        inputs,
      });
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Failed to connect to the AI server.",
      );
    } finally {
      setIsAnalyzing(false);
    }
  }

  async function handleSaveReport() {
    if (!aiAnalysis || isSaving || savedId) return;

    setIsSaving(true);
    setSaveError("");

    const inputs = reportInputs ?? {
      footfall: footfall.trim(),
      rent: rent.trim(),
      competitors,
    };

    try {
      const response = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          areaName,
          lat,
          lng,
          ...inputs,
          analysis: aiAnalysis,
          summary,
          growthAreas,
        }),
      });

      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        const message =
          isObject(payload) && typeof payload.error === "string"
            ? payload.error
            : "Failed to save the report.";
        throw new Error(message);
      }

      const nextSavedId =
        isObject(payload) &&
        isObject(payload.report) &&
        Number.isFinite(Number(payload.report.id))
          ? Number(payload.report.id)
          : null;

      if (!nextSavedId) {
        throw new Error("The report was saved without an id.");
      }

      setSavedId(nextSavedId);
      onReportGenerated?.({
        analysis: aiAnalysis,
        summary,
        growthAreas,
        inputs,
        savedReportId: nextSavedId,
      });
    } catch (requestError) {
      setSaveError(
        requestError instanceof Error
          ? requestError.message
          : "Failed to save the report.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[2000] flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-md sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-modal-title"
        className="animate-fade-in relative flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#050a17]/95 shadow-2xl shadow-black/60 md:flex-row"
      >
        <button
          ref={closeButtonRef}
          type="button"
          onClick={onClose}
          aria-label="Close report dialog"
          className="absolute right-3 top-3 z-20 rounded-lg border border-transparent p-1.5 text-slate-500 transition-colors hover:border-white/10 hover:bg-white/[0.06] hover:text-slate-200"
        >
          <CloseIcon className="h-4 w-4" />
        </button>

        {/* Metrics */}
        <section className="custom-scrollbar flex-1 space-y-5 overflow-y-auto border-b border-white/[0.08] p-5 sm:p-6 md:border-b-0 md:border-r">
          <div className="pr-10">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-indigo-300/80">
              AI location report
            </p>
            <h2
              id="report-modal-title"
              className="mt-1 text-xl font-semibold tracking-tight text-white"
            >
              Scouting inputs
            </h2>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              Enter any known estimates or quotes for the site, or leave them
              blank so the AI estimates typical ranges.
            </p>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3.5">
            <div className="flex items-start gap-2.5">
              <MapPinIcon className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                  Target location
                </p>
                <p className="mt-1 line-clamp-3 text-xs leading-5 text-slate-200">
                  {areaName || "Resolving location..."}
                </p>
                <p className="mt-1 font-mono text-[10px] text-slate-600">
                  {lat.toFixed(5)}, {lng.toFixed(5)}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-400">
                Visitor volume / day
              </span>
              <input
                type="number"
                min="0"
                inputMode="numeric"
                value={footfall}
                onChange={(event) => setFootfall(event.target.value)}
                placeholder="Optional (e.g. 5000)"
                className="w-full rounded-xl border border-white/10 bg-slate-900/70 px-3 py-2.5 text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-indigo-400/50 focus:ring-2 focus:ring-indigo-500/20"
              />
            </label>

            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-400">
                Est. / asking rent (RM)
              </span>
              <input
                type="number"
                min="0"
                inputMode="numeric"
                value={rent}
                onChange={(event) => setRent(event.target.value)}
                placeholder="Optional (e.g. 12000)"
                className="w-full rounded-xl border border-white/10 bg-slate-900/70 px-3 py-2.5 text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-indigo-400/50 focus:ring-2 focus:ring-indigo-500/20"
              />
            </label>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-slate-400">
              Local market / competitor presence
            </span>
            <select
              value={competitors}
              onChange={(event) => setCompetitors(event.target.value)}
              className="w-full rounded-xl border border-white/10 bg-slate-900/70 px-3 py-2.5 text-sm text-slate-200 outline-none transition focus:border-indigo-400/50 focus:ring-2 focus:ring-indigo-500/20"
            >
              <option>Low (0-1 stores)</option>
              <option>Medium (2-3 stores)</option>
              <option>High (4+ stores)</option>
            </select>
          </label>

          <button
            type="button"
            onClick={generateAIReport}
            disabled={isAnalyzing || !areaName}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-950/40 transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isAnalyzing ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                Generating report...
              </>
            ) : (
              <>
                <SparklesIcon className="h-4 w-4" />
                {aiAnalysis ? "Regenerate report" : "Run AI analysis"}
              </>
            )}
          </button>

          <p className="text-[10px] leading-4 text-slate-600">
            Blank visitor volume or rent fields are estimated by the AI as
            rough benchmarks—always verify actual quotes and activity on site.
          </p>
        </section>

        {/* AI insights */}
        <section
          className="flex min-h-[300px] flex-1 flex-col overflow-hidden p-5 sm:p-6 md:max-w-[55%]"
          aria-busy={isAnalyzing}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3 pr-8">
            <div className="flex items-center gap-2">
              <SparklesIcon className="h-4 w-4 text-indigo-300" />
              <h3 className="text-sm font-semibold text-slate-100">
                AI analyst insights
              </h3>
            </div>

            <div className="flex items-center gap-2">
              {aiAnalysis && !isAnalyzing && (
                savedId ? (
                  <Link
                    href={`/reports/${savedId}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.08em] text-emerald-300 transition hover:bg-emerald-400/15"
                  >
                    <BookmarkIcon className="h-3 w-3" />
                    Saved
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={handleSaveReport}
                    disabled={isSaving}
                    className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/25 bg-indigo-500/10 px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.08em] text-indigo-200 transition hover:bg-indigo-500/20 disabled:cursor-wait disabled:opacity-60"
                  >
                    {isSaving ? (
                      <span className="h-3 w-3 animate-spin rounded-full border-2 border-indigo-300/30 border-t-indigo-300" />
                    ) : (
                      <BookmarkIcon className="h-3 w-3" />
                    )}
                    {isSaving ? "Saving..." : "Save report"}
                  </button>
                )
              )}

              {(aiAnalysis || growthAreas.length > 0) && !isAnalyzing && (
                <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-emerald-300">
                  Ready
                </span>
              )}
            </div>
          </div>

          {saveError && (
            <p className="mt-2 rounded-lg border border-rose-400/20 bg-rose-500/[0.06] px-3 py-2 text-[11px] text-rose-200">
              {saveError}
            </p>
          )}

          <div className="custom-scrollbar mt-4 flex-1 overflow-y-auto pr-1">
            {isAnalyzing ? (
              <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-4 text-center">
                <span className="h-9 w-9 animate-spin rounded-full border-2 border-indigo-400/20 border-t-indigo-400" />
                <div>
                  <p className="text-sm font-medium text-slate-300">
                    Evaluating location & market fit
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Scoring nearby growth areas and building the report...
                  </p>
                </div>
              </div>
            ) : error ? (
              <div className="flex items-start gap-3 rounded-xl border border-rose-400/20 bg-rose-500/[0.06] p-4">
                <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                <div>
                  <p className="text-sm font-medium text-rose-200">
                    Analysis failed
                  </p>
                  <p className="mt-1 text-xs leading-5 text-slate-400">
                    {error}
                  </p>
                </div>
              </div>
            ) : growthAreas.length > 0 || aiAnalysis ? (
              <>
                {summary && (
                  <div className="mb-4 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <SummaryMetric
                        label="Score rating"
                        value={`${summary.score}/100`}
                        hint={summary.band}
                        tone={
                          summary.band === "Strong"
                            ? "emerald"
                            : summary.band === "Secondary"
                              ? "amber"
                              : "slate"
                        }
                      />
                      <SummaryMetric
                        label="Estimated rent"
                        value={summary.estimated_rent_range}
                      />
                      <SummaryMetric
                        label="Asking rent"
                        value={summary.asking_rent}
                      />
                      <SummaryMetric
                        label="Visitor volume"
                        value={summary.footfall_estimate}
                      />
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
                )}

                {growthAreas.length > 0 && (
                  <div className="mb-4 rounded-xl border border-emerald-400/15 bg-emerald-400/[0.04] p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-300/80">
                          Nearby growth areas
                        </p>
                        <p className="mt-1 text-[11px] leading-4 text-slate-500">
                          AI-selected around the target. Tap one to locate it
                          on the map.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={onShowOnMap}
                        className="shrink-0 rounded-lg border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1.5 text-[10px] font-semibold text-emerald-200 transition hover:bg-emerald-400/15"
                      >
                        Show on map
                      </button>
                    </div>

                    <div className="mt-3 grid gap-2">
                      {growthAreas.map((area) => (
                        <button
                          key={area.id}
                          type="button"
                          onClick={() => onFocusArea(area)}
                          className="group flex w-full items-start gap-3 rounded-xl border border-white/[0.08] bg-slate-950/45 p-2.5 text-left transition hover:border-emerald-400/25 hover:bg-emerald-400/[0.05]"
                        >
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-xs font-bold ${scoreBadgeClass(area.score)}`}
                          >
                            {area.score}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="truncate text-xs font-semibold text-slate-100">
                                {area.name}
                              </span>
                              <span className="text-[9px] font-medium uppercase tracking-[0.08em] text-slate-500">
                                {area.category}
                              </span>
                              <span
                                className={`rounded border px-1 py-0.5 text-[8px] font-semibold uppercase tracking-[0.06em] ${scoreBadgeClass(area.score)}`}
                              >
                                {area.band}
                              </span>
                            </span>
                            <span className="mt-1 line-clamp-2 block text-[11px] leading-4 text-slate-500">
                              {area.rationale}
                            </span>
                            <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-emerald-300/80">
                              {area.growth_driver && (
                                <span>{area.growth_driver}</span>
                              )}
                              {typeof area.distance_km === "number" && (
                                <span className="text-slate-600">
                                  {area.distance_km.toFixed(1)} km away
                                </span>
                              )}
                            </span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {aiAnalysis ? (
                  <div className="ai-markdown">
                    <ReactMarkdown>{aiAnalysis}</ReactMarkdown>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="flex h-full min-h-[240px] flex-col items-center justify-center px-4 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-slate-400">
                  <SparklesIcon className="h-6 w-6" />
                </span>
                <p className="mt-4 text-sm font-medium text-slate-300">
                  Your AI report will appear here
                </p>
                <p className="mt-1 max-w-xs text-xs leading-5 text-slate-500">
                  Run the analysis to evaluate shopper/item fit, local market
                  dynamics, and nearby growth areas.
                </p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>,
    document.body,
  );
}