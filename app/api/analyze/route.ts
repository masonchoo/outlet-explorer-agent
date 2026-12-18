import { NextResponse } from "next/server";
import {
  scoreBand,
  scoreBandDescription,
  type AnalysisSummary,
  type AnalyzeResponse,
  type GrowthArea,
} from "@/app/lib/analysis-types";
import { namesLikelySameSite } from "@/app/lib/site-match";

export const maxDuration = 60;

type Candidate = {
  id: string;
  name: string;
  category: string;
  lat: number;
  lng: number;
  distance_km: number;
};

type CacheEntry<T> = {
  value: T;
  expiresAt: number;
};

type ParsedModelOutput = {
  analysis: string;
  summary: Record<string, unknown> | null;
  narrative: Record<string, unknown> | null;
  areas: unknown[];
};

type EconomicsAssessment = {
  monthlyRentRm: number | null;
  dailyVisitors: number | null;
  rentPerDailyVisitorRm: number | null;
  severity: "none" | "moderate" | "severe";
  scorePenalty: number;
  warningNote: string | null;
};

const ANALYSIS_CACHE_TTL_MS = 10 * 60 * 1000;
const CANDIDATE_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_GROWTH_AREAS = 3;
const MAX_CANDIDATE_DISTANCE_KM = 4;
const MAX_GROWTH_AREA_DISTANCE_KM = 6;
const MIN_GROWTH_AREA_DISTANCE_KM = 0.15;
const CANDIDATE_FETCH_BUDGET_MS = 6_000;
const NOMINATIM_MIN_INTERVAL_MS = 1_100;
const NOMINATIM_TIMEOUT_MS = 4_000;
const LLM_TIMEOUT_MS = 55_000;
const SUMMARY_TIMEOUT_MS = 12_000;
const NOMINATIM_USER_AGENT =
  "JewelCafeOutletExplorer/1.0 (internal outlet analysis)";
const NOMINATIM_SEARCH_ENDPOINT =
  "https://nominatim.openstreetmap.org/search";

const analysisCache = new Map<string, CacheEntry<AnalyzeResponse>>();
const candidateCache = new Map<string, CacheEntry<Candidate[]>>();

type AiProvider = {
  provider: "deepseek" | "omlx";
  apiUrl: string;
  apiKey: string;
  model: string;
  jsonMode: boolean;
};

function resolveAiProvider(): AiProvider | null {
  const preference = (process.env.AI_PROVIDER || "").toLowerCase();
  const deepseekKey = process.env.DEEPSEEK_API_KEY?.trim();

  if (preference !== "omlx" && deepseekKey) {
    const model = process.env.DEEPSEEK_MODEL?.trim() || "deepseek-chat";
    return {
      provider: "deepseek",
      apiUrl: (
        process.env.DEEPSEEK_API_URL?.trim() || "https://api.deepseek.com"
      ).replace(/\/+$/, ""),
      apiKey: deepseekKey,
      model,
      jsonMode: !/reasoner/i.test(model),
    };
  }

  if (preference === "deepseek" && !deepseekKey) {
    console.warn(
      "[analyze] DEEPSEEK_API_KEY is not set; using the OMLX fallback.",
    );
  }

  const omlxUrl = process.env.OMLX_API_URL?.trim();
  const omlxModel = (
    process.env.OMLX_ANALYZE_MODEL || process.env.OMLX_MODEL
  )?.trim();

  if (omlxUrl && omlxModel) {
    return {
      provider: "omlx",
      apiUrl: omlxUrl.replace(/\/+$/, ""),
      apiKey: process.env.OMLX_API_KEY?.trim() || "",
      model: omlxModel,
      jsonMode: false,
    };
  }

  return null;
}

let lastNominatimRequestAt = 0;

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function formatError(error: unknown): string {
  if (error instanceof Error) {
    const cause = error.cause;
    if (cause instanceof Error) return `${error.message} (${cause.message})`;
    return error.message;
  }

  return String(error);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parsePositiveNumber(raw: string): number | null {
  if (!raw || raw === "not provided") return null;
  const cleaned = raw.replace(/,/g, "").trim();
  const kMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*k\b/i);
  if (kMatch) {
    const val = Number(kMatch[1]) * 1000;
    return Number.isFinite(val) && val > 0 ? val : null;
  }
  const numMatch = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return null;
  const val = Number(numMatch[1]);
  return Number.isFinite(val) && val > 0 ? val : null;
}

