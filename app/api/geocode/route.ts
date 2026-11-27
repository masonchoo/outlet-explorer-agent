import { NextResponse } from "next/server";
import type {
  GeocodeResult,
  GeocodeSource,
  ReverseGeocodeResult,
} from "@/app/lib/geocode-types";

type Bias = { lat: number; lng: number };

type InternalResult = GeocodeResult & {
  aliases: string[];
  importance?: number;
  matchScore: number;
  distanceKm?: number;
  score: number;
};

type CacheEntry<T> = {
  value: T;
  expiresAt: number;
};

class UpstreamError extends Error {
  status: number;
  source: string;

  constructor(source: string, status: number) {
    super(`${source} responded with ${status}`);
    this.name = "UpstreamError";
    this.source = source;
    this.status = status;
  }
}

interface PhotonProperties {
  osm_type?: string;
  osm_id?: string | number;
  osm_key?: string;
  osm_value?: string;
  type?: string;
  name?: string;
  housenumber?: string;
  street?: string;
  locality?: string;
  district?: string;
  city?: string;
  county?: string;
  state?: string;
  country?: string;
  postcode?: string;
  extent?: number[];
}

interface PhotonFeature {
  geometry?: { coordinates?: number[] };
  properties?: PhotonProperties;
}

interface PhotonResponse {
  features?: PhotonFeature[];
}

interface NominatimItem {
  osm_type?: string;
  osm_id?: string | number;
  lat?: string;
  lon?: string;
  category?: string;
  type?: string;
  importance?: number;
  name?: string;
  display_name?: string;
  address?: Record<string, string | undefined>;
  namedetails?: Record<string, string | undefined>;
  boundingbox?: string[];
}

const USER_AGENT =
  "JewelCafeOutletExplorer/1.0 (internal outlet location analysis; OpenStreetMap place search)";
const PHOTON_SEARCH_ENDPOINT = "https://photon.komoot.io/api/";
const PHOTON_REVERSE_ENDPOINT = "https://photon.komoot.io/reverse";
const NOMINATIM_SEARCH_ENDPOINT =
  "https://nominatim.openstreetmap.org/search";
const NOMINATIM_REVERSE_ENDPOINT =
  "https://nominatim.openstreetmap.org/reverse";

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 250;
const NOMINATIM_MIN_INTERVAL_MS = 1_100;
const UPSTREAM_TIMEOUT_MS = 3_000;
const SEARCH_RESULT_LIMIT = 8;

const searchCache = new Map<string, CacheEntry<GeocodeResult[]>>();
const reverseCache = new Map<string, CacheEntry<ReverseGeocodeResult>>();

const GENERIC_QUERIES = new Set([
  "mall",
  "shopping mall",
  "shopping centre",
  "shopping center",
  "department store",
  "office",
  "office building",
  "tower",
  "hotel",
  "park",
  "landmark",
  "attraction",
  "station",
  "train station",
  "mrt station",
  "lrt station",
  "transit",
]);

let nominatimGate: Promise<void> = Promise.resolve();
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

/**
 * Nominatim's public usage policy asks for at most one request per second.
 * Serialising calls keeps the app inside that limit and also spaces out
 * bursts of reverse-geocoding requests from map clicks.
 */
function scheduleNominatim<T>(task: () => Promise<T>): Promise<T> {
  const run = nominatimGate.then(async () => {
    const wait = Math.max(
      0,
      NOMINATIM_MIN_INTERVAL_MS -
        (Date.now() - lastNominatimRequestAt),
    );

    if (wait > 0) await sleep(wait);
    lastNominatimRequestAt = Date.now();

    return task();
  });

  nominatimGate = run.then(
    () => undefined,
    () => undefined,
  );

  return run;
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

  // Refresh recency so a hot query is not evicted first.
  cache.delete(key);
  cache.set(key, entry);

  return entry.value;
}

