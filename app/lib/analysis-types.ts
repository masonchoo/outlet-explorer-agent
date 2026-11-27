export interface GrowthArea {
  id: string;
  name: string;
  lat: number;
  lng: number;
  category: string;
  score: number;
  rationale: string;
  growth_driver?: string;
  distance_km?: number;
  source?: "ai" | "osm";
}

export interface AnalyzeResponse {
  analysis: string;
  growth_areas: GrowthArea[];
}
