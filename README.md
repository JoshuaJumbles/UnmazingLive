# Unmazing Live

A perpetually-running display of labyrinthine paths being walked, one maze at
a time — live, the same for every viewer at once. [unmazing.live](https://unmazing.live)

The mazes are single-path (unicursal) pieces exported as SVG from TubeTiles.
There is nothing to solve; each one is simply walked, then the channel moves
on to the next maze in a shuffled playlist, forever.

## Workspaces

- `shared/` — TypeScript types shared by worker and web (snapshot, phases)
- `worker/` — Cloudflare Worker + Durable Object, the authoritative live channel
- `web/` — Vite + React frontend that renders the walk
- `mazes/` — source maze SVGs
- `ios/` — iOS app (later)
- `pr-media/` — screenshots referenced from pull requests

## Workflow

Trunk-based: `main` stays deployable. Feature work happens on branches named
`type/kebab-title` (e.g. `feat/add-maze-playlist`) and merges back via PR.
PR descriptions are short summaries; visual changes include screenshots
committed under `pr-media/`.

## Getting started

```bash
npm install
npm run dev:worker   # Cloudflare Worker (wrangler dev) — http://localhost:8789
npm run dev:web      # Vite dev server — http://localhost:5183
```

Ports sit one above TotalTossupLive's so both projects can run side by side.

## Adding mazes

Drop a single-tube TubeTiles SVG export into `mazes/source/` (named
`maze-<n>.svg`) and run `npm run ingest`. That regenerates the per-maze
records in `web/public/mazes/` and the manifest in
`shared/src/mazes.generated.ts`; commit all three.

## Local playback

Until the live channel exists, the web app plays the shuffled playlist from
a local clock. Query params for development:

- `?debug` — transport bar: pick a maze, play/pause, speed, scrub
- `?maze=maze-73` — pin one maze and loop it
- `?t=90` — start paused 90 seconds into the sequence
