#!/usr/bin/env node
// Turns TubeTiles SVG exports (mazes/source/*.svg) into the normalised maze
// records the renderers consume (web/public/mazes/<id>.json) plus the
// manifest the channel worker schedules from (shared/src/mazes.generated.ts).
//
// A record is deliberately renderer-agnostic: the walk is one flattened
// polyline, and everything positioned along it (crossings, rooms) is given
// as an arc-length distance `s` from the start of that polyline. Web canvas
// and (later) Swift both draw from the same numbers.
//
// Usage: node tools/ingest-mazes.mjs

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_DIR = join(ROOT, 'mazes/source');
const OUT_DIR = join(ROOT, 'web/public/mazes');
const MANIFEST_PATH = join(ROOT, 'shared/src/mazes.generated.ts');

/** Max distance (maze units) a flattened curve may stray from the true bezier. */
const FLATNESS = 0.05;
/** How close a crossing's endpoint must sit to the path to count as on it. */
const ON_PATH = 1.0;

const round2 = (n) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------- parsing

function group(svg, id) {
  const m = svg.match(new RegExp(`<g id="${id}"([^>]*)>([\\s\\S]*?)\\n  </g>`));
  return m ? { attrs: m[1], body: m[2] } : null;
}

function attr(text, name) {
  const m = text.match(new RegExp(`${name}="([^"]*)"`));
  return m ? m[1] : null;
}

/** Path data → flattened [[x, y], ...]. The exports only use M, L, C, Z. */
function flatten(d) {
  const tokens = d.match(/[MLCZ]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  const pts = [];
  let closed = false;
  let i = 0;
  let cmd = null;
  const num = () => Number(tokens[i++]);
  const push = (x, y) => {
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(last[0] - x, last[1] - y) > 1e-6) pts.push([x, y]);
  };
  while (i < tokens.length) {
    if (/[MLCZ]/.test(tokens[i])) cmd = tokens[i++];
    if (cmd === 'M') {
      if (pts.length) throw new Error('multiple subpaths are not supported');
      push(num(), num());
      cmd = 'L';
    } else if (cmd === 'L') {
      push(num(), num());
    } else if (cmd === 'C') {
      const p0 = pts[pts.length - 1];
      const p1 = [num(), num()];
      const p2 = [num(), num()];
      const p3 = [num(), num()];
      cubic(p0, p1, p2, p3, push, 0);
    } else if (cmd === 'Z') {
      closed = true;
      cmd = null;
    } else {
      throw new Error(`unsupported path command near token ${i}: ${tokens[i]}`);
    }
  }
  if (closed) {
    const [fx, fy] = pts[0];
    const [lx, ly] = pts[pts.length - 1];
    // A closed walk ends where it began; make that explicit in the polyline.
    if (Math.hypot(fx - lx, fy - ly) > 1e-6) pts.push([fx, fy]);
    else pts[pts.length - 1] = [fx, fy];
  }
  return { pts, closed };
}

function cubic(p0, p1, p2, p3, push, depth) {
  // Flat enough when both control points sit within FLATNESS of the chord.
  const dx = p3[0] - p0[0];
  const dy = p3[1] - p0[1];
  const len = Math.hypot(dx, dy) || 1;
  const d1 = Math.abs((p1[0] - p0[0]) * dy - (p1[1] - p0[1]) * dx) / len;
  const d2 = Math.abs((p2[0] - p0[0]) * dy - (p2[1] - p0[1]) * dx) / len;
  if (depth >= 12 || (d1 <= FLATNESS && d2 <= FLATNESS && depth > 0)) {
    push(p3[0], p3[1]);
    return;
  }
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const a = mid(p0, p1);
  const b = mid(p1, p2);
  const c = mid(p2, p3);
  const ab = mid(a, b);
  const bc = mid(b, c);
  const m = mid(ab, bc);
  cubic(p0, a, ab, m, push, depth + 1);
  cubic(m, bc, c, p3, push, depth + 1);
}