function evaluateEconomicsMismatch(
  rent: string,
  footfall: string,
): EconomicsAssessment {
  const monthlyRentRm = parsePositiveNumber(rent);
  const dailyVisitors = parsePositiveNumber(footfall);

  if (
    monthlyRentRm === null ||
    dailyVisitors === null ||
    !Number.isFinite(monthlyRentRm) ||
    !Number.isFinite(dailyVisitors)
  ) {
    return {
      monthlyRentRm,
      dailyVisitors,
      rentPerDailyVisitorRm: null,
      severity: "none",
      scorePenalty: 0,
      warningNote: null,
    };
  }

  const rentPerDailyVisitorRm = monthlyRentRm / dailyVisitors;

  // Extreme mismatch: very low daily visitor volume paired with very high rent
  // or extreme monthly rent relative to daily traffic.
  if (
    (dailyVisitors <= 500 && monthlyRentRm >= 30_000) ||
    rentPerDailyVisitorRm >= 150
  ) {
    return {
      monthlyRentRm,
      dailyVisitors,
      rentPerDailyVisitorRm,
      severity: "severe",
      scorePenalty: 35,
      warningNote: `Extreme rent-to-visitor mismatch (RM ${monthlyRentRm.toLocaleString("en-MY")}/mo with ~${dailyVisitors.toLocaleString("en-MY")} visitors/day, or ~RM ${Math.round(rentPerDailyVisitorRm).toLocaleString("en-MY")} monthly rent per daily visitor): verify inputs and unit economics carefully before proceeding.`,
    };
  }

  if (
    (dailyVisitors <= 1_000 && monthlyRentRm >= 20_000) ||
    rentPerDailyVisitorRm >= 60
  ) {
    return {
      monthlyRentRm,
      dailyVisitors,
      rentPerDailyVisitorRm,
      severity: "moderate",
      scorePenalty: 15,
      warningNote: `Elevated rent-to-visitor ratio (RM ${monthlyRentRm.toLocaleString("en-MY")}/mo against ~${dailyVisitors.toLocaleString("en-MY")} visitors/day): double-check traffic counts and rent terms.`,
    };
  }

  return {
    monthlyRentRm,
    dailyVisitors,
    rentPerDailyVisitorRm,
    severity: "none",
    scorePenalty: 0,
    warningNote: null,
  };
}

function normalizeName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function isSelectedSite(
  name: string,
  lat: number,
  lng: number,
  selectedArea: string,
  selectedLat: number,
  selectedLng: number,
): boolean {
  if (namesLikelySameSite(name, selectedArea)) return true;

  return (
    haversineKm(selectedLat, selectedLng, lat, lng) <
    MIN_GROWTH_AREA_DISTANCE_KM
  );
}

const EARTH_RADIUS_KM = 6371;

function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const deltaLat = toRadians(lat2 - lat1);
  const deltaLon = toRadians(lon2 - lon1);

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(deltaLon / 2) ** 2;

  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function readCache<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
): T | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return undefined;
  }

  return entry.value;
}

function writeCache<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  value: T,
  ttlMs: number,
) {
  if (cache.size >= 100) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }

  cache.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
}

function candidateCategory(category: string, type: string): string | null {
  if (category === "shop" && (type === "mall" || type === "department_store")) {
    return "Shopping mall";
  }

  if (category === "office") return "Office building";

  if (category === "building") {
    if (type === "office") return "Office building";
    if (["commercial", "retail", "yes"].includes(type)) {
      return "Commercial building";
    }
  }

  return null;
}

