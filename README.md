# Jewel Cafe OS

Outlet location intelligence dashboard for Jewel Cafe. It combines a MapLibre
3D map, OpenStreetMap geocoding, and an OMLX-backed AI analyst.

## Run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Dev server

`npm run dev` starts Next.js through a small supervisor. The local Hermes
assistant health-checks `/health` and sends SIGTERM to the Next.js listener
every few minutes; the dev supervisor ignores that external SIGTERM so the
server keeps running. It still restarts automatically if the process is
SIGKILLed.

```bash
npm run dev:stop   # stop the launcher and the Next.js listener
npm run dev:raw    # plain `next dev` without the SIGTERM guard
```

## Build

```bash
npm run build
npm run start
```

## Stack

- Next.js 16 + React 19
- MapLibre GL JS + CARTO Dark Matter vector style
- AWS Terrain Tiles (Terrarium DEM) with color relief and hillshade
- Photon + Nominatim geocoding proxy
- OMLX (Qwen) structured AI reports
- Prisma + MariaDB authentication