function writeCache<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  value: T,
) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }

  cache.set(key, {
    value,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

function stringValue(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  return "";
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeOsmType(value: string | undefined): string {
  const type = (value ?? "").toLowerCase();

  if (type === "w" || type === "way") return "way";
  if (type === "n" || type === "node") return "node";
  if (type === "r" || type === "relation") return "relation";

  return type || "unknown";
}

function uniqueParts(parts: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of parts) {
    const value = part?.trim();
    if (!value) continue;

    const key = value.toLowerCase();
    if (seen.has(key)) continue;

    seen.add(key);
    result.push(value);
  }

  return result;
}

function photonDisplayName(
  properties: PhotonProperties,
  name: string,
): string {
  const street =
    properties.housenumber && properties.street
      ? `${properties.housenumber} ${properties.street}`
      : properties.street;

  return uniqueParts([
    name,
    street,
    properties.locality,
    properties.district,
    properties.city,
    properties.county,
    properties.state,
    properties.postcode,
    properties.country,
  ]).join(", ");
}

function nominatimDisplayName(
  item: NominatimItem,
  name: string,
): string {
  const address = item.address;
  const explicit = stringValue(item.display_name);
  if (explicit) return explicit;
  if (!address) return name;

  const street =
    address.house_number && address.road
      ? `${address.house_number} ${address.road}`
      : address.road;

  return uniqueParts([
    name,
    street,
    address.neighbourhood,
    address.suburb,
    address.city ?? address.town ?? address.village ?? address.municipality,
    address.state,
    address.postcode,
    address.country,
  ]).join(", ");
}

function parseNominatimBbox(
  boundingbox: string[] | undefined,
): [number, number, number, number] | undefined {
  if (!Array.isArray(boundingbox) || boundingbox.length < 4) return undefined;

  const [south, north, west, east] = boundingbox.map(Number);
  if (![south, north, west, east].every(Number.isFinite)) return undefined;

  return [south, west, north, east];
}

function collectAliases(
  namedetails: Record<string, string | undefined> | undefined,
  name: string,
): string[] {
  if (!namedetails) return [];

  const aliases = new Set<string>();
  const canonical = normalizeText(name);
  const preferredKeys = new Set([
    "name:en",
    "alt_name",
    "old_name",
    "short_name",
    "official_name",
    "loc_name",
    "int_name",
    "brand",
    "operator",
  ]);

  for (const [key, value] of Object.entries(namedetails)) {
    if (!value) continue;
    if (!preferredKeys.has(key) && !key.startsWith("name:")) continue;

    for (const alias of value.split(";")) {
      const trimmed = alias.trim();
      if (!trimmed) continue;

      const normalized = normalizeText(trimmed);
      if (!normalized || normalized === canonical) continue;

      aliases.add(trimmed);
    }
  }

  return [...aliases].slice(0, 24);
}

function normalizeText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function tokenize(value: string): string[] {
  return normalizeText(value).split(" ").filter(Boolean);
}

function diceCoefficient(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;

  const aBigrams = new Map<string, number>();

  for (let index = 0; index < a.length - 1; index += 1) {
    const gram = a.slice(index, index + 2);
    aBigrams.set(gram, (aBigrams.get(gram) ?? 0) + 1);
  }

  let intersection = 0;

  for (let index = 0; index < b.length - 1; index += 1) {
    const gram = b.slice(index, index + 2);
    const count = aBigrams.get(gram) ?? 0;

    if (count > 0) {
      intersection += 1;
      aBigrams.set(gram, count - 1);
    }
  }

  return (2 * intersection) / (a.length + b.length - 2);
}

function tokenMatches(queryToken: string, candidateToken: string): boolean {
  if (queryToken === candidateToken) return true;
  if (queryToken.length >= 2 && candidateToken.startsWith(queryToken)) {
    return true;
  }
  if (
    candidateToken.length >= 2 &&
    queryToken.startsWith(candidateToken)
  ) {
    return true;
  }

  return false;
}

/**
 * Scores a candidate name against the query. Exact and prefix matches dominate,
 * while token coverage handles longer OSM names such as
 * "AEON Bukit Tinggi Shopping Centre" for the query "Aeon Mall Bukit Tinggi".
 */
function scoreName(query: string, candidate: string): number {
  const normalizedQuery = normalizeText(query);
  const normalizedCandidate = normalizeText(candidate);

  if (!normalizedQuery || !normalizedCandidate) return 0;

  if (normalizedCandidate === normalizedQuery) return 120;

  if (normalizedCandidate.startsWith(normalizedQuery)) {
    return Math.max(
      90,
      105 - (normalizedCandidate.length - normalizedQuery.length),
    );
  }

  if (
    normalizedQuery.startsWith(normalizedCandidate) &&
    normalizedCandidate.length >= 3
  ) {
    return 85;
  }

  if (normalizedCandidate.includes(normalizedQuery)) return 80;

  const queryTokens = tokenize(normalizedQuery);
  const candidateTokens = tokenize(normalizedCandidate);
  const candidateTokenSet = new Set(candidateTokens);

  let overlap = 0;

  for (const queryToken of queryTokens) {
    const matched = candidateTokens.some((candidateToken) =>
      tokenMatches(queryToken, candidateToken),
    );

    if (candidateTokenSet.has(queryToken) || matched) overlap += 1;
  }

  const coverage =
    queryTokens.length > 0 ? overlap / queryTokens.length : 0;

  if (coverage === 1) return 72;
  if (coverage >= 0.66) return 55 + coverage * 10;
  if (coverage >= 0.5) return 42;
  if (overlap === 1) return 28;

  const similarity = diceCoefficient(
    normalizedQuery,
    normalizedCandidate,
  );

  if (similarity >= 0.75) return 40 + similarity * 20;
  if (similarity >= 0.55) return 15 + similarity * 20;

  return 0;
}

function bestMatch(query: string, result: InternalResult) {
  let bestScore = scoreName(query, result.name);
  let matchedAlias: string | undefined;

  for (const alias of result.aliases) {
    const aliasScore = scoreName(query, alias);

    if (aliasScore > bestScore) {
      bestScore = aliasScore;
      matchedAlias = alias;
    }
  }

  return { score: bestScore, matchedAlias };
}

function categoryBoost(result: InternalResult): number {
  const category = `${result.category}/${result.type}`.toLowerCase();

  if (category.startsWith("highway/bus_stop")) return -30;
  if (category.startsWith("highway/")) return -15;
  if (category.startsWith("amenity/parking")) return -18;
  if (category.startsWith("shop/mall")) return 30;
  if (category.startsWith("shop/department_store")) return 22;
  if (category.startsWith("building/retail")) return 22;
  if (
    category.startsWith("building/office") ||
    category.startsWith("office/")
  ) {
    return 20;
  }
  if (category.startsWith("tourism/")) return 18;
  if (category.startsWith("shop/")) return 10;
  if (
    category.startsWith("landuse/") ||
    category.startsWith("natural/") ||
    category.startsWith("waterway/") ||
    category.startsWith("place/plot")
  ) {
    return -14;
  }
  if (category.startsWith("amenity/")) return 6;
  if (category.startsWith("leisure/")) return 10;
  if (category.startsWith("railway/")) return 6;
  if (category.startsWith("public_transport/")) return 6;
  if (category.startsWith("place/")) return 4;

  return 0;
}

function categoryHintBoost(query: string, result: InternalResult): number {
  const normalized = normalizeText(query);
  const category = `${result.category}/${result.type}`.toLowerCase();
  let boost = 0;

  if (/\b(mall|shopping|retail|plaza|outlet)\b/.test(normalized)) {
    if (
      category.includes("shop/mall") ||
      category.includes("building/retail") ||
      category.includes("shop/department_store")
    ) {
      boost += 14;
    }
  }

  if (
    /\b(office|tower|menara|building|headquarters|hq)\b/.test(
      normalized,
    )
  ) {
    if (
      category.startsWith("office/") ||
      category.includes("building/office") ||
      category.includes("building/commercial")
    ) {
      boost += 12;
    }
  }

  if (/\b(hotel|resort|stay)\b/.test(normalized)) {
    if (category.includes("tourism/hotel")) boost += 14;
  }

  if (
    /\b(station|sentral|terminal|mrt|lrt|monorail|transit)\b/.test(
      normalized,
    )
  ) {
    if (
      category.startsWith("railway/") ||
      category.startsWith("public_transport/")
    ) {
      boost += 14;
    }
  }

  if (/\b(park|garden|greenspace)\b/.test(normalized)) {
    if (category.startsWith("leisure/park")) boost += 12;
  }

  if (
    /\b(landmark|attraction|tower|museum|gallery)\b/.test(normalized)
  ) {
    if (category.startsWith("tourism/")) boost += 10;
  }

  return boost;
}

function isCrediblePoi(result: InternalResult): boolean {
  const category = result.category.toLowerCase();
  const type = result.type.toLowerCase();

  if (
    ["parking", "fuel", "car_repair", "car_wash"].includes(type) &&
    ["amenity", "building", "shop"].includes(category)
  ) {
    return false;
  }

  return [
    "shop",
    "building",
    "tourism",
    "office",
    "amenity",
    "leisure",
    "craft",
    "healthcare",
  ].includes(category);
}

function isLowValueResult(result: InternalResult): boolean {
  const category = `${result.category}/${result.type}`.toLowerCase();

  return (
    category.startsWith("highway/bus_stop") ||
    category.startsWith("highway/service") ||
    category.startsWith("highway/footway") ||
    category.startsWith("amenity/parking") ||
    category.startsWith("place/plot") ||
    category.startsWith("landuse/") ||
    category.startsWith("natural/") ||
    category.startsWith("waterway/")
  );
}

function isGenericCategoryQuery(query: string): boolean {
  return GENERIC_QUERIES.has(normalizeText(query));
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

function proximityBoost(result: InternalResult, bias: Bias): number {
  const lat = Number(result.lat);
  const lon = Number(result.lon);

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return 0;

  const distance = haversineKm(bias.lat, bias.lng, lat, lon);

  if (distance < 1) return 18;
  if (distance < 3) return 15;
  if (distance < 10) return 11;
  if (distance < 25) return 7;
  if (distance < 75) return 3;

  return 0;
}

const GENERIC_QUERY_TOKENS = new Set([
  "the",
  "of",
  "and",
  "mall",
  "megamall",
  "shopping",
  "centre",
  "center",
  "plaza",
  "outlet",
  "department",
  "store",
  "building",
  "office",
]);

function hasStrongResult(
  query: string,
  results: InternalResult[],
): boolean {
  if (results.length === 0) return false;

  const significantTokens = tokenize(query).filter(
    (token) => !GENERIC_QUERY_TOKENS.has(token),
  );

  if (significantTokens.length === 0) return true;

  return results.some((result) => {
    const haystack = [
      result.name,
      result.display_name,
      ...result.aliases,
    ].join(" ");
    const tokens = tokenize(haystack);

    return significantTokens.every((token) =>
      tokens.some((candidate) => tokenMatches(token, candidate)),
    );
  });
}

function buildFallbackQueries(query: string): string[] {
  const queries = [query];
  const normalized = normalizeText(query);

  if (/\b(mall|megamall|shopping mall)\b/.test(normalized)) {
    const stripped = query
      .replace(
        /\b(megamall|shopping mall|shopping centre|shopping center|mall)\b/gi,
        " ",
      )
      .replace(/\s+/g, " ")
      .trim();

    if (stripped) {
      const shoppingCentreQuery = `${stripped} shopping centre`;
      if (normalizeText(shoppingCentreQuery) !== normalized) {
        queries.push(shoppingCentreQuery);
      }
    }
  }

  return queries.slice(0, 2);
}

function isRetryableError(error: unknown): boolean {
  // Do not retry timeouts: retrying a slow request doubles the user's wait.
  // A 429/5xx response is quick and is worth one immediate second attempt.
  return (
    error instanceof UpstreamError &&
    (error.status === 429 || error.status >= 500)
  );
}

function parseBias(
  latValue: string | null,
  lngValue: string | null,
): Bias | undefined {
  if (!latValue || !lngValue) return undefined;

  const lat = Number(latValue);
  const lng = Number(lngValue);

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  ) {
    return undefined;
  }

  return { lat, lng };
}

async function fetchJson(
  url: string,
  source: string,
): Promise<unknown> {
  const response = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      "Accept-Language": "en",
      Accept: "application/json",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new UpstreamError(source, response.status);
  }

  return response.json() as Promise<unknown>;
}

function normalizePhotonFeature(
  feature: PhotonFeature,
): InternalResult | null {
  const properties = feature.properties;
  const coordinates = feature.geometry?.coordinates;

  if (
    !properties ||
    !Array.isArray(coordinates) ||
    coordinates.length < 2
  ) {
    return null;
  }

  const lon = Number(coordinates[0]);
  const lat = Number(coordinates[1]);

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const fallbackName =
    uniqueParts([
      properties.name,
      properties.street,
      properties.city,
      properties.country,
    ])[0] ?? "Unknown place";

  const name = stringValue(properties.name) || fallbackName;
  const extent =
    Array.isArray(properties.extent) && properties.extent.length >= 4
      ? properties.extent.map(Number)
      : undefined;

  const bbox: [number, number, number, number] | undefined =
    extent && extent.slice(0, 4).every(Number.isFinite)
      ? [extent[1], extent[0], extent[3], extent[2]]
      : undefined;

  const osmId =
    stringValue(properties.osm_id) || `${lat.toFixed(6)},${lon.toFixed(6)}`;
  const osmType = normalizeOsmType(properties.osm_type);

  return {
    id: `${osmType}:${osmId}`,
    name,
    display_name: photonDisplayName(properties, name),
    lat: String(lat),
    lon: String(lon),
    category: stringValue(properties.osm_key) || "place",
    type:
      stringValue(properties.osm_value) ||
      stringValue(properties.type) ||
      "place",
    bbox,
    source: "photon",
    aliases: [],
    matchScore: 0,
    score: 0,
  };
}

function normalizeNominatimItem(
  item: NominatimItem,
): InternalResult | null {
  const lat = Number(item.lat);
  const lon = Number(item.lon);

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const displayName = stringValue(item.display_name);
  const name =
    stringValue(item.name) ||
    displayName.split(",")[0]?.trim() ||
    "Unknown place";

  const osmId =
    stringValue(item.osm_id) || `${lat.toFixed(6)},${lon.toFixed(6)}`;
  const osmType = normalizeOsmType(item.osm_type);

  return {
    id: `${osmType}:${osmId}`,
    name,
    display_name: nominatimDisplayName(item, name),
    lat: String(lat),
    lon: String(lon),
    category: stringValue(item.category) || "place",
    type: stringValue(item.type) || "place",
    bbox: parseNominatimBbox(item.boundingbox),
    source: "nominatim",
    aliases: collectAliases(item.namedetails, name),
    importance:
      typeof item.importance === "number" ? item.importance : undefined,
    matchScore: 0,
    score: 0,
  };
}

async function fetchPhotonOnce(
  query: string,
  bias?: Bias,
): Promise<InternalResult[]> {
  const params = new URLSearchParams({
    q: query,
    limit: "12",
    lang: "en",
  });

  if (bias) {
    params.set("lat", bias.lat.toFixed(6));
    params.set("lon", bias.lng.toFixed(6));
  }

  const data = (await fetchJson(
    `${PHOTON_SEARCH_ENDPOINT}?${params.toString()}`,
    "Photon",
  )) as PhotonResponse;

  const features = Array.isArray(data.features) ? data.features : [];

  return features.flatMap((feature) => {
    const result = normalizePhotonFeature(feature);
    return result ? [result] : [];
  });
}

async function fetchPhoton(
  query: string,
  bias?: Bias,
): Promise<InternalResult[]> {
  try {
    return await fetchPhotonOnce(query, bias);
  } catch (error) {
    if (!isRetryableError(error)) throw error;

    // Photon occasionally returns 503 when it is briefly overloaded. A single
    // short retry keeps type-ahead working without hammering the service.
    await sleep(350);
    return fetchPhotonOnce(query, bias);
  }
}

async function fetchNominatimSearch(
  query: string,
  bias?: Bias,
): Promise<InternalResult[]> {
  const params = new URLSearchParams({
    q: query,
    format: "jsonv2",
    addressdetails: "1",
    namedetails: "1",
    limit: "10",
    "accept-language": "en",
    dedupe: "1",
  });

  if (bias) {
    const delta = 0.6;
    params.set(
      "viewbox",
      `${(bias.lng - delta).toFixed(6)},${(bias.lat + delta).toFixed(6)},${(bias.lng + delta).toFixed(6)},${(bias.lat - delta).toFixed(6)}`,
    );
    params.set("bounded", "0");
  }

  if (process.env.GEOCODING_EMAIL) {
    params.set("email", process.env.GEOCODING_EMAIL);
  }

  const data = await scheduleNominatim(() =>
    fetchJson(
      `${NOMINATIM_SEARCH_ENDPOINT}?${params.toString()}`,
      "Nominatim",
    ),
  );

  const items = Array.isArray(data) ? (data as NominatimItem[]) : [];

  return items.flatMap((item) => {
    const result = normalizeNominatimItem(item);
    return result ? [result] : [];
  });
}

function hasCrediblePhotonResult(
  query: string,
  results: InternalResult[],
): boolean {
  return results.some((result) => {
    if (!isCrediblePoi(result)) return false;

    const category = `${result.category}/${result.type}`.toLowerCase();
    const matchScore = bestMatch(query, result).score;

    // Office towers often share a brand name ("Menara Maybank" vs
    // "Menara Merdeka Maybank"), so require a stronger Photon match before
    // trusting it. Small shops and amenities inside the building are also
    // poor substitutes for the building itself.
    let threshold = 60;

    if (
      category.includes("building/office") ||
      category.startsWith("office/")
    ) {
      threshold = 80;
    } else if (
      category.startsWith("amenity/") ||
      (category.startsWith("shop/") && !category.startsWith("shop/mall"))
    ) {
      threshold = 85;
    }

    return matchScore >= threshold;
  });
}

function rankResults(
  query: string,
  results: InternalResult[],
  bias?: Bias,
): GeocodeResult[] {
  const normalizedQuery = normalizeText(query);

  const scored = results.map((result) => {
    const match = bestMatch(query, result);
    const searchableText = normalizeText(result.display_name);

    let score = match.score;

    if (searchableText === normalizedQuery) {
      score = Math.max(score, 90);
    } else if (
      normalizedQuery &&
      searchableText.includes(normalizedQuery)
    ) {
      score += 12;
    }

    score += categoryBoost(result);
    score += categoryHintBoost(query, result);

    if (bias) score += proximityBoost(result, bias);
    if (result.importance !== undefined) {
      score += Math.min(6, result.importance * 8);
    }

    const distanceKm = bias
      ? haversineKm(
          bias.lat,
          bias.lng,
          Number(result.lat),
          Number(result.lon),
        )
      : undefined;

    return {
      ...result,
      matchScore: match.score,
      matched_alias: match.matchedAlias,
      score,
      distanceKm,
    };
  });

  const merged = new Map<string, InternalResult>();

  for (const result of scored) {
    const existing = merged.get(result.id);

    if (
      !existing ||
      result.score > existing.score ||
      (result.score === existing.score &&
        result.source === "nominatim")
    ) {
      merged.set(result.id, result);
    }
  }

  const genericQuery = isGenericCategoryQuery(query);

  const relevant = [...merged.values()].filter((result) => {
    const searchableText = normalizeText(result.display_name);
    const fullTextMatch =
      normalizedQuery.length > 0 && searchableText.includes(normalizedQuery);

    if (result.matchScore >= 50 || fullTextMatch) return true;

    return genericQuery && categoryBoost(result) > 0;
  });

  // When a strong match exists, drop weak lookalikes such as other
  // "Sunway ... Mall" branches or shops inside the same building.
  const topMatchScore = relevant.reduce(
    (highest, result) => Math.max(highest, result.matchScore),
    0,
  );
  const minimumMatchScore = genericQuery
    ? 0
    : Math.max(50, topMatchScore * 0.75);

  const byRelevance = relevant.filter((result) => {
    if (result.matchScore >= minimumMatchScore) return true;

    const searchableText = normalizeText(result.display_name);
    if (normalizedQuery && searchableText.includes(normalizedQuery)) {
      // For a strong primary hit, a shop or food court whose address merely
      // mentions the target is noise. Keep the address fallback for weaker
      // queries such as postcode or street searches.
      if (topMatchScore < 90) return true;

      return (
        !result.category.startsWith("shop") &&
        !result.category.startsWith("amenity")
      );
    }

    return genericQuery && categoryBoost(result) > 0;
  });

  // A mall query should not show the bus stops and car parks around it.
  // Keep low-value features only when the query itself is for one of them.
  const hasPrimaryResult = byRelevance.some(
    (result) => !isLowValueResult(result),
  );

  const filtered = hasPrimaryResult
    ? byRelevance.filter((result) => !isLowValueResult(result))
    : byRelevance;

  // If there is a nearby match, do not show a same-named branch hundreds of
  // kilometres away as an equally valid option.
  const distances = filtered
    .map((result) => result.distanceKm)
    .filter((distance): distance is number => typeof distance === "number");
  const nearestDistance =
    distances.length > 0 ? Math.min(...distances) : undefined;

  const distanceFiltered =
    bias && nearestDistance !== undefined && nearestDistance < 50
      ? filtered.filter(
          (result) =>
            result.distanceKm === undefined ||
            result.distanceKm <= Math.max(100, nearestDistance * 3),
        )
      : filtered;

  distanceFiltered.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.matchScore !== a.matchScore) {
      return b.matchScore - a.matchScore;
    }

    return (
      (a.distanceKm ?? Number.POSITIVE_INFINITY) -
      (b.distanceKm ?? Number.POSITIVE_INFINITY)
    );
  });

  const deduped: InternalResult[] = [];

  for (const result of distanceFiltered) {
    const duplicate = deduped.some(
      (existing) =>
        normalizeText(existing.name) === normalizeText(result.name) &&
        Math.abs(Number(existing.lat) - Number(result.lat)) < 0.001 &&
        Math.abs(Number(existing.lon) - Number(result.lon)) < 0.001,
    );

    if (!duplicate) deduped.push(result);
  }

  return deduped.slice(0, SEARCH_RESULT_LIMIT).map(toPublicResult);
}

