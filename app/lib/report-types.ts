import type { AnalysisSummary, GrowthArea } from "./analysis-types";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseSummary(value: unknown): AnalysisSummary | null {
  if (!isObject(value)) return null;

  const score = Number(value.score);

  if (
    !Number.isFinite(score) ||
    (value.band !== "Strong" &&
      value.band !== "Secondary" &&
      value.band !== "Weak") ||
    typeof value.estimated_rent_range !== "string" ||
    typeof value.asking_rent !== "string" ||
    typeof value.rent_comparison !== "string" ||
    typeof value.footfall_estimate !== "string"
  ) {
    return null;
  }

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    band: value.band,
    estimated_rent_range: value.estimated_rent_range,
    asking_rent: value.asking_rent,
    rent_comparison: value.rent_comparison,
    footfall_estimate: value.footfall_estimate,
  };
}

export function parseGrowthAreas(value: unknown): GrowthArea[] {
  if (!Array.isArray(value)) return [];

  return value.filter((area): area is GrowthArea => {
    if (!isObject(area)) return false;

    return (
      typeof area.id === "string" &&
      typeof area.name === "string" &&
      Number.isFinite(Number(area.lat)) &&
      Number.isFinite(Number(area.lng)) &&
      Number.isFinite(Number(area.score)) &&
      typeof area.rationale === "string" &&
      (area.band === "Strong" ||
        area.band === "Secondary" ||
        area.band === "Weak")
    );
  });
}
