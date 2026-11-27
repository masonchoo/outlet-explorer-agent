"use client";

import { useMap } from "@vis.gl/react-maplibre";
import { useEffect, useRef, useState } from "react";
import type { GeocodeResult } from "@/app/lib/geocode-types";
import type { MapPoint } from "@/app/lib/map-types";
import {
  AlertIcon,
  BuildingIcon,
  CloseIcon,
  LandmarkIcon,
  MapPinIcon,
  SearchIcon,
  ShoppingBagIcon,
  TrainIcon,
} from "../components/icons";

type PlaceSearchProps = {
  onLocationSelect: (position: MapPoint) => void;
  onAreaFound: (name: string) => void;
};

function categoryLabel(result: GeocodeResult): string {
  const key = `${result.category}/${result.type}`.toLowerCase();

  if (key.includes("mall") || key.includes("department_store")) {
    return "Shopping mall";
  }
  if (key.includes("retail")) return "Retail";
  if (key.includes("office") || key.includes("tower")) {
    return "Office building";
  }
  if (key.includes("hotel")) return "Hotel";
  if (
    key.includes("attraction") ||
    key.includes("museum") ||
    key.includes("viewpoint") ||
    key.includes("tourism")
  ) {
    return "Landmark";
  }
  if (
    key.includes("station") ||
    key.includes("stop") ||
    key.includes("transit") ||
    key.includes("railway")
  ) {
    return "Transit";
  }
  if (key.includes("park")) return "Park";
  if (key.includes("restaurant") || key.includes("cafe")) {
    return "Dining";
  }
  if (key.startsWith("shop/")) return "Shop";
  if (key.startsWith("building/")) return "Building";
  if (key.startsWith("place/")) return "Area";

  return "Place";
}

function PlaceTypeIcon({ result }: { result: GeocodeResult }) {
  const key = `${result.category}/${result.type}`.toLowerCase();
  const className = "h-4 w-4";

  if (key.includes("mall") || key.includes("retail") || key.includes("shop/")) {
    return <ShoppingBagIcon className={className} />;
  }
  if (
    key.includes("office") ||
    key.includes("tower") ||
    key.includes("building")
  ) {
    return <BuildingIcon className={className} />;
  }
  if (
    key.includes("station") ||
    key.includes("stop") ||
    key.includes("transit") ||
    key.includes("railway")
  ) {
    return <TrainIcon className={className} />;
  }
  if (
    key.includes("tourism") ||
    key.includes("attraction") ||
    key.includes("museum") ||
    key.includes("viewpoint")
  ) {
    return <LandmarkIcon className={className} />;
  }

  return <MapPinIcon className={className} />;
}

function secondaryAddress(result: GeocodeResult): string {
  const parts = result.display_name
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length <= 1) return "OpenStreetMap place";

  const normalizedName = result.name.toLowerCase();
  const withoutName =
    parts[0]?.toLowerCase() === normalizedName ? parts.slice(1) : parts;

  return withoutName.join(", ") || "OpenStreetMap place";
}