function toPublicResult(result: InternalResult): GeocodeResult {
  return {
    id: result.id,
    name: result.name,
    display_name: result.display_name,
    lat: result.lat,
    lon: result.lon,
    category: result.category,
    type: result.type,
    bbox: result.bbox,
    matched_alias: result.matched_alias,
    source: result.source as GeocodeSource,
  };
}

async function searchPlaces(
  query: string,
  bias?: Bias,
): Promise<GeocodeResult[]> {
  const errors: string[] = [];
  let photonResults: InternalResult[] = [];

  try {
    photonResults = await fetchPhoton(query, bias);
  } catch (error) {
    errors.push(
      error instanceof Error ? error.message : "Photon request failed",
    );
    console.warn(
      "Photon search failed; falling back to Nominatim:",
      formatError(error),
    );
  }

  const nominatimResults: InternalResult[] = [];

  // Photon is excellent for type-ahead but misses some POIs and English
  // aliases. Nominatim is asked only when Photon has no strong, POI-like hit.
  if (!hasCrediblePhotonResult(query, photonResults)) {
    for (const fallbackQuery of buildFallbackQueries(query)) {
      try {
        const results = await fetchNominatimSearch(fallbackQuery, bias);
        nominatimResults.push(...results);

        if (hasStrongResult(query, results)) break;
      } catch (error) {
        errors.push(
          error instanceof Error
            ? error.message
            : "Nominatim request failed",
        );
        console.warn("Nominatim search failed:", formatError(error));
      }
    }
  }

  if (
    photonResults.length === 0 &&
    nominatimResults.length === 0 &&
    errors.length > 0
  ) {
    throw new Error(errors.join("; "));
  }

  return rankResults(
    query,
    [...photonResults, ...nominatimResults],
    bias,
  );
}