async function fetchNominatimCandidates(
  query: string,
  lat: number,
  lng: number,
): Promise<Candidate[]> {
  const wait = Math.max(
    0,
    NOMINATIM_MIN_INTERVAL_MS - (Date.now() - lastNominatimRequestAt),
  );
  if (wait > 0) await sleep(wait);
  lastNominatimRequestAt = Date.now();

  const delta = 0.04;
  const params = new URLSearchParams({
    q: query,
    format: "jsonv2",
    addressdetails: "1",
    limit: "20",
    viewbox: `${(lng - delta).toFixed(6)},${(lat + delta).toFixed(6)},${(lng + delta).toFixed(6)},${(lat - delta).toFixed(6)}`,
    bounded: "1",
    "accept-language": "en",
  });

  const response = await fetch(
    `${NOMINATIM_SEARCH_ENDPOINT}?${params.toString()}`,
    {
      headers: {
        "User-Agent": NOMINATIM_USER_AGENT,
        "Accept-Language": "en",
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(NOMINATIM_TIMEOUT_MS),
    },
  );

  if (!response.ok) {
    throw new Error(`Nominatim responded with ${response.status}`);
  }

  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) return [];

  const candidates: Candidate[] = [];

  for (const item of payload) {
    if (!isObject(item)) continue;

    const itemLat = Number(item.lat);
    const itemLng = Number(item.lon);
    const name =
      asString(item.name) || asString(item.display_name).split(",")[0];

    if (!name || !Number.isFinite(itemLat) || !Number.isFinite(itemLng)) {
      continue;
    }

    const distance = haversineKm(lat, lng, itemLat, itemLng);
    if (distance > MAX_CANDIDATE_DISTANCE_KM) continue;

    const category = candidateCategory(
      asString(item.category),
      asString(item.type),
    );

    if (!category) continue;

    const osmId =
      asString(item.osm_id) || `${itemLat.toFixed(5)},${itemLng.toFixed(5)}`;

    candidates.push({
      id: `${asString(item.osm_type) || "place"}:${osmId}`,
      name,
      category,
      lat: itemLat,
      lng: itemLng,
      distance_km: Number(distance.toFixed(2)),
    });
  }

  return candidates;
}

async function fetchNearbyCandidates(
  lat: number,
  lng: number,
): Promise<Candidate[]> {
  const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const cached = readCache(candidateCache, cacheKey);
  if (cached) return cached;

  const candidates: Candidate[] = [];

  for (const query of ["mall", "menara", "wisma"]) {
    try {
      candidates.push(...(await fetchNominatimCandidates(query, lat, lng)));
    } catch (error) {
      console.warn(
        `Nearby candidate search failed (${query}):`,
        formatError(error),
      );
    }
  }

  const deduped = new Map<string, Candidate>();

  for (const candidate of candidates) {
    const existing = deduped.get(candidate.id);
    if (!existing || candidate.distance_km < existing.distance_km) {
      deduped.set(candidate.id, candidate);
    }
  }

  const result = [...deduped.values()]
    .sort((a, b) => a.distance_km - b.distance_km)
    .slice(0, 12);

  writeCache(candidateCache, cacheKey, result, CANDIDATE_CACHE_TTL_MS);

  return result;
}

function candidatePrompt(candidates: Candidate[]): string {
  if (candidates.length === 0) {
    return "No OpenStreetMap commercial anchors were available. Suggest real, well-known nearby shopping malls, office buildings, or commercial buildings from local knowledge. Do not suggest transit hubs, stations, museums, or tourist landmarks.";
  }

  return [
    "Nearby OpenStreetMap commercial anchors (use these where relevant):",
    ...candidates.map(
      (candidate) =>
        `- ${candidate.name} | ${candidate.category} | ${candidate.distance_km} km away | ${candidate.lat}, ${candidate.lng}`,
    ),
  ].join("\n");
}

function parseModelOutput(raw: string): ParsedModelOutput {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  const candidates = [cleaned];
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");

  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(cleaned.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (!isObject(parsed)) continue;

      return {
        analysis: asString(parsed.analysis),
        summary: isObject(parsed.summary) ? parsed.summary : null,
        narrative: isObject(parsed.narrative) ? parsed.narrative : null,
        areas: Array.isArray(parsed.growth_areas) ? parsed.growth_areas : [],
      };
    } catch {
      // Try the next candidate.
    }
  }

  return {
    analysis: raw,
    summary: null,
    narrative: null,
    areas: [],
  };
}

