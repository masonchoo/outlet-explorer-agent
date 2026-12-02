import { NextResponse } from "next/server";
import type { AnalyzeResponse, GrowthArea } from "@/app/lib/analysis-types";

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
  areas: unknown[];
};

const ANALYSIS_CACHE_TTL_MS = 10 * 60 * 1000;
const CANDIDATE_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_GROWTH_AREAS = 4;
const MAX_CANDIDATE_DISTANCE_KM = 4;
const MAX_GROWTH_AREA_DISTANCE_KM = 8;
const MIN_GROWTH_AREA_DISTANCE_KM = 0.15;
const CANDIDATE_FETCH_BUDGET_MS = 6_000;
const NOMINATIM_MIN_INTERVAL_MS = 1_100;
const NOMINATIM_TIMEOUT_MS = 4_000;
const LLM_TIMEOUT_MS = 52_000;
const NOMINATIM_USER_AGENT =
  "JewelCafeOutletExplorer/1.0 (internal outlet analysis)";
const NOMINATIM_SEARCH_ENDPOINT =
  "https://nominatim.openstreetmap.org/search";

const analysisCache = new Map<string, CacheEntry<AnalyzeResponse>>();
const candidateCache = new Map<string, CacheEntry<Candidate[]>>();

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

function normalizeName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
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

function candidateCategory(category: string, type: string): string {
  if (category === "shop" && type === "mall") return "Shopping mall";
  if (category === "railway") return "Transit hub";
  if (category === "tourism") return "Landmark";
  if (category === "office" || (category === "building" && type === "office")) {
    return "Office building";
  }
  if (category === "place") return "Neighbourhood";

  return "Anchor";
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

  const delta = 0.035;
  const params = new URLSearchParams({
    q: query,
    format: "jsonv2",
    addressdetails: "1",
    limit: "12",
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
    const name = asString(item.name) || asString(item.display_name).split(",")[0];

    if (
      !name ||
      !Number.isFinite(itemLat) ||
      !Number.isFinite(itemLng)
    ) {
      continue;
    }

    const distance = haversineKm(lat, lng, itemLat, itemLng);
    if (distance > MAX_CANDIDATE_DISTANCE_KM) continue;

    const category = candidateCategory(
      asString(item.category),
      asString(item.type),
    );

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

  for (const query of ["shopping mall", "museum", "railway station"]) {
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
    return "No OpenStreetMap candidate anchors were available. Suggest real, well-known nearby areas from your local knowledge.";
  }

  return [
    "Nearby OpenStreetMap anchors:",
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
        areas: Array.isArray(parsed.growth_areas)
          ? parsed.growth_areas
          : [],
      };
    } catch {
      // Try the next candidate.
    }
  }

  return { analysis: raw, areas: [] };
}

function normalizeGrowthAreas(
  rawAreas: unknown[],
  candidates: Candidate[],
  lat: number,
  lng: number,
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

    const normalizedName = normalizeName(name);
    const nameMatches = candidates.filter((candidate) => {
      const candidateName = normalizeName(candidate.name);
      return (
        candidateName === normalizedName ||
        candidateName.includes(normalizedName) ||
        normalizedName.includes(candidateName)
      );
    });

    // A transit stop often shares its name with the mall or museum next to
    // it. Prefer the non-transit anchor when the LLM names that place.
    const matchedCandidate =
      nameMatches.find((candidate) => candidate.category !== "Transit hub") ??
      nameMatches[0];

    const areaLat = matchedCandidate?.lat ?? rawLat;
    const areaLng = matchedCandidate?.lng ?? rawLng;
    const distance = haversineKm(lat, lng, areaLat, areaLng);

    if (
      distance > MAX_GROWTH_AREA_DISTANCE_KM ||
      distance < MIN_GROWTH_AREA_DISTANCE_KM
    ) {
      continue;
    }

    const scoreValue = Number(raw.score);
    const score = Number.isFinite(scoreValue)
      ? Math.max(0, Math.min(100, Math.round(scoreValue)))
      : 70;

    normalized.push({
      id:
        matchedCandidate?.id ??
        `${normalizedName}:${areaLat.toFixed(5)},${areaLng.toFixed(5)}`,
      name: matchedCandidate?.name ?? name,
      lat: areaLat,
      lng: areaLng,
      category:
        matchedCandidate?.category ??
        (asString(raw.category) || "Neighbourhood"),
      score,
      rationale:
        asString(raw.rationale) ||
        "Nearby area with potential for additional outlet foot traffic and appraisal demand.",
      growth_driver: asString(raw.growth_driver) || undefined,
      distance_km: Number(distance.toFixed(2)),
      source: "ai",
    });
  }

  const deduped = new Map<string, GrowthArea>();

  for (const area of normalized) {
    const key = `${normalizeName(area.name)}:${area.lat.toFixed(4)}:${area.lng.toFixed(4)}`;
    const existing = deduped.get(key);
    if (!existing || area.score > existing.score) deduped.set(key, area);
  }

  return [...deduped.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_GROWTH_AREAS);
}