export default function PlaceSearch({
  onLocationSelect,
  onAreaFound,
}: PlaceSearchProps) {
  const { current: map } = useMap();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedQueryRef = useRef<string | null>(null);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  useEffect(() => {
    // Selecting a result writes its name into the input. Skip the search that
    // this programmatic change would otherwise schedule.
    if (selectedQueryRef.current === query) {
      selectedQueryRef.current = null;
      return;
    }

    const trimmedQuery = query.trim();

    if (trimmedQuery.length < 2) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsLoading(true);
      setError(null);

      try {
        const center = map?.getCenter();
        const params = new URLSearchParams({ q: trimmedQuery });

        if (center) {
          params.set("lat", center.lat.toFixed(6));
          params.set("lng", center.lng.toFixed(6));
        }

        const response = await fetch(`/api/geocode?${params.toString()}`, {
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error("Search is temporarily unavailable.");
        }

        const data: unknown = await response.json();

        if (controller.signal.aborted) return;

        if (Array.isArray(data)) {
          setResults(data as GeocodeResult[]);
          setIsOpen(true);
        } else {
          setResults([]);
          setError("Search returned an unexpected response.");
        }
      } catch (requestError) {
        if (controller.signal.aborted) return;

        console.warn(
          "Place search failed:",
          requestError instanceof Error
            ? requestError.message
            : requestError,
        );
        setResults([]);
        setError("Search is temporarily unavailable. Please try again.");
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [map, query]);

  function handleQueryChange(value: string) {
    selectedQueryRef.current = null;
    setQuery(value);
    setActiveIndex(-1);

    if (value.trim().length < 2) {
      setResults([]);
      setError(null);
      setIsLoading(false);
      setIsOpen(false);
    } else {
      setResults([]);
      setError(null);
      setIsLoading(true);
      setIsOpen(true);
    }
  }

  function clearSearch() {
    selectedQueryRef.current = null;
    setQuery("");
    setResults([]);
    setError(null);
    setIsLoading(false);
    setIsOpen(false);
    setActiveIndex(-1);
    inputRef.current?.focus();
  }

  function handleSelect(result: GeocodeResult) {
    const lat = Number(result.lat);
    const lon = Number(result.lon);

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

    const position: MapPoint = { lat, lng: lon };
    const bbox = result.bbox;

    if (
      bbox &&
      bbox.length === 4 &&
      bbox.every((value) => Number.isFinite(value))
    ) {
      map?.fitBounds(
        [
          [bbox[1], bbox[0]],
          [bbox[3], bbox[2]],
        ],
        {
          padding: 56,
          maxZoom: 17,
          duration: 850,
        },
      );
    } else {
      map?.flyTo({
        center: [lon, lat],
        zoom: 16,
        duration: 850,
      });
    }

    onLocationSelect(position);
    onAreaFound(result.display_name);

    selectedQueryRef.current = result.name;
    setQuery(result.name);
    setResults([]);
    setError(null);
    setIsLoading(false);
    setIsOpen(false);
    setActiveIndex(-1);
    inputRef.current?.blur();
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      if (results.length === 0) return;

      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((current) =>
        Math.min(current + 1, results.length - 1),
      );
      return;
    }

    if (event.key === "ArrowUp") {
      if (results.length === 0) return;

      event.preventDefault();
      setActiveIndex((current) => Math.max(current - 1, 0));
      return;
    }

    if (event.key === "Enter") {
      if (!isOpen || results.length === 0) return;

      event.preventDefault();
      handleSelect(results[activeIndex] ?? results[0]);
      return;
    }

    if (event.key === "Escape") {
      setIsOpen(false);
      setActiveIndex(-1);
      inputRef.current?.blur();
      return;
    }

    if (event.key === "Tab") {
      setIsOpen(false);
    }
  }

  const showDropdown = isOpen && query.trim().length >= 2;
  const showEmptyState =
    showDropdown && !isLoading && !error && results.length === 0;

  return (
    <div
      ref={containerRef}
      className="absolute left-1/2 top-4 z-[1200] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 md:top-6"
    >
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />

        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(event) => handleQueryChange(event.target.value)}
          onFocus={() => {
            if (results.length > 0 && query.trim().length >= 2) {
              setIsOpen(true);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search malls, offices, landmarks..."
          role="combobox"
          aria-label="Search for a place"
          aria-autocomplete="list"
          aria-expanded={showDropdown}
          aria-controls="place-search-results"
          aria-activedescendant={
            activeIndex >= 0 ? `place-search-result-${activeIndex}` : undefined
          }
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          className={`h-12 w-full rounded-2xl border border-white/10 bg-slate-950/85 pl-11 text-[13px] text-slate-100 shadow-2xl shadow-black/50 outline-none backdrop-blur-xl transition placeholder:text-slate-500 hover:border-white/20 focus:border-indigo-400/50 focus:ring-2 focus:ring-indigo-500/20 sm:pr-24 sm:text-sm ${
            query || isLoading ? "pr-20" : "pr-12"
          }`}
        />

        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
          {isLoading && (
            <span
              className="mr-1 h-4 w-4 animate-spin rounded-full border-2 border-indigo-400/25 border-t-indigo-400"
              aria-label="Searching"
            />
          )}

          {query.length > 0 && (
            <button
              type="button"
              onClick={clearSearch}
              aria-label="Clear search"
              className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-white/[0.07] hover:text-slate-200"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {showDropdown && (
        <div
          id="place-search-results"
          role="listbox"
          aria-label="Place search results"
          className="animate-menu-in absolute left-0 right-0 top-[calc(100%+0.5rem)] overflow-hidden rounded-2xl border border-white/10 bg-[#050a17]/95 shadow-2xl shadow-black/60 backdrop-blur-xl"
        >
          {error && (
            <div className="flex items-start gap-3 px-4 py-4">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-400/20 bg-rose-400/10 text-rose-300">
                <AlertIcon className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-medium text-rose-200">
                  Search unavailable
                </p>
                <p className="mt-0.5 text-xs leading-5 text-slate-400">
                  {error}
                </p>
              </div>
            </div>
          )}

          {showEmptyState && (
            <div className="px-4 py-6 text-center">
              <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-400">
                <MapPinIcon className="h-5 w-5" />
              </span>
              <p className="mt-3 text-sm font-medium text-slate-200">
                No places found
              </p>
              <p className="mx-auto mt-1 max-w-xs text-xs leading-5 text-slate-500">
                Try the full name, a nearby landmark, or the street address.
                Example: “Suria KLCC” or “Menara Maybank”.
              </p>
            </div>
          )}

          {isLoading && results.length === 0 && !error && (
            <div className="flex items-center gap-3 px-4 py-5">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-400/25 border-t-indigo-400" />
              <p className="text-sm text-slate-400">
                Searching places...
              </p>
            </div>
          )}

          {results.length > 0 && (
            <ul className="custom-scrollbar max-h-80 overflow-y-auto">
              {results.map((result, index) => (
                <li
                  key={result.id}
                  id={`place-search-result-${index}`}
                  role="option"
                  aria-selected={activeIndex === index}
                  onMouseEnter={() => setActiveIndex(index)}
                >
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => handleSelect(result)}
                    className={`flex w-full items-start gap-3 border-b border-white/[0.06] px-4 py-3 text-left transition-colors last:border-b-0 ${
                      activeIndex === index
                        ? "bg-indigo-500/15"
                        : "hover:bg-white/[0.05]"
                    }`}
                  >
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-300">
                      <PlaceTypeIcon result={result} />
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-2">
                        <span className="truncate text-sm font-medium text-slate-100">
                          {result.name}
                        </span>
                        <span className="mt-0.5 shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-slate-400">
                          {categoryLabel(result)}
                        </span>
                      </span>

                      <span className="mt-0.5 line-clamp-2 block text-xs leading-5 text-slate-500">
                        {secondaryAddress(result)}
                      </span>

                      {result.matched_alias && (
                        <span className="mt-1 block text-[11px] font-medium text-indigo-300/80">
                          Also known as “{result.matched_alias}”
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {results.length > 0 && (
            <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] px-4 py-2.5">
              <p className="text-[10px] uppercase tracking-[0.14em] text-slate-600">
                OpenStreetMap results
              </p>
              <p className="text-[10px] text-slate-600">
                ↑ ↓ to navigate · ↵ to select
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
