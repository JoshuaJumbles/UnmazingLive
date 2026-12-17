# Unmazing Live

A perpetually-running display of labyrinthine paths being walked, one maze at
a time — live, the same for every viewer at once. [unmazing.live](https://unmazing.live)

The mazes are exported as SVG from TubeTiles. Each is a single path with
nothing to solve, or a set of separate loops; it is simply walked, then the
channel moves on to the next maze in a shuffled playlist, forever.

## Workspaces

- `shared/` — TypeScript types shared by worker and web (snapshot, phases)
- `worker/` — Cloudflare Worker + Durable Object, the authoritative live channel
- `web/` — Vite + React frontend that renders the walk
- `mazes/` — the first mazes: source SVGs and the records that seed a database
- `ios/` — the Unmazing iOS app (iPhone and iPad), see `ios/README.md`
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

## Mazes

The running service keeps its mazes in a database (Cloudflare D1, bound to
the worker as `DB`), not in this repo. The channel schedules from the
published ones, and clients fetch a maze when it is about to be shown:

```
GET /mazes              the published mazes (summaries)
GET /mazes/:id.json     one full record
```

New mazes arrive through the admin API as TubeTiles SVG exports. An upload is ingested on the server (`shared/src/ingest.ts`)
and stored as a draft; publishing puts it in the live playlist within
about fifteen seconds.

A maze with several loops is walked one loop after another, smallest first;
loops of the same size go in a clockwise sweep from the top of the maze
(`shared/src/loopOrder.ts`). Each dot moves straight on to the next loop, so
to the channel it is still one walk with one length. The order is settled
when the maze is ingested: the record stores the loops end to end.

```
GET    /admin/mazes                 every maze, drafts included
POST   /admin/mazes?name=Maze 73    upload an SVG (the body) as a draft; &replace=1 to overwrite
PUT    /admin/mazes/:id/title       rename it (the body is the new title; the id stays)
GET    /admin/mazes/:id.json        its record, whatever its status
GET    /admin/mazes/:id/source      the SVG it was made from
POST   /admin/mazes/:id/publish     into the live playlist
POST   /admin/mazes/:id/unpublish   back to a draft
DELETE /admin/mazes/:id             gone for good
```

An upload is named after its file. When that says nothing ("Image",
"TubeTiles maze"), it takes the name TubeTiles wrote inside the file, which
a maze saved there has; failing that it becomes "Untitled 1" and so on.

Each crossing is stored as the stretch of the walk on top and the stretch
beneath it (`crossings` and `unders` in `shared/src/maze.ts`), in the order
they are drawn: renderers redraw the strand on top, cut to the one beneath.
TubeTiles exports from before 14 December 2026 have no `unders`, and their
strands are drawn whole. An export whose crossings cannot be read is refused.

Colour schemes are stored the same way (`GET /schemes` lists the published
ones, colours and all). Channels rotate through whatever is published, and
clients fetch the list, falling back to the schemes built into
`shared/src/scheme.ts`. A scheme must keep the brightness rule (each trail
stage brighter than the last, the finished trail clearly brighter than the
unwalked path) before it can be published. It can also carry its own colours for
the gradient animation; without them the gradient runs through the trail's.

```
GET    /admin/schemes               every scheme, drafts included
PUT    /admin/schemes/:id           create or change one (JSON body)
POST   /admin/schemes/:id/publish   into the rotation
POST   /admin/schemes/:id/unpublish out of it
DELETE /admin/schemes/:id           gone for good
```

The admin tool at `admin.unmazing.live` (locally `http://localhost:5183/?admin`)
does all of this from a phone: add mazes from the file picker, preview a
draft in any style and scheme, publish, make and edit colour schemes with
a live preview, and watch or skip the channels. It
is part of the web build (`web/src/admin`), loaded only on that hostname,
and asks once per device for the admin token.

On iOS a shortcut sends a maze straight from the TubeTiles share sheet.
Build it on a Mac, then AirDrop the file to the phone:

```bash
npm run shortcut
```

That writes a signed `shortcut/Send to Unmazing.shortcut` (not committed:
a signed shortcut carries its signer's identity). Adding it asks for the
admin token, which stays in the shortcut on that device. Sharing an SVG to
it uploads the file as a draft named after the file and offers to open the
admin tool; a refusal shows the service's reason.

Every admin route needs `Authorization: Bearer <ADMIN_TOKEN>`. Locally the
token comes from `worker/.dev.vars` (see `.dev.vars.example`).

```bash
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" --data-binary @"Maze 73.svg" "http://localhost:8789/admin/mazes?name=Maze%2073"
```

A fresh checkout has an empty local database. Create and fill it once:

```bash
npm run db:setup
```

`mazes/source/` holds the TubeTiles SVG exports the first mazes came from,
and `mazes/records/` the records made from them by `npm run ingest`.
`npm run seed` loads those records into an empty database (`-- --remote`
for the deployed one). Schema changes go in `worker/migrations/` and are
applied by `npm run deploy`.

## Watching

Run both dev servers, then open `http://localhost:5183/`. The page shows
whatever the channel is showing, in step with every other viewer.

- `?channel=debug` — a different channel (default `main`); see Channels below
- `?debug` — a readout of the channel's state, pickers for the path style,
  animation style and colour scheme, plus Skip/Stop on test channels
- `?style=neon` — this viewer's own path style (`tube`, `neon`), which is
  what the line looks like; drawn from `web/src/render/styles.ts`
- `?animation=gradient` — this viewer's own animation style, which is how
  many dots walk and how colour follows them: `layered` (three dots, each
  laying its colour over the last) or `gradient` (one dot, trailing a
  gradient that stretches as it goes). Listed in `shared/src/animation.ts`.
  `main` plays only `layered` until the iOS app can draw `gradient`
- `?scheme=sunrise` — this viewer's own colour scheme (`classic`, `sunrise`,
  `tide`); schemes live in `shared/src/scheme.ts`
- `?local` — no server: plays a shuffled playlist from this tab's own clock.
  With `?debug` it gets a transport bar (pick a maze, play/pause, speed,
  scrub); `?maze=maze-73` pins one maze; `?t=90` starts paused at 90 seconds

## Channels

Each channel is one Durable Object: the authoritative clock for a sequence
of mazes. It publishes a snapshot — which maze, which phase
(`intro → walking → linger → outro`), and the phase's absolute start/end
times — and clients render everything from that plus their own clock.

| Channel | Plays | Starts |
| --- | --- | --- |
| `main` | every maze, reshuffled each pass, forever | itself |
| `debug` | every maze in order, about 12× faster, one pass | on request |
| `solo-<mazeId>` | one maze at the live pace, once | on request |

Beside its mazes a channel keeps two more playlists and takes the next of
each for every walk: one of colour schemes, and one of path and animation
styles in pairs, so every pairing comes up equally often. `main` shuffles
them; `debug` goes round in order; solo channels use the default look. The
snapshot names the walk's `styleId`, `animationId` and `schemeId`, and a
viewer's own `?style=`/`?animation=`/`?scheme=` wins over them. The channel
sets the pace; the animation style sets how many dots there are.

Channels that don't start themselves wait in `standby` (no alarm, no cost)
and return to it after their pass. Presets live in `worker/src/presets.ts`;
the rules for moving between phases are pure functions in
`worker/src/channel.ts`.

```
GET  /channels                  what channels exist
GET  /channels/:id/snapshot     current state
GET  /channels/:id/ws           WebSocket: a snapshot on connect and on every change
POST /channels/:id/start        leave standby
POST /channels/:id/stop         return to standby   (main: admin only)
POST /channels/:id/skip         end the current phase now   (main: admin only)
POST /channels/:id/reset        wipe and re-bootstrap   (admin only)
```

```bash
curl -X POST http://localhost:8789/channels/debug/start
```

## Deploying

Two Cloudflare Workers on the `unmazing.live` zone: the channel worker at
`api.unmazing.live` and the static site at `unmazing.live`.

```bash
npx wrangler login        # once per machine; works from any folder
npm run deploy            # worker first, then web
```

`npm run deploy:worker` and `npm run deploy:web` deploy one at a time. Stop,
skip and reset on the `main` channel need an admin token, set once with
`npx wrangler secret put ADMIN_TOKEN` from `worker/`.