function fallbackGrowthAreas(candidates: Candidate[]): GrowthArea[] {
  return candidates.slice(0, 3).map((candidate) => ({
    id: candidate.id,
    name: candidate.name,
    lat: candidate.lat,
    lng: candidate.lng,
    category: candidate.category,
    score: candidate.category === "Shopping mall" ? 78 : 72,
    rationale: `Nearby ${candidate.category.toLowerCase()} anchor identified from OpenStreetMap. Validate foot traffic, competition, and rent before committing.`,
    growth_driver: "OSM growth anchor",
    distance_km: candidate.distance_km,
    source: "osm",
  }));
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

    const candidates = hasCoordinates
      ? await fetchWithBudget(lat, lng)
      : [];

    const footfallLine =
      footfall !== "not provided"
        ? `${footfall} people/day (user estimate)`
        : "not provided — provide a rough estimated daily foot traffic range for this area/property type and explicitly label it as an AI estimate";

    const rentLine =
      rent !== "not provided"
        ? `RM ${rent}/month (user asking or estimated rent) — compare against a rough estimated typical monthly RM benchmark for this area/property type and note the approximate comparison/ratio`
        : "not provided — provide a rough estimated monthly RM range for this area/property type and explicitly label it as an AI estimate";

    const prompt = `Act as an expert commercial outlet/retail analyst for Jewel Cafe, a second-hand buying and recycling specialty chain that appraises and purchases pre-owned valuables—such as gold, jewelry, luxury watches, and designer bags—for instant cash or bank transfer currently operating in Malaysia.

Evaluate this potential new outlet for on-the-ground scouting:
- Location/Building Name: ${area}
- Coordinates: ${hasCoordinates ? `${lat}, ${lng}` : "not provided"}
- Foot Traffic / Day: ${footfallLine}
- Monthly Rent (RM): ${rentLine}
- Shopper & Item Fit: Evaluate typical mall/area visitors, likely item categories they bring (gold, jewelry, luxury watches, designer bags/valuables), and customer movements across Chinese, Malay, Indian, and other local groups
- Local Market & Competitor Presence: ${competitors} (assess surrounding retail/market activity and nearby pawn/gold/second-hand/resale competition)

${candidatePrompt(candidates)}

Return ONLY a valid JSON object (no markdown fences and no text before or after it) with this exact shape:
{
  "analysis": "A concise Markdown report under 600 words using separate Markdown headings: ## Location Profile, ## Growth Potential, ## Key Risks, ## Final Verdict.",
  "growth_areas": [
    {
      "name": "Real nearby neighbourhood or anchor name",
      "lat": 3.123456,
      "lng": 101.123456,
      "score": 0,
      "category": "Shopping mall",
      "rationale": "Two sentences explaining why this nearby area has growth potential for a Jewel Cafe outlet.",
      "growth_driver": "Short 2-4 word label"
    }
  ]
}

Growth Area Score Rubric (0-100):
- Base each score on: (1) local market strength & competition balance, (2) shopper & item fit (likelihood of nearby visitors carrying gold, jewelry, luxury watches, or designer bags for appraisal), (3) anchor/accessibility draw and proximity, and (4) how the provided or estimated rent compares against a rough estimated local benchmark.
- 80-100: Strong local market/anchor draw, clear fit for valuable/appraisal items, manageable competition, and reasonable rent vs. rough benchmark.
- 65-79: Solid secondary potential or moderate trade-offs (e.g., tighter competition, mixed item fit, or moderately elevated rent vs. rough benchmark) needing on-site validation.
- Below 65: Weak shopper/item fit, heavy saturation, or rent that appears high relative to typical local estimates.

Rules:
- Provide 3 or 4 growth areas.
- Every area must be within 6 km of the selected site.
- Prefer the provided OpenStreetMap anchors when they are relevant.
- Do not invent coordinates far from the selected site.
- score must be a number between 0 and 100, not a string, following the rubric above.
- When monthly rent is provided, state a rough estimated typical RM benchmark for that area/property type, note how the provided rent compares/ratios against it, and clearly label the benchmark as an AI estimate.
- Whenever foot traffic or monthly rent is not provided, give a rough estimated range and explicitly label it as an AI estimate to be verified on site or with leasing.
- Cover shopper profile, item fit (gold, jewelry, watches, designer bags), and customer movement across Chinese, Malay, Indian, or other groups, plus local market conditions.
- Keep the analysis concise so the response is fast.`;

    const apiUrl = process.env.OMLX_API_URL;
    const apiKey = process.env.OMLX_API_KEY;
    const model = process.env.OMLX_MODEL;

    if (!apiUrl || !model) {
      throw new Error("The AI service is not configured.");
    }

    const response = await fetch(`${apiUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey ?? ""}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content:
              "You are a precise commercial real estate analyst. You always return valid JSON only.",
          },
          { role: "user", content: prompt },
        ],
        temperature: 0.35,
        max_tokens: 1600,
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

    if (isObject(aiData) && Array.isArray(aiData.choices)) {
      const first = aiData.choices[0];
      if (isObject(first) && isObject(first.message)) {
        content = asString(first.message.content);
      }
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
    );

    const growthAreas =
      normalizedAreas.length > 0
        ? normalizedAreas
        : fallbackGrowthAreas(candidates);

    const analysis =
      parsed.analysis ||
      "The AI analyst returned nearby growth areas without a written report.";

    const result: AnalyzeResponse = {
      analysis,
      growth_areas: growthAreas,
    };

    writeCache(analysisCache, cacheKey, result, ANALYSIS_CACHE_TTL_MS);

    return NextResponse.json(result, {
      headers: { "X-Analysis-Cache": "MISS" },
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