// --------------------------------------------------------------- geometry

function cumulative(pts) {
  const cum = new Float64Array(pts.length);
  for (let i = 1; i < pts.length; i++) {
    cum[i] = cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  return cum;
}

/**
 * Every place the path passes within `maxDist` of (x, y), as arc-length
 * distances — one per pass, so a point sitting on a self-crossing reports
 * both strands.
 */
function passesNear(pts, cum, x, y, maxDist) {
  const hits = [];
  let run = null; // best hit within the current contiguous run of near segments
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const vx = bx - ax;
    const vy = by - ay;
    const l2 = vx * vx + vy * vy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / l2)) : 0;
    const dist = Math.hypot(ax + vx * t - x, ay + vy * t - y);
    if (dist <= maxDist) {
      const hit = { s: cum[i] + Math.sqrt(l2) * t, dist };
      if (!run || hit.dist < run.dist) run = hit;
    } else if (run) {
      hits.push(run);
      run = null;
    }
  }
  if (run) hits.push(run);
  return hits;
}

/**
 * Where on the walk a crossing's "over" strand lies. The export redraws the
 * over strand as a short polyline; both of its ends are on the path, and the
 * right pair of passes is the one whose separation matches its length.
 */
function locateCrossing(pts, cum, total, closed, poly) {
  const length = cumulative(poly).at(-1);
  const starts = passesNear(pts, cum, poly[0][0], poly[0][1], ON_PATH);
  const ends = passesNear(pts, cum, poly.at(-1)[0], poly.at(-1)[1], ON_PATH);
  let best = null;
  for (const a of starts) {
    for (const b of ends) {
      let lo = Math.min(a.s, b.s);
      let hi = Math.max(a.s, b.s);
      let span = hi - lo;
      // On a closed walk the over strand may straddle the start/end seam.
      if (closed && total - span < span) {
        span = total - span;
        [lo, hi] = [hi, lo + total];
      }
      const error = Math.abs(span - length);
      if (!best || error < best.error) best = { s0: lo, s1: hi, error };
    }
  }
  if (!best || best.error > 1.5) return null;
  return [round2(best.s0), round2(best.s1)];
}

// ----------------------------------------------------------------- ingest

