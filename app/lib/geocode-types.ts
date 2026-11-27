export type GeocodeSource = "photon" | "nominatim";

export interface GeocodeResult {
  id: string;
  name: string;
  display_name: string;
  lat: string;
  lon: string;
  category: string;
  type: string;
  /** [south, west, north, east] */
  bbox?: [number, number, number, number];
  /** Present when the query matched an OSM alias instead of the primary name. */
  matched_alias?: string;
  source: GeocodeSource;
}

export interface ReverseGeocodeResult {
  display_name: string;
  name?: string;
  lat?: string;
  lon?: string;
}