function normalizeGrowthAreas(
  rawAreas: unknown[],
  candidates: Candidate[],
  lat: number,
  lng: number,
  selectedArea: string,
): GrowthArea[] {
  const normalized: GrowthArea[] = [];

  for (const raw of rawAreas) {
    if (!isObject(raw)) continue;

    const name = asString(raw.name);
    const rawLat = Number(raw.lat);
    const rawLng = Number(raw.lng);

    if (!name || !Number.isFinite(rawLat) || !Number.isFinite(rawLng)) {
      continue;
    }

    if (isSelectedSite(name, rawLat, rawLng, selectedArea, lat, lng)) {
      continue;
    }

    const normalizedName = normalizeName(name);
    const nameMatches = candidates.filter((candidate) => {
      const candidateName = normalizeName(candidate.name);
      return (
        candidateName === normalizedName ||
        candidateName.includes(normalizedName) ||
        normalizedName.includes(candidateName)
      );
    });

    const matchedCandidate = nameMatches[0];

    if (
      matchedCandidate &&
      isSelectedSite(
        matchedCandidate.name,
        matchedCandidate.lat,
        matchedCandidate.lng,
        selectedArea,
        lat,
        lng,
      )
    ) {
      continue;
    }

    const areaLat = matchedCandidate?.lat ?? rawLat;
    const areaLng = matchedCandidate?.lng ?? rawLng;
    const distance = haversineKm(lat, lng, areaLat, areaLng);

    if (
      distance > MAX_GROWTH_AREA_DISTANCE_KM ||
      distance < MIN_GROWTH_AREA_DISTANCE_KM
    ) {
      continue;
    }

    const category =
      matchedCandidate?.category ??
      (asString(raw.category) || "Commercial building");
    const excludedPattern =
      /\b(station|railway|mrt|lrt|monorail|transit|terminal|bus stop|sentral|museum|gallery)\b/i;

    if (excludedPattern.test(name) || excludedPattern.test(category)) {
      continue;
    }

    const scoreValue = Number(raw.score);
    const score = Number.isFinite(scoreValue)
      ? Math.max(0, Math.min(100, Math.round(scoreValue)))
      : 65;

    normalized.push({
      id:
        matchedCandidate?.id ??
        `${normalizedName}:${areaLat.toFixed(5)},${areaLng.toFixed(5)}`,
      name: matchedCandidate?.name ?? name,
      lat: areaLat,
      lng: areaLng,
      category,
      score,
      band: scoreBand(score),
      rationale:
        asString(raw.rationale) ||
        "Nearby area with potential for additional outlet visitor volume and appraisal demand.",
      growth_driver: asString(raw.growth_driver) || undefined,
      distance_km: Number(distance.toFixed(2)),
      source: "ai",
    });
  }

  const deduped = new Map<string, GrowthArea>();

  for (const area of normalized) {
    const key = normalizeName(area.name);
    const existing = deduped.get(key);
    if (!existing || area.score > existing.score) deduped.set(key, area);
  }

  return [...deduped.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_GROWTH_AREAS);
}

function fallbackGrowthAreas(
  candidates: Candidate[],
  selectedArea: string,
  lat: number,
  lng: number,
): GrowthArea[] {
  return candidates
    .filter(
      (candidate) =>
        !isSelectedSite(
          candidate.name,
          candidate.lat,
          candidate.lng,
          selectedArea,
          lat,
          lng,
        ),
    )
    .slice(0, 3)
    .map((candidate) => {
      const score = candidate.category === "Shopping mall" ? 68 : 62;
      return {
        id: candidate.id,
        name: candidate.name,
        lat: candidate.lat,
        lng: candidate.lng,
        category: candidate.category,
        score,
        band: scoreBand(score),
        rationale: `Unverified OpenStreetMap ${candidate.category.toLowerCase()} candidate (${candidate.distance_km} km away). Validate shopper/item fit, competition, visitor volume, and rent on site before treating as a strong site.`,
        growth_driver: "OSM candidate (unverified)",
        distance_km: candidate.distance_km,
        source: "osm",
      };
    });
}

function ensureGrowthAreaCount(
  areas: GrowthArea[],
  candidates: Candidate[],
  selectedArea: string,
  lat: number,
  lng: number,
): GrowthArea[] {
  if (areas.length >= 3) return areas.slice(0, 3);

  const result = [...areas];
  const names = new Set(result.map((area) => normalizeName(area.name)));

  for (const candidate of candidates) {
    if (result.length >= 3) break;

    const nameKey = normalizeName(candidate.name);
    if (names.has(nameKey)) continue;

    if (
      isSelectedSite(
        candidate.name,
        candidate.lat,
        candidate.lng,
        selectedArea,
        lat,
        lng,
      )
    ) {
      continue;
    }

    const score = candidate.category === "Shopping mall" ? 58 : 54;
    result.push({
      id: candidate.id,
      name: candidate.name,
      lat: candidate.lat,
      lng: candidate.lng,
      category: candidate.category,
      score,
      band: scoreBand(score),
      rationale: `Unverified OpenStreetMap ${candidate.category.toLowerCase()} candidate; validate shopper/item fit, competition, and rent on site.`,
      growth_driver: "OSM candidate (unverified)",
      distance_km: candidate.distance_km,
      source: "osm",
    });
    names.add(nameKey);
  }

  return result.sort((a, b) => b.score - a.score).slice(0, 3);
}

