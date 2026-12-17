import { orderLoops } from './loopOrder.ts';
import type { Maze, MazeLoop } from './maze.ts';

/**
 * Turns a TubeTiles SVG export into the maze record every renderer draws
 * from. A record is deliberately renderer-agnostic: the walk is one
 * flattened polyline (several loops run end to end, in the order
 * loopOrder.ts puts them), and everything positioned along it (crossings,
 * rooms) is an arc-length distance `s` from the start of that polyline.
 *
 * Pure text in, record out: it runs in the worker when a maze is
 * uploaded, and in Node for tools/ingest-mazes.mjs.
 */

/** A problem with the export itself, worded for the person who made it. */
export class IngestError extends Error {}

type Point = [number, number];
type Pass = { s: number; dist: number };
/** One path of the export, measured on its own from its own start. */
type Path = { pts: Point[]; closed: boolean; cum: Float64Array; total: number };

/** Max distance (maze units) a flattened curve may stray from the true bezier. */
const FLATNESS = 0.05;
/** How close a crossing's endpoint must sit to the path to count as on it. */
const ON_PATH = 1.0;

const round2 = (n: number) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------- parsing

function group(svg: string, id: string): { attrs: string; body: string } | null {
  const m = svg.match(new RegExp(`<g id="${id}"([^>]*)>([\\s\\S]*?)\\n  </g>`));
  return m ? { attrs: m[1], body: m[2] } : null;
}

function attr(text: string, name: string): string | null {
  const m = text.match(new RegExp(`${name}="([^"]*)"`));
  return m ? m[1] : null;
}

