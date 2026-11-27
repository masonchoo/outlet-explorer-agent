import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

// MapLibre's web worker is loaded as a separate module. Next/Turbopack does
// not emit it automatically, so keep the public copy in sync with the package.
const source = resolve("node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs");
const target = resolve("public/maplibre/maplibre-gl-worker.mjs");

mkdirSync(dirname(target), { recursive: true });
copyFileSync(source, target);
console.log("Copied MapLibre worker to public/maplibre");