async function fetchWithBudget(
  lat: number,
  lng: number,
): Promise<Candidate[]> {
  return Promise.race([
    fetchNearbyCandidates(lat, lng),
    new Promise<Candidate[]>((resolve) => {
      setTimeout(() => resolve([]), CANDIDATE_FETCH_BUDGET_MS);
    }),
  ]);
}

function formatAskingRent(rent: string): string {
  if (rent === "not provided") return "Not provided";
  const numeric = Number(rent.replace(/[^\d.]/g, ""));
  const amount = /^rm\b/i.test(rent)
    ? rent
    : Number.isFinite(numeric) && numeric > 0
      ? `RM ${numeric.toLocaleString("en-MY")}`
      : `RM ${rent}`;
  return `${amount}${/\b(month|monthly|mo|\/m)\b/i.test(amount) ? "" : " / month"} (provided)`;
}

function normalizeSummary({
  raw,
  rent,
  footfall,
  areas,
  economics,
}: {
  raw: Record<string, unknown> | null;
  rent: string;
  footfall: string;
  areas: GrowthArea[];
  economics: EconomicsAssessment;
}): AnalysisSummary {
  const rawScore = Number(raw?.score);
  const fallbackScore =
    areas.length > 0
      ? Math.round(
          areas.reduce((total, area) => total + area.score, 0) / areas.length,
        )
      : 65;
  const baseScore = Number.isFinite(rawScore) ? rawScore : fallbackScore;
  const score = Math.max(
    0,
    Math.min(100, Math.round(baseScore - economics.scorePenalty)),
  );
  const band = scoreBand(score);
  const estimatedRent =
    asString(raw?.estimated_rent_range) ||
    "AI estimate unavailable — obtain a local leasing quote for this property type.";
  const askingRent =
    rent !== "not provided"
      ? formatAskingRent(rent)
      : asString(raw?.asking_rent) || "Not provided";

  const baseRentComparison =
    asString(raw?.rent_comparison) ||
    (rent !== "not provided"
      ? "Compare the asking rent with the estimated range above and validate the quote on site."
      : "No asking rent was provided; the estimated range above is an AI estimate.");

  const rentComparison =
    economics.warningNote &&
    !baseRentComparison.toLowerCase().includes("mismatch") &&
    !baseRentComparison.toLowerCase().includes("implausible")
      ? `${baseRentComparison} ${economics.warningNote}`
      : baseRentComparison;

  const footfallEstimate =
    asString(raw?.footfall_estimate) ||
    (footfall !== "not provided"
      ? `${footfall} people/day provided; validate with on-site shopper counts.`
      : "AI estimate unavailable — use on-site shopper counts.");

  return {
    score,
    band,
    estimated_rent_range: estimatedRent,
    asking_rent: askingRent,
    rent_comparison: rentComparison,
    footfall_estimate: footfallEstimate,
  };
}

async function fetchSummaryFallback({
  area,
  rent,
  footfall,
  competitors,
  ai,
}: {
  area: string;
  rent: string;
  footfall: string;
  competitors: string;
  ai: AiProvider;
}): Promise<Record<string, unknown> | null> {
  const prompt = `Estimate the missing rent and visitor-volume benchmarks for a Jewel Cafe outlet (buying pre-owned gold, jewellery, luxury watches, and designer bags) at:
- Area: ${area}
- Asking rent: ${rent === "not provided" ? "not provided" : formatAskingRent(rent)}
- User visitor volume: ${footfall === "not provided" ? "not provided" : `${footfall} people/day`}
- Competitor context: ${competitors}

Return ONLY valid JSON with this shape:
{
  "summary": {
    "estimated_rent_range": "RM 12,000–18,000 / month (AI estimate; verify with leasing)",
    "rent_comparison": "Roughly in line / moderately above / well above typical local estimates, and why.",
    "footfall_estimate": "6,000–9,000 shoppers/day (AI estimate; state the basis)."
  }
}

Give a total monthly rent range first, not only a psf rate. Be honest and concise.`;

  try {
    const response = await fetch(`${ai.apiUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ai.apiKey}`,
      },
      body: JSON.stringify({
        model: ai.model,
        messages: [
          {
            role: "system",
            content:
              "You are a precise retail leasing analyst. Return valid JSON only.",
          },
          { role: "user", content: prompt },
        ],
        temperature: 0.2,
        max_tokens: 420,
        ...(ai.provider === "deepseek"
          ? ai.jsonMode
            ? { response_format: { type: "json_object" } }
            : {}
          : { enable_thinking: false }),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(SUMMARY_TIMEOUT_MS),
    });

    if (!response.ok) return null;

    const data: unknown = await response.json();
    let content = "";

    if (isObject(data) && Array.isArray(data.choices)) {
      const first = data.choices[0];
      if (isObject(first) && isObject(first.message)) {
        content = asString(first.message.content);
      }
    }

    if (!content) return null;
    return parseModelOutput(content).summary;
  } catch {
    return null;
  }
}

