"use client";

import Map, {
  Marker,
  NavigationControl,
  Popup,
  type MapLayerMouseEvent,
  type MapRef,
} from "@vis.gl/react-maplibre";
import * as maplibregl from "maplibre-gl";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTheme } from "../components/ThemeProvider";
import PlaceSearch from "./PlaceSearch";
import ReportModal from "./ReportModal";
import { CloseIcon, CrosshairIcon } from "../components/icons";
import type { MapPoint } from "@/app/lib/map-types";
import type { CachedReport, GrowthArea } from "@/app/lib/analysis-types";

const RESOLVING_LOCATION = "Fetching location data...";
const DARK_MAP_STYLE =
  "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";
const LIGHT_MAP_STYLE =
  "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
const TERRAIN_TILES = [
  "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png",
];
const TERRAIN_ATTRIBUTION =
  'Terrain &copy; <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noreferrer">AWS Terrain Tiles</a>';
const TERRAIN_EXAGGERATION = 1.35;

// Next/Turbopack does not emit MapLibre's worker automatically in a
// production build. Serve the official worker bundle from /public instead.
maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
const DEFAULT_VIEW = {
  longitude: 101.6869,
  latitude: 3.139,
  zoom: 13,
  pitch: 52,
};

function growthTier(score: number): "high" | "medium" | "low" {
  if (score >= 80) return "high";
  if (score >= 65) return "medium";
  return "low";
}

async function getAreaName(lat: number, lng: number) {
  try {
    const params = new URLSearchParams({
      lat: lat.toFixed(6),
      lng: lng.toFixed(6),
    });
    const response = await fetch(`/api/geocode?${params.toString()}`);

    if (!response.ok) {
      throw new Error(`Geocoding request failed (${response.status})`);
    }

    const data: { display_name?: unknown } = await response.json();
    const displayName =
      typeof data.display_name === "string"
        ? data.display_name.trim()
        : "";

    return displayName || "Unknown area";
  } catch (error) {
    console.warn(
      "Geocoding error:",
      error instanceof Error ? error.message : error,
    );
    return "Unknown area (location service unavailable)";
  }
}

function applyTerrain(map: maplibregl.Map) {
  const isLight = document.documentElement.classList.contains("light");

  if (!map.getSource("terrain-dem")) {
    map.addSource("terrain-dem", {
      type: "raster-dem",
      tiles: TERRAIN_TILES,
      tileSize: 256,
      maxzoom: 15,
      encoding: "terrarium",
      attribution: TERRAIN_ATTRIBUTION,
    });
  }

  if (!map.getSource("terrain-color-dem")) {
    map.addSource("terrain-color-dem", {
      type: "raster-dem",
      tiles: TERRAIN_TILES,
      tileSize: 256,
      maxzoom: 15,
      encoding: "terrarium",
    });
  }

  const layers = map.getStyle().layers ?? [];
  const beforeWater =
    layers.find((layer) => layer.id === "water")?.id ??
    layers.find((layer) => layer.type === "symbol")?.id;

  if (!map.getLayer("terrain-color")) {
    map.addLayer(
      {
        id: "terrain-color",
        type: "color-relief",
        source: "terrain-color-dem",
        paint: {
          "color-relief-opacity": isLight ? 0.5 : 0.62,
          "color-relief-color": isLight
            ? [
                "interpolate",
                ["linear"],
                ["elevation"],
                0,
                "#eef7ee",
                60,
                "#dcebd7",
                180,
                "#c6dfbd",
                350,
                "#b9d4a6",
                600,
                "#d8d0a7",
                1000,
                "#e3d0b4",
                1500,
                "#d8c2b2",
                2200,
                "#f8fafc",
              ]
            : [
                "interpolate",
                ["linear"],
                ["elevation"],
                0,
                "#081c15",
                60,
                "#123f2a",
                180,
                "#2f5d2a",
                350,
                "#6b7f2a",
                600,
                "#a8842c",
                1000,
                "#9a5b2a",
                1500,
                "#6b3f2a",
                2200,
                "#e2e8f0",
              ],
        },
      } as unknown as Parameters<typeof map.addLayer>[0],
      beforeWater,
    );
  }

  if (!map.getLayer("terrain-hillshade")) {
    map.addLayer(
      {
        id: "terrain-hillshade",
        type: "hillshade",
        source: "terrain-dem",
        paint: {
          "hillshade-exaggeration": isLight ? 0.2 : 0.32,
          "hillshade-shadow-color": isLight ? "#94a3b8" : "#020617",
          "hillshade-highlight-color": isLight ? "#ffffff" : "#94a3b8",
          "hillshade-accent-color": isLight ? "#cbd5e1" : "#1e293b",
        },
      } as unknown as Parameters<typeof map.addLayer>[0],
      beforeWater,
    );
  }

  map.setTerrain({
    source: "terrain-dem",
    exaggeration: TERRAIN_EXAGGERATION,
  });
}