function reversePreferenceScore(result: InternalResult): number {
  const category = `${result.category}/${result.type}`.toLowerCase();

  if (category.includes("shop/mall")) return 100;
  if (category.startsWith("building/")) return 90;
  if (category.startsWith("tourism/")) return 80;
  if (category.startsWith("office/")) return 70;
  if (category.startsWith("amenity/")) return 30;
  if (category.startsWith("shop/")) return 20;

  return 10;
}

async function fetchPhotonReverse(
  lat: number,
  lng: number,
): Promise<ReverseGeocodeResult | null> {
  const params = new URLSearchParams({
    lat: lat.toFixed(6),
    lon: lng.toFixed(6),
    lang: "en",
    limit: "5",
  });

  const data = (await fetchJson(
    `${PHOTON_REVERSE_ENDPOINT}?${params.toString()}`,
    "Photon",
  )) as PhotonResponse;

  const features = Array.isArray(data.features) ? data.features : [];
  const results = features.flatMap((feature) => {
    const result = normalizePhotonFeature(feature);
    return result ? [result] : [];
  });

  // On a click inside a mall, Photon can return a shop in the lobby before
  // the mall itself. Prefer the enclosing building / landmark when present.
  results.sort(
    (a, b) => reversePreferenceScore(b) - reversePreferenceScore(a),
  );

  const result = results[0];
  if (!result) return null;

  return {
    display_name: result.display_name,
    name: result.name,
    lat: result.lat,
    lon: result.lon,
  };
}