function buildNarrative({
  narrative,
  summary,
  areas,
  area,
  economics,
}: {
  narrative: Record<string, unknown> | null;
  summary: AnalysisSummary;
  areas: GrowthArea[];
  area: string;
  economics: EconomicsAssessment;
}): string {
  const fallbackGrowth =
    areas.length > 0
      ? areas
          .map(
            (growthArea) =>
              `${growthArea.name} (${growthArea.score}/100, ${growthArea.band}): ${growthArea.rationale}`,
          )
          .join(" ")
      : "No nearby commercial anchors were available; validate the surrounding retail cluster on site.";

  const locationProfile =
    asString(narrative?.location_profile) ||
    `${area} is the selected site. The assessment considers shopper profile, anchor draw, and the surrounding commercial cluster for a pre-owned gold, jewellery, watch, and branded-bag outlet.`;
  const growthPotential =
    asString(narrative?.growth_potential) || fallbackGrowth;

  const baseRisks =
    asString(narrative?.key_risks) ||
    `${summary.rent_comparison} Competition, shopper/item fit, and negotiation room should be validated on site before committing.`;
  const keyRisks =
    economics.warningNote &&
    !baseRisks.toLowerCase().includes("mismatch") &&
    !baseRisks.toLowerCase().includes("implausible")
      ? `${baseRisks} ${economics.warningNote}`
      : baseRisks;

  const finalVerdict =
    asString(narrative?.final_verdict) ||
    `${summary.score}/100 — ${summary.band}. ${scoreBandDescription(summary.band)}`;

  return [
    "## Location Profile",
    locationProfile,
    "",
    "## Growth Potential",
    growthPotential,
    "",
    "## Key Risks",
    keyRisks,
    "",
    "## Final Verdict",
    finalVerdict,
  ].join("\n");
}

function summaryMarkdown(summary: AnalysisSummary): string {
  return [
    "## Score Rating",
    `**${summary.score}/100 — ${summary.band}.** ${scoreBandDescription(summary.band)}`,
    "",
    "## Estimated Rent",
    summary.estimated_rent_range,
    "",
    "## Asking Rent",
    summary.asking_rent,
    summary.rent_comparison,
    "",
    "## Visitor Volume Estimation",
    summary.footfall_estimate,
  ].join("\n");
}