/** Path data → flattened [[x, y], ...]. The exports only use M, L, C, Z. */
function flatten(d: string): { pts: Point[]; closed: boolean } {
  const tokens = d.match(/[MLCZ]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  const pts: Point[] = [];
  let closed = false;
  let i = 0;
  let cmd: string | null = null;
  const num = () => Number(tokens[i++]);
  const push = (x: number, y: number) => {
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(last[0] - x, last[1] - y) > 1e-6) pts.push([x, y]);
  };
  while (i < tokens.length) {
    if (/[MLCZ]/.test(tokens[i])) cmd = tokens[i++];
    if (cmd === 'M') {
      if (pts.length) throw new IngestError('A path has more than one part, which is not supported.');
      push(num(), num());
      cmd = 'L';
    } else if (cmd === 'L') {
      push(num(), num());
    } else if (cmd === 'C') {
      const p0 = pts[pts.length - 1];
      const p1: Point = [num(), num()];
      const p2: Point = [num(), num()];
      const p3: Point = [num(), num()];
      cubic(p0, p1, p2, p3, push, 0);
    } else if (cmd === 'Z') {
      closed = true;
      cmd = null;
    } else {
      throw new IngestError(`A path uses a command this cannot read (near "${tokens[i]}").`);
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

function cubic(p0: Point, p1: Point, p2: Point, p3: Point, push: (x: number, y: number) => void, depth: number): void {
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
  const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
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

function cumulative(pts: Point[]): Float64Array {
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
function passesNear(pts: Point[], cum: Float64Array, x: number, y: number, maxDist: number): Pass[] {
  const hits: Pass[] = [];
  let run: Pass | null = null; // best hit within the current contiguous run of near segments
  const max2 = maxDist * maxDist;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const ax = a[0];
    const ay = a[1];
    const vx = b[0] - ax;
    const vy = b[1] - ay;
    const l2 = vx * vx + vy * vy;
    let t = l2 ? ((x - ax) * vx + (y - ay) * vy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = ax + vx * t - x;
    const dy = ay + vy * t - y;
    const d2 = dx * dx + dy * dy;
    // Almost every segment is nowhere near: no square roots until one is.
    if (d2 <= max2) {
      const hit = { s: cum[i] + Math.sqrt(l2) * t, dist: Math.sqrt(d2) };
      if (!run || hit.dist < run.dist) run = hit;
    } else if (run) {
      hits.push(run);
      run = null;
    }
  }
  if (run) hits.push(run);
  return hits;
}

type Span = { s0: number; s1: number; error: number };

/**
 * Where on the walk one strand of a crossing lies. The export gives it as a
 * short polyline; both of its ends are on the path, and the right pair of
 * passes is the one whose separation matches its length.
 */
function locateStrand({ pts, cum, total, closed }: Path, poly: Point[]): Span | null {
  if (poly.length < 2) return null;
  const last = poly[poly.length - 1];
  const length = cumulative(poly)[poly.length - 1];
  const starts = passesNear(pts, cum, poly[0][0], poly[0][1], ON_PATH);
  const ends = passesNear(pts, cum, last[0], last[1], ON_PATH);
  let best: Span | null = null;
  for (const a of starts) {
    for (const b of ends) {
      let lo = Math.min(a.s, b.s);
      let hi = Math.max(a.s, b.s);
      let span = hi - lo;
      // On a closed walk the strand may straddle the start/end seam.
      if (closed && total - span < span) {
        span = total - span;
        [lo, hi] = [hi, lo + total];
        // Starting on the seam is starting the loop, not ending it.
        if (total - lo < 0.02) [lo, hi] = [0, span];
      }
      const error = Math.abs(span - length);
      if (!best || error < best.error) best = { s0: lo, s1: hi, error };
    }
  }
  return best && best.error <= 1.5 ? best : null;
}

/**
 * The middle of the band a crossing is cut to, which is the strand beneath.
 * TubeTiles writes the band as four-cornered pieces end to end, each going
 * out along one side and back along the other.
 */
function spineOf(band: string): Point[] {
  const spine: Point[] = [];
  for (const piece of band.split('Z')) {
    const n = (piece.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number);
    if (!n.length) continue;
    if (n.length !== 8) throw new IngestError('A crossing is cut to a shape this cannot read.');
    if (!spine.length) spine.push([(n[0] + n[6]) / 2, (n[1] + n[7]) / 2]);
    spine.push([(n[2] + n[4]) / 2, (n[3] + n[5]) / 2]);
  }
  return spine;
}

// ----------------------------------------------------------------- ingest

/**
 * Turns one TubeTiles SVG export into a maze record. Throws IngestError,
 * with a message fit to show whoever uploaded it, for an export this
 * cannot use.
 */
export function ingestSvg(svg: string, id: string): Maze {
  const title = svg.match(/<title>([^<]*)<\/title>/)?.[1]?.trim() || id;
  const viewBox = attr(svg, 'viewBox')?.split(/\s+/).map(Number) ?? [];
  const [, , width, height] = viewBox;
  if (!(width > 0 && height > 0)) throw new IngestError('This does not look like a TubeTiles export: it has no size.');

  const tubes = group(svg, 'tubes');
  const walls = group(svg, 'walls');
  if (!tubes || !walls) throw new IngestError('This does not look like a TubeTiles export: it has no tubes or walls layer.');
  const tubePaths = [...tubes.body.matchAll(/<path[^>]* d="([^"]*)"/g)];
  if (!tubePaths.length) throw new IngestError('This export has no path in it.');
  const tubeWidth = Number(attr(tubes.attrs, 'stroke-width'));

  const boundsGroup = group(svg, 'bounds');
  const rect = boundsGroup?.body.match(/<rect x="([^"]*)" y="([^"]*)" width="([^"]*)" height="([^"]*)"/);
  // The cells layer is clipped to the maze bounds; fall back to that clip
  // rect for exports that have no drawn bounds layer.
  const clip = svg.match(/<clipPath id="bounds-clip">\s*<rect x="([^"]*)" y="([^"]*)" width="([^"]*)" height="([^"]*)"/);
  const boundsRect = rect ?? clip;
  const centre: Point = boundsRect
    ? [Number(boundsRect[1]) + Number(boundsRect[3]) / 2, Number(boundsRect[2]) + Number(boundsRect[4]) / 2]
    : [width / 2, height / 2];

  const paths = orderLoops(
    tubePaths.map((m): Path => {
      const { pts, closed } = flatten(m[1]);
      if (pts.length < 2) throw new IngestError('The path is empty.');
      const cum = cumulative(pts);
      return { pts, closed, cum, total: cum[pts.length - 1] };
    }),
    centre,
    tubeWidth,
  );
  const loops: MazeLoop[] = [];
  let start = 0;
  let total = 0;
  for (const path of paths) {
    const length = round2(path.total);
    loops.push({ start, count: path.pts.length, s: total, length, closed: path.closed });
    start += path.pts.length;
    total = round2(total + length);
  }

  const crossingsGroup = group(svg, 'crossings');
  const found: { over: [number, number]; under: [number, number] | null }[] = [];
  if (crossingsGroup) {
    const { body } = crossingsGroup;
    const bands = new Map([...body.matchAll(/<clipPath id="([^"]*)">\s*<path d="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    // A strand belongs to whichever loop it fits best.
    const place = (poly: Point[]): [number, number] | null => {
      let best: Span | null = null;
      paths.forEach((path, i) => {
        const span = locateStrand(path, poly);
        if (span && (!best || span.error < best.error)) {
          best = { s0: loops[i].s + span.s0, s1: loops[i].s + span.s1, error: span.error };
        }
      });
      const span = best as Span | null;
      return span && [round2(span.s0), round2(span.s1)];
    };
    let unmatched = 0;
    // Each crossing is a <g> holding the over strand twice (wall, tube), cut
    // to the strand beneath. Exports from before 14 December 2026 are not cut.
    for (const g of body.matchAll(/<g(?: clip-path="url\(#([^)]*)\)")?>\s*<path[^>]* d="([^"]*)"/g)) {
      const over = place(flatten(g[2]).pts);
      const band = g[1] === undefined ? null : bands.get(g[1]);
      const under = band ? place(spineOf(band)) : null;
      if (over && (under || band === null)) found.push({ over, under });
      else unmatched++;
    }
    if (unmatched) throw new IngestError(`${unmatched} crossing(s) could not be placed on the path.`);
    // Never take a maze in without its crossings just because they are
    // written in a way this does not know.
    if (found.length !== (body.match(/<g[\s>]/g) ?? []).length || (!found.length && body.includes('<path'))) {
      throw new IngestError('The crossings in this export are written in a way this cannot read.');
    }
  }
  const cut = found.length > 0 && found.every(({ under }) => under);
  // Cut pieces come in the order they are to be drawn.
  if (!cut) found.sort((a, b) => a.over[0] - b.over[0]);

  // Rooms are drawn as two concentric circles: a wall-coloured rim and a fill.
  const roomsGroup = group(svg, 'rooms');
  const byCentre = new Map<string, { x: number; y: number; radii: number[] }>();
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
    const pass = paths
      .flatMap((path, i) => passesNear(path.pts, path.cum, x, y, r).map(({ s, dist }) => ({ s: loops[i].s + s, dist })))
      .sort((a, b) => a.dist - b.dist)[0];
    return { x, y, r, rOuter, s: pass ? round2(pass.s) : null };
  });

  const cellsGroup = group(svg, 'cells');
  const cells = [...(cellsGroup?.body.matchAll(/<polygon points="([^"]*)"/g) ?? [])].map((m) =>
    m[1].trim().split(/\s+/).map(Number),
  );

  const maze: Maze = {
    id,
    title,
    width,
    height,
    wallWidth: Number(attr(walls.attrs, 'stroke-width')),
    tubeWidth,
    closed: paths.every((path) => path.closed),
    length: total,
    points: paths.flatMap(({ pts }) => pts.flatMap(([x, y]) => [round2(x), round2(y)])),
    ...(loops.length > 1 ? { loops } : {}),
    crossings: found.map(({ over }) => over),
    ...(cut ? { unders: found.map(({ under }) => under!) } : {}),
    rooms,
    bounds: boundsRect
      ? {
          x: Number(boundsRect[1]),
          y: Number(boundsRect[2]),
          width: Number(boundsRect[3]),
          height: Number(boundsRect[4]),
          drawn: Boolean(rect),
          strokeWidth: rect && boundsGroup ? Number(attr(boundsGroup.attrs, 'stroke-width')) : 0,
        }
      : null,
    cells,
  };
  if (!(maze.tubeWidth > 0 && maze.wallWidth > 0 && maze.length > 0)) {
    throw new IngestError('This export is missing its tube or wall widths.');
  }
  return maze;
}
