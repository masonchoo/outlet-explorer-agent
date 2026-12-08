export type ScoreBand = "Strong" | "Secondary" | "Weak";

export interface AnalysisSummary {
  score: number;
  band: ScoreBand;
  estimated_rent_range: string;
  asking_rent: string;
  rent_comparison: string;
  footfall_estimate: string;
}

export interface GrowthArea {
  id: string;
  name: string;
  lat: number;
  lng: number;
  category: string;
  score: number;
  band: ScoreBand;
  rationale: string;
  growth_driver?: string;
  distance_km?: number;
  source?: "ai" | "osm";
}

export interface AnalyzeResponse {
  analysis: string;
  summary: AnalysisSummary;
  growth_areas: GrowthArea[];
}

export function scoreBand(score: number): ScoreBand {
  if (score >= 80) return "Strong";
  if (score >= 65) return "Secondary";
  return "Weak";
}

export function scoreBandDescription(band: ScoreBand): string {
  switch (band) {
    case "Strong":
      return "Strong market activity, a clear fit for gold, jewellery, watch, and branded-bag sellers, convenient access or anchor draw, and rent that is reasonable versus the estimated local market range.";
    case "Secondary":
      return "Solid secondary potential, with moderate competition or rent trade-offs that need on-site validation.";
    case "Weak":
      return "Weak shopper or item fit, heavy competition, or rent that looks high relative to the local market.";
  }
}

export interface ReportInputs {
  footfall: string;
  rent: string;
  competitors: string;
}

export interface CachedReport {
  analysis: string;
  summary: AnalysisSummary | null;
  growthAreas: GrowthArea[];
  inputs: ReportInputs;
  savedReportId?: number;
}