export async function POST(req: Request) {
  try {
    const body: unknown = await req.json();
    if (!isObject(body)) {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 },
      );
    }

    const area = asString(body.area);
    const footfall = asString(body.footfall) || "not provided";
    const rent = asString(body.rent) || "not provided";
    const competitors = asString(body.competitors) || "not provided";
    const lat = Number(body.lat);
    const lng = Number(body.lng);

    if (!area) {
      return NextResponse.json(
        { error: "A selected location is required." },
        { status: 400 },
      );
    }

    const hasCoordinates =
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180;

    const cacheKey = JSON.stringify({
      version: 9,
      area,
      lat: hasCoordinates ? lat.toFixed(5) : "",
      lng: hasCoordinates ? lng.toFixed(5) : "",
      footfall,
      rent,
      competitors,
    });

    const cached = readCache(analysisCache, cacheKey);
    if (cached) {
      return NextResponse.json(cached, {
        headers: { "X-Analysis-Cache": "HIT" },
      });
    }

    const economics = evaluateEconomicsMismatch(rent, footfall);
    const candidates = hasCoordinates
      ? (await fetchWithBudget(lat, lng)).filter(
          (candidate) =>
            !isSelectedSite(
              candidate.name,
              candidate.lat,
              candidate.lng,
              area,
              lat,
              lng,
            ),
        )
      : [];

    const footfallLine =
      footfall !== "not provided"
        ? `${footfall} people/day (user estimate)`
        : "not provided — provide a rough estimated daily visitor volume range for this area/property type and explicitly label it as an AI estimate";

    const rentLine =
      rent !== "not provided"
        ? formatAskingRent(rent)
        : "not provided — give a rough AI-estimated monthly RM range for this area/property type, explicitly labeled as an AI estimate";

    const prompt = `Act as an expert retail location analyst for Jewel Cafe, a Malaysian chain that buys pre-owned gold, jewellery, luxury watches, and designer bags for instant cash or bank transfer.

Evaluate the selected site for a new outlet:
- Location/Building Name: ${area}
- Coordinates: ${hasCoordinates ? `${lat}, ${lng}` : "not provided"}
- Visitor Volume / Day: ${footfallLine}
- Monthly Asking Rent: ${rentLine}
- Shopper & Item Fit: assess typical mall/area visitors, the valuables they are likely to bring (gold, jewellery, luxury watches, designer bags), and movement across Chinese, Malay, Indian, and other local groups.
- Local Market & Competitor Presence: ${competitors}; assess nearby pawn, gold, jewellery, watch, and branded-resale competition.

${candidatePrompt(candidates)}

Return ONLY a valid JSON object (no markdown fences and no text before or after it) with this exact shape:
{
  "summary": {
    "score": 0,
    "estimated_rent_range": "RM 12,000–18,000 / month (AI estimate; verify with leasing)",
    "asking_rent": "RM 18,000 / month (provided) or Not provided",
    "rent_comparison": "Roughly in line / moderately above / well above the estimated local range, and the cost-pressure implication.",
    "footfall_estimate": "6,000–9,000 shoppers/day (AI estimate; state the basis)."
  },
  "narrative": {
    "location_profile": "1 sentence on the site, shopper profile, and item fit.",
    "growth_potential": "2 sentences on nearby demand drivers and the strongest areas.",
    "key_risks": "1 sentence including rent pressure and competition.",
    "final_verdict": "1 sentence with the band and the main condition for proceeding."
  },
  "growth_areas": [
    {
      "name": "Real nearby shopping mall, office building, or commercial building",
      "lat": 3.123456,
      "lng": 101.123456,
      "score": 0,
      "category": "Shopping mall | Office building | Commercial building",
      "rationale": "One sentence on shopper/item fit, anchor draw, competition, and rent."
    }
  ]
}

Score bands (0–100), applied honestly and consistently:
- 80–100 Strong: strong overall viability for a Jewel Cafe outlet—clear shopper/item fit for gold, jewellery, watches, and branded bags, strong anchor draw and access, healthy visitor volume and surrounding retail activity, manageable competition, and asking/estimated rent that is reasonable or well-positioned for the market without severe mismatch. Score 80+ when these conditions are clearly met.
- 65–79 Secondary: solid secondary potential, or good location signals that still carry moderate rent pressure, higher competition, or unverified assumptions needing on-site validation.
- Below 65 Weak: weak shopper/item fit, poor access/anchor draw, heavy competition, or rent that is high/mismatched relative to local benchmarks and visitor volume.
The summary.score is the overall rating for the selected site. Score every growth area with the same bands.

Rent comparison & extreme-input rule:
- If an asking rent is provided, state a rough estimated market range for that area/property type, compare the asking rent (roughly in line, moderately above, or well above typical estimates), and factor the cost pressure into summary.score and ## Key Risks.
- If the user's visitor volume and asking rent are implausible or severely mismatched (such as very low daily visitor volume paired with very high monthly rent), explicitly flag the mismatch as unrealistic or high-risk in rent_comparison and key_risks, and score summary.score conservatively.
- If no asking rent is provided, give a rough estimated range explicitly labeled as an AI estimate.
- Always state both the estimated rent range and the asking-rent status.

Visitor volume estimation:
- Give a daily visitor volume range and state the basis (anchors, mall type, day-of-week, tourism, office population).
- If the user provided visitor volume, reconcile it with your own range rather than ignoring it.

Growth area rules:
- Provide exactly 3 real nearby areas within 6 km of the selected site.
- Use only shopping malls, office buildings, commercial buildings, or dense retail/commercial buildings. Never include transit hubs, stations, museums, or tourist landmarks.
- Prefer the provided OpenStreetMap anchors when relevant; do not invent coordinates far from the selected site.
- Each rationale must cover shopper/item fit for gold, jewellery, watches, and branded bags, plus access/anchor draw, competition, and rent.
- score must be a number between 0 and 100, not a string.
- Use “visitor volume” in all user-facing prose; do not use the word “footfall”.
- Keep the total narrative under 120 words; one sentence per field. Do not put Markdown headings inside the narrative fields.`;

    const ai = resolveAiProvider();

    if (!ai) {
      return NextResponse.json(
        {
          error:
            "DeepSeek is not configured. Add DEEPSEEK_API_KEY to .env, or configure the OMLX fallback.",
        },
        { status: 503 },
      );
    }

    console.log(`[analyze] provider=${ai.provider} model=${ai.model}`);

    const response = await fetch(`${ai.apiUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ai.apiKey}`,
      },
      body: JSON.stringify({
        model: ai.model,
        messages: [
          {
            role: "system",
            content:
              "You are a precise commercial real estate analyst. You always return valid JSON only.",
          },
          { role: "user", content: prompt },
        ],
        temperature: 0.2,
        max_tokens: 900,
        ...(ai.provider === "deepseek"
          ? ai.jsonMode
            ? { response_format: { type: "json_object" } }
            : {}
          : { enable_thinking: false }),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    });

    if (!response.ok) {
      const details = await response.text().catch(() => "");
      throw new Error(
        `AI provider responded with ${response.status}${details ? `: ${details.slice(0, 200)}` : ""}`,
      );
    }

    const aiData: unknown = await response.json();
    let content = "";

    let finishReason = "";
    if (isObject(aiData) && Array.isArray(aiData.choices)) {
      const first = aiData.choices[0];
      if (isObject(first)) {
        finishReason = asString(first.finish_reason);
        if (isObject(first.message)) {
          content = asString(first.message.content);
        }
      }
    }

    if (process.env.NODE_ENV !== "production") {
      console.log(
        "[analyze] finish",
        finishReason,
        "chars",
        content.length,
        "usage",
        JSON.stringify(isObject(aiData) ? (aiData.usage ?? null) : null),
        "head",
        content.slice(0, 500),
      );
    }

    if (!content) {
      throw new Error("The AI service returned an empty response.");
    }

    const parsed = parseModelOutput(content);
    const normalizedAreas = normalizeGrowthAreas(
      parsed.areas,
      candidates,
      hasCoordinates ? lat : 0,
      hasCoordinates ? lng : 0,
      area,
    );

    const growthAreas = ensureGrowthAreaCount(
      normalizedAreas.length > 0
        ? normalizedAreas
        : fallbackGrowthAreas(
            candidates,
            area,
            hasCoordinates ? lat : 0,
            hasCoordinates ? lng : 0,
          ),
      candidates,
      area,
      hasCoordinates ? lat : 0,
      hasCoordinates ? lng : 0,
    );

    let rawSummary = parsed.summary;
    const summaryIsIncomplete =
      !rawSummary ||
      !asString(rawSummary.estimated_rent_range) ||
      !asString(rawSummary.footfall_estimate);

    if (summaryIsIncomplete) {
      const fallbackSummary = await fetchSummaryFallback({
        area,
        rent,
        footfall,
        competitors,
        ai,
      });

      if (fallbackSummary) {
        rawSummary = { ...(rawSummary ?? {}), ...fallbackSummary };
      }
    }

    const summary = normalizeSummary({
      raw: rawSummary,
      rent,
      footfall,
      areas: growthAreas,
      economics,
    });
    const narrative =
      parsed.analysis ||
      buildNarrative({
        narrative: parsed.narrative,
        summary,
        areas: growthAreas,
        area,
        economics,
      });
    const analysis = `${summaryMarkdown(summary)}\n\n${narrative}`.trim();

    const result: AnalyzeResponse = {
      analysis,
      summary,
      growth_areas: growthAreas,
    };

    writeCache(analysisCache, cacheKey, result, ANALYSIS_CACHE_TTL_MS);

    return NextResponse.json(result, {
      headers: {
        "X-Analysis-Cache": "MISS",
        "X-AI-Provider": ai.provider,
      },
    });
  } catch (error) {
    const message = formatError(error);
    console.error("AI Error:", message);

    if (/timeout|aborted|abort/i.test(message)) {
      return NextResponse.json(
        {
          error:
            "The AI analyst took too long to respond. Please try again with a shorter report or a faster model.",
        },
        { status: 504 },
      );
    }

    return NextResponse.json(
      { error: "Failed to generate AI report." },
      { status: 500 },
    );
  }
}