function ingest(file) {
  const svg = readFileSync(join(SOURCE_DIR, file), 'utf8');
  const id = file.replace(/\.svg$/, '');
  const title = svg.match(/<title>([^<]*)<\/title>/)?.[1] ?? id;
  const [, , width, height] = attr(svg, 'viewBox').split(/\s+/).map(Number);

  const tubes = group(svg, 'tubes');
  const walls = group(svg, 'walls');
  const tubePaths = [...tubes.body.matchAll(/<path[^>]* d="([^"]*)"/g)];
  if (tubePaths.length !== 1) throw new Error(`${file}: expected exactly one tube, found ${tubePaths.length}`);

  const { pts, closed } = flatten(tubePaths[0][1]);
  const cum = cumulative(pts);
  const total = cum.at(-1);

  const crossingsGroup = group(svg, 'crossings');
  const crossings = [];
  let unmatched = 0;
  if (crossingsGroup) {
    // Each crossing is a <g> holding the same polyline twice (wall, tube).
    for (const g of crossingsGroup.body.matchAll(/<g>\s*<path[^>]* d="([^"]*)"/g)) {
      const located = locateCrossing(pts, cum, total, closed, flatten(g[1]).pts);
      if (located) crossings.push(located);
      else unmatched++;
    }
  }
  if (unmatched) throw new Error(`${file}: ${unmatched} crossing(s) could not be placed on the path`);
  crossings.sort((a, b) => a[0] - b[0]);

  // Rooms are drawn as two concentric circles: a wall-coloured rim and a fill.
  const roomsGroup = group(svg, 'rooms');
  const byCentre = new Map();
  for (const c of roomsGroup?.body.matchAll(/<circle cx="([^"]*)" cy="([^"]*)" r="([^"]*)"/g) ?? []) {
    const key = `${c[1]},${c[2]}`;
    const room = byCentre.get(key) ?? { x: Number(c[1]), y: Number(c[2]), radii: [] };
    room.radii.push(Number(c[3]));
    byCentre.set(key, room);
  }
  const rooms = [...byCentre.values()].map(({ x, y, radii }) => {
    const rOuter = Math.max(...radii);
    const r = Math.min(...radii);
    // When the walk reaches a room: the nearest pass through its centre.
    const pass = passesNear(pts, cum, x, y, r).sort((a, b) => a.dist - b.dist)[0];
    return { x, y, r, rOuter, s: pass ? round2(pass.s) : null };
  });

  const cellsGroup = group(svg, 'cells');
  const cells = [...(cellsGroup?.body.matchAll(/<polygon points="([^"]*)"/g) ?? [])].map((m) =>
    m[1].trim().split(/\s+/).map(Number),
  );

  const boundsGroup = group(svg, 'bounds');
  const rect = boundsGroup?.body.match(/<rect x="([^"]*)" y="([^"]*)" width="([^"]*)" height="([^"]*)"/);
  // The cells layer is clipped to the maze bounds; fall back to that clip
  // rect for exports that have no drawn bounds layer.
  const clip = svg.match(/<clipPath id="bounds-clip">\s*<rect x="([^"]*)" y="([^"]*)" width="([^"]*)" height="([^"]*)"/);
  const boundsRect = rect ?? clip;

  const maze = {
    id,
    title,
    width,
    height,
    wallWidth: Number(attr(walls.attrs, 'stroke-width')),
    tubeWidth: Number(attr(tubes.attrs, 'stroke-width')),
    closed,
    length: round2(total),
    /** Flat [x0, y0, x1, y1, ...] polyline of the whole walk. */
    points: pts.flatMap(([x, y]) => [round2(x), round2(y)]),
    /** [s0, s1] spans of the walk that pass *over* another part of it. */
    crossings,
    rooms,
    bounds: boundsRect
      ? {
          x: Number(boundsRect[1]),
          y: Number(boundsRect[2]),
          width: Number(boundsRect[3]),
          height: Number(boundsRect[4]),
          drawn: Boolean(rect),
          strokeWidth: rect ? Number(attr(boundsGroup.attrs, 'stroke-width')) : 0,
        }
      : null,
    cells,
  };
  return maze;
}

const naturalOrder = (a, b) => a.localeCompare(b, undefined, { numeric: true });
const files = readdirSync(SOURCE_DIR).filter((f) => f.endsWith('.svg')).sort(naturalOrder);
mkdirSync(OUT_DIR, { recursive: true });

const manifest = [];
for (const file of files) {
  const maze = ingest(file);
  writeFileSync(join(OUT_DIR, `${maze.id}.json`), JSON.stringify(maze));
  manifest.push({
    id: maze.id,
    title: maze.title,
    width: maze.width,
    height: maze.height,
    tubeWidth: maze.tubeWidth,
    length: maze.length,
    closed: maze.closed,
  });
  console.log(
    `${maze.id.padEnd(9)} ${maze.closed ? 'loop' : 'path'}  length ${String(Math.round(maze.length)).padStart(6)}` +
      `  ${String(maze.points.length / 2).padStart(5)} pts  ${String(maze.crossings.length).padStart(3)} crossings  ${maze.rooms.length} rooms`,
  );
}

writeFileSync(
  MANIFEST_PATH,
  `// Generated by tools/ingest-mazes.mjs — do not edit by hand.
import type { MazeSummary } from './maze';

export const MAZES: MazeSummary[] = ${JSON.stringify(manifest, null, 2)};
`,
);
console.log(`\n${manifest.length} mazes → web/public/mazes, manifest → shared/src/mazes.generated.ts`);