async function fetchNominatimReverse(
  lat: number,
  lng: number,
): Promise<ReverseGeocodeResult | null> {
  const params = new URLSearchParams({
    lat: lat.toFixed(6),
    lon: lng.toFixed(6),
    format: "jsonv2",
    addressdetails: "1",
    namedetails: "1",
    zoom: "18",
    "accept-language": "en",
  });

  if (process.env.GEOCODING_EMAIL) {
    params.set("email", process.env.GEOCODING_EMAIL);
  }

  const data = await scheduleNominatim(() =>
    fetchJson(
      `${NOMINATIM_REVERSE_ENDPOINT}?${params.toString()}`,
      "Nominatim",
    ),
  );

  if (!isObject(data)) return null;

  const item = data as NominatimItem;
  const displayName = stringValue(item.display_name);

  if (!displayName) return null;

  // Zoom 18 can resolve a click inside a mall to a shop in the lobby
  // (e.g. "ASICS" or "KFC"). When Photon is unavailable, prefer the
  // surrounding retail area / quarter so the map does not label the whole
  // target as a single store.
  const category = stringValue(item.category).toLowerCase();
  const type = stringValue(item.type).toLowerCase();
  const isSmallShopOrAmenity =
    (category === "shop" || category === "amenity") &&
    !["mall", "department_store", "marketplace"].includes(type);

  if (isSmallShopOrAmenity && item.address) {
    const address = item.address;
    const areaLabel =
      address.retail ??
      address.quarter ??
      address.suburb ??
      address.city ??
      address.town ??
      address.village ??
      address.municipality;

    if (areaLabel) {
      const areaDisplay = uniqueParts([
        areaLabel,
        address.city,
        address.state,
        address.postcode,
        address.country,
      ]).join(", ");

      return {
        display_name: areaDisplay || displayName,
        name: areaLabel,
        lat: String(Number(item.lat) || lat),
        lon: String(Number(item.lon) || lng),
      };
    }
  }

  return {
    display_name: displayName,
    name:
      stringValue(item.name) ||
      displayName.split(",")[0]?.trim() ||
      undefined,
    lat: String(Number(item.lat) || lat),
    lon: String(Number(item.lon) || lng),
  };
}