export default function MapComponent() {
  const mapRef = useRef<MapRef | null>(null);
  const reverseRequestId = useRef(0);
  const { theme } = useTheme();
  const mapStyle = theme === "light" ? LIGHT_MAP_STYLE : DARK_MAP_STYLE;

  const [newLocation, setNewLocation] = useState<MapPoint | null>(null);
  const [areaName, setAreaName] = useState("");
  const [isAreaLoading, setIsAreaLoading] = useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isPopupOpen, setIsPopupOpen] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const [isMapLoaded, setIsMapLoaded] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [growthAreas, setGrowthAreas] = useState<GrowthArea[]>([]);
  const [selectedGrowthArea, setSelectedGrowthArea] =
    useState<GrowthArea | null>(null);
  const [reportsByLocation, setReportsByLocation] = useState<
    Record<string, CachedReport>
  >(() => {
    if (typeof window === "undefined") return {};

    try {
      const raw = window.localStorage.getItem("jewel-report-cache-v1");
      if (!raw) return {};
      const parsed: unknown = JSON.parse(raw);

      if (
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed)
      ) {
        return parsed as Record<string, CachedReport>;
      }
    } catch {
      // Ignore corrupt or unavailable local storage.
    }

    return {};
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(
        "jewel-report-cache-v1",
        JSON.stringify(reportsByLocation),
      );
    } catch {
      // Reports remain available in memory if storage is full.
    }
  }, [reportsByLocation]);
  const [webglSupported] = useState(() => {
    if (typeof document === "undefined") return true;

    try {
      return Boolean(
        document.createElement("canvas").getContext("webgl2"),
      );
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!webglSupported || isMapLoaded || mapError) return;

    const timer = window.setTimeout(() => {
      setMapError(
        "The map is taking longer than expected to load. Check your network connection and reload the dashboard.",
      );
    }, 15_000);

    return () => window.clearTimeout(timer);
  }, [isMapLoaded, mapError, webglSupported]);

  const handleLocationSelect = useCallback(
    (position: MapPoint) => {
      const key = `${position.lat.toFixed(5)},${position.lng.toFixed(5)}`;
      const cached = reportsByLocation[key];

      setNewLocation(position);
      setIsPopupOpen(true);
      setIsReportModalOpen(false);
      setGrowthAreas(cached?.growthAreas ?? []);
      setSelectedGrowthArea(null);
    },
    [reportsByLocation],
  );

  const reportKey = newLocation
    ? `${newLocation.lat.toFixed(5)},${newLocation.lng.toFixed(5)}`
    : "";
  const cachedReport = reportKey
    ? reportsByLocation[reportKey] ?? null
    : null;

  const handleAreaFound = useCallback((name: string) => {
    setAreaName(name);
    setIsAreaLoading(name === RESOLVING_LOCATION);
  }, []);

  const resolveArea = useCallback(
    async (point: MapPoint) => {
      const requestId = ++reverseRequestId.current;
      handleAreaFound(RESOLVING_LOCATION);

      const name = await getAreaName(point.lat, point.lng);
      if (requestId === reverseRequestId.current) {
        handleAreaFound(name);
      }
    },
    [handleAreaFound],
  );

  const handleMapClick = useCallback(
    (event: MapLayerMouseEvent) => {
      const point = {
        lat: event.lngLat.lat,
        lng: event.lngLat.lng,
      };

      handleLocationSelect(point);
      void resolveArea(point);
    },
    [handleLocationSelect, resolveArea],
  );

  const handleLocate = useCallback(async () => {
    setLocationNotice(null);

    if (!navigator.geolocation) {
      setLocationNotice(
        "Location access is unavailable in this browser. Search for the place manually.",
      );
      return;
    }

    if ("permissions" in navigator) {
      try {
        const permission = await navigator.permissions.query({
          name: "geolocation",
        });

        if (permission.state === "denied") {
          setLocationNotice(
            "Location permission is blocked. Enable Location Services for this browser, or search for the place manually.",
          );
          return;
        }
      } catch {
        // Permissions API is not available; let the geolocation call decide.
      }
    }

    setIsLocating(true);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        };

        mapRef.current?.flyTo({
          center: [point.lng, point.lat],
          zoom: 16,
          duration: 900,
        });

        setLocationNotice(null);
        handleLocationSelect(point);
        void resolveArea(point);
        setIsLocating(false);
      },
      (error) => {
        setIsLocating(false);

        if (error.code === error.PERMISSION_DENIED) {
          setLocationNotice(
            "Location permission was denied. Enable Location Services for this browser, or search for the place manually.",
          );
          return;
        }

        if (error.code === error.POSITION_UNAVAILABLE) {
          setLocationNotice(
            "Location services could not determine your position (CoreLocation is unavailable). Search for the place manually.",
          );
          return;
        }

        setLocationNotice(
          "The location request timed out. Search for the place manually instead.",
        );
      },
      {
        enableHighAccuracy: false,
        timeout: 8_000,
        maximumAge: 60_000,
      },
    );
  }, [handleLocationSelect, resolveArea]);

  const closeModal = useCallback(() => {
    setIsReportModalOpen(false);
  }, []);

  const handleGrowthAreas = useCallback((areas: GrowthArea[]) => {
    setGrowthAreas(areas);
    setSelectedGrowthArea(null);
  }, []);

  const handleFocusGrowthArea = useCallback((area: GrowthArea) => {
    setIsReportModalOpen(false);
    setIsPopupOpen(false);
    setSelectedGrowthArea(area);
    mapRef.current?.flyTo({
      center: [area.lng, area.lat],
      zoom: 15,
      pitch: 50,
      duration: 900,
    });
  }, []);

  const handleShowGrowthAreas = useCallback(() => {
    setIsReportModalOpen(false);
    setIsPopupOpen(false);
    setSelectedGrowthArea(null);

    if (growthAreas.length === 0) return;

    const longitudes = growthAreas.map((area) => area.lng);
    const latitudes = growthAreas.map((area) => area.lat);
    const southWest: [number, number] = [
      Math.min(...longitudes),
      Math.min(...latitudes),
    ];
    const northEast: [number, number] = [
      Math.max(...longitudes),
      Math.max(...latitudes),
    ];

    mapRef.current?.fitBounds([southWest, northEast], {
      padding: 120,
      maxZoom: 15,
      duration: 900,
    });
  }, [growthAreas]);

  if (!webglSupported) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-slate-950/40 p-6 text-center">
        <p className="text-sm font-semibold text-slate-200">
          MapLibre needs WebGL2
        </p>
        <p className="max-w-sm text-xs leading-5 text-slate-500">
          This browser cannot render the vector map. Update your browser or
          enable hardware acceleration, then reload the dashboard.
        </p>
      </div>
    );
  }

  return (
    <div
      className={`relative h-full w-full ${
        theme === "light" ? "bg-[#eef3f8]" : "bg-[#030712]"
      }`}
    >
      <Map
        ref={mapRef}
        mapLib={maplibregl}
        initialViewState={DEFAULT_VIEW}
        mapStyle={mapStyle}
        style={{ width: "100%", height: "100%" }}
        attributionControl={false}
        maxPitch={60}
        maxZoom={20}
        reuseMaps={false}
        onLoad={(event) => {
          const map = event.target;
          setIsMapLoaded(true);
          setMapError(null);
          applyTerrain(map);

          // MapLibre removes custom sources/layers when the style changes.
          // Re-apply the terrain whenever the light/dark style reloads.
          map.on("style.load", () => applyTerrain(map));
        }}
        onClick={handleMapClick}
        onError={(event) => {
          const message =
            event.error?.message ?? "MapLibre failed to load";
          console.warn("MapLibre error:", message);

          if (/webgl2|webgl|worker failed|failed to initialize/i.test(message)) {
            setMapError(
              "The map renderer could not start. Check WebGL2 support and hardware acceleration.",
            );
          }
        }}
      >
        <NavigationControl
          position="top-left"
          showCompass
          visualizePitch
        />

        <PlaceSearch
          onLocationSelect={handleLocationSelect}
          onAreaFound={handleAreaFound}
        />

        <button
          type="button"
          onClick={handleLocate}
          disabled={isLocating}
          className="absolute right-4 top-24 z-[900] inline-flex items-center gap-2 rounded-xl border border-white/10 bg-slate-950/85 px-3.5 py-2.5 text-xs font-semibold text-slate-200 shadow-lg shadow-black/30 backdrop-blur-md transition hover:border-indigo-400/30 hover:bg-slate-900 disabled:cursor-wait disabled:opacity-70 lg:top-5"
        >
          {isLocating ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-300/25 border-t-indigo-300" />
          ) : (
            <CrosshairIcon className="h-4 w-4 text-indigo-300" />
          )}
          {isLocating ? "Locating..." : "Locate me"}
        </button>

        {locationNotice && (
          <div className="absolute right-4 top-36 z-[950] max-w-[290px] rounded-xl border border-amber-400/25 bg-slate-950/95 p-3 text-[11px] leading-4 text-amber-100 shadow-xl shadow-black/40 backdrop-blur-md lg:top-20">
            <div className="flex items-start gap-2">
              <p className="flex-1">{locationNotice}</p>
              <button
                type="button"
                onClick={() => setLocationNotice(null)}
                aria-label="Dismiss location message"
                className="rounded p-0.5 text-amber-200/60 transition-colors hover:text-amber-100"
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {newLocation && (
          <Marker
            longitude={newLocation.lng}
            latitude={newLocation.lat}
            anchor="bottom"
            onClick={(event) => {
              event.originalEvent?.stopPropagation();
              setIsPopupOpen(true);
              setSelectedGrowthArea(null);
            }}
          >
            <div className="jewel-marker" aria-hidden="true">
              <span className="jewel-marker__pulse" />
              <span className="jewel-marker__pin">
                <span className="jewel-marker__dot" />
              </span>
            </div>
          </Marker>
        )}


        {growthAreas.map((area) => (
          <Marker
            key={`growth-${area.id}`}
            longitude={area.lng}
            latitude={area.lat}
            anchor="center"
            onClick={(event) => {
              event.originalEvent?.stopPropagation();
              setIsPopupOpen(false);
              setSelectedGrowthArea(area);
            }}
          >
            <div
              className={`growth-marker growth-marker--${growthTier(area.score)}`}
            >
              <span className="growth-marker__score">{area.score}</span>
              <span className="growth-marker__name">{area.name}</span>
            </div>
          </Marker>
        ))}

        {newLocation && isPopupOpen && (
          <Popup
            longitude={newLocation.lng}
            latitude={newLocation.lat}
            anchor="bottom"
            offset={[0, -42]}
            closeButton
            closeOnClick={false}
            closeOnMove={false}
            maxWidth="260px"
            className="jewel-popup"
            onClose={() => setIsPopupOpen(false)}
          >
            <div className="w-52 p-0.5 text-center">
              <p className="text-[9px] font-semibold uppercase tracking-[0.18em] text-indigo-300">
                Target location
              </p>
              <h3 className="mt-1 line-clamp-2 text-sm font-semibold leading-5 text-white">
                {isAreaLoading
                  ? "Resolving address..."
                  : areaName || "Selected point"}
              </h3>
              <p className="mt-1 font-mono text-[10px] text-slate-500">
                {newLocation.lat.toFixed(5)}, {newLocation.lng.toFixed(5)}
              </p>
              <button
                type="button"
                onClick={() => setIsReportModalOpen(true)}
                disabled={!areaName || isAreaLoading}
                className="mt-3 w-full rounded-lg bg-indigo-500 px-3 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-950/40 transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {cachedReport ? "View report" : "Configure report"}
              </button>
            </div>
          </Popup>
        )}

        {selectedGrowthArea && (
          <Popup
            longitude={selectedGrowthArea.lng}
            latitude={selectedGrowthArea.lat}
            anchor="bottom"
            offset={[0, -18]}
            closeButton
            closeOnClick={false}
            closeOnMove={false}
            maxWidth="300px"
            className="jewel-popup"
            onClose={() => setSelectedGrowthArea(null)}
          >
            <div className="w-64 p-0.5">
              <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-emerald-300">
                AI growth area · {selectedGrowthArea.score}/100 ·{" "}
                {selectedGrowthArea.band}
              </p>
              <h3 className="mt-1 text-sm font-semibold leading-5 text-white">
                {selectedGrowthArea.name}
              </h3>
              <p className="mt-1 text-[11px] leading-5 text-slate-400">
                {selectedGrowthArea.rationale}
              </p>
              {selectedGrowthArea.growth_driver && (
                <p className="mt-2 inline-flex rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-medium uppercase tracking-[0.08em] text-emerald-300">
                  {selectedGrowthArea.growth_driver}
                </p>
              )}
              {typeof selectedGrowthArea.distance_km === "number" && (
                <p className="mt-2 text-[10px] text-slate-600">
                  {selectedGrowthArea.distance_km.toFixed(1)} km from target
                </p>
              )}
            </div>
          </Popup>
        )}

      </Map>

      {!isMapLoaded && !mapError && (
        <div className="pointer-events-none absolute inset-0 z-[1300] flex flex-col items-center justify-center gap-3 bg-slate-950/45">
          <span className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-400/25 border-t-indigo-400" />
          <div className="text-center">
            <p className="text-sm font-medium text-slate-300">
              Loading map
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Fetching vector tiles...
            </p>
          </div>
        </div>
      )}

      {mapError && !isMapLoaded && (
        <div className="absolute inset-0 z-[1300] flex flex-col items-center justify-center gap-3 bg-slate-950/80 p-6 text-center backdrop-blur-sm">
          <p className="text-sm font-semibold text-slate-200">
            Map unavailable
          </p>
          <p className="max-w-sm text-xs leading-5 text-slate-500">
            {mapError}
          </p>
        </div>
      )}


      {growthAreas.length > 0 && (
        <div className="absolute bottom-4 left-4 z-[900] flex items-center gap-3 rounded-xl border border-emerald-400/15 bg-slate-950/85 px-3 py-2 shadow-lg shadow-black/40 backdrop-blur-md">
          <div>
            <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-emerald-300/80">
              AI growth areas
            </p>
            <p className="mt-0.5 text-[10px] text-slate-500">
              {growthAreas.length} nearby highlight
              {growthAreas.length === 1 ? "" : "s"}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setGrowthAreas([]);
              setSelectedGrowthArea(null);
            }}
            className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[10px] font-medium text-slate-300 transition hover:border-rose-400/20 hover:bg-rose-500/10 hover:text-rose-200"
          >
            Clear
          </button>
        </div>
      )}

      {isReportModalOpen && newLocation && (
        <ReportModal
          areaName={areaName}
          lat={newLocation.lat}
          lng={newLocation.lng}
          onClose={closeModal}
          onGrowthAreas={handleGrowthAreas}
          onFocusArea={handleFocusGrowthArea}
          onShowOnMap={handleShowGrowthAreas}
          cachedReport={cachedReport}
          onReportGenerated={(report) => {
            if (!reportKey) return;
            setReportsByLocation((current) => ({
              ...current,
              [reportKey]: report,
            }));
          }}
        />
      )}
    </div>
  );
}