async function reverseGeocode(
  lat: number,
  lng: number,
): Promise<ReverseGeocodeResult> {
  try {
    const photon = await fetchPhotonReverse(lat, lng);
    if (photon) return photon;
  } catch (error) {
    console.warn("Photon reverse geocode failed:", formatError(error));
  }

  try {
    const nominatim = await fetchNominatimReverse(lat, lng);
    if (nominatim) return nominatim;
  } catch (error) {
    console.warn("Nominatim reverse geocode failed:", formatError(error));
  }

  return {
    display_name: "Unknown area",
    name: "Unknown area",
    lat: String(lat),
    lon: String(lng),
  };
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const query = (searchParams.get("q") ?? "").trim().slice(0, 200);
  const latParam = searchParams.get("lat");
  const lngParam = searchParams.get("lng");

  try {
    if (query) {
      if (query.length < 2) return NextResponse.json([]);

      const bias = parseBias(latParam, lngParam);
      const cacheKey = `search:${normalizeText(query)}:${
        bias
          ? `${bias.lat.toFixed(2)},${bias.lng.toFixed(2)}`
          : "none"
      }`;

      const cached = readCache(searchCache, cacheKey);
      if (cached) {
        return NextResponse.json(cached, {
          headers: { "Cache-Control": "no-store" },
        });
      }

      const results = await searchPlaces(query, bias);
      writeCache(searchCache, cacheKey, results);

      return NextResponse.json(results, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    if (latParam && lngParam) {
      const lat = Number(latParam);
      const lng = Number(lngParam);

      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        Math.abs(lat) > 90 ||
        Math.abs(lng) > 180
      ) {
        return NextResponse.json(
          { error: "Invalid coordinates" },
          { status: 400 },
        );
      }

      const cacheKey = `reverse:${lat.toFixed(5)},${lng.toFixed(5)}`;
      const cached = readCache(reverseCache, cacheKey);

      if (cached) {
        return NextResponse.json(cached, {
          headers: { "Cache-Control": "no-store" },
        });
      }

      const result = await reverseGeocode(lat, lng);
      writeCache(reverseCache, cacheKey, result);

      return NextResponse.json(result, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    return NextResponse.json(
      { error: "Provide q or lat/lng parameters" },
      { status: 400 },
    );
  } catch (error) {
    console.error("Geocode API error:", error);
    return NextResponse.json(
      { error: "Failed to fetch location data" },
      { status: 502 },
    );
  }
}
