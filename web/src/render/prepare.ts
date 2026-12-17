import { loopsOf, overPieces, spanPieces, type Maze } from '@unmazing-live/shared';

/** One crossing's redrawn piece: the strand on top, cut to the one beneath. */
export interface CutPiece {
  over: [number, number][];
  under: [number, number][];
  /** Pieces drawn after this one that lie on part of its strand, by index. */
  above: number[];
}

/** A maze plus the lookups the renderer needs every frame. */
export interface PreparedMaze {
  maze: Maze;
  count: number;
  /** cum[i] = arc length from the start of the walk to point i. */
  cum: Float64Array;
  /** The stretches of the walk that pass over another part of it. */
  over: [number, number][];
  /** The crossings in drawing order, for mazes that say what each is cut to;
   * null for those whose over-strands are simply drawn whole. */
  pieces: CutPiece[] | null;
  /** The first point of every loop: no line leads to it from the point before. */
  starts: Set<number>;
  /** The whole walk, for strokes that never change. */
  fullPath: Path2D;
  cellsPath: Path2D;
}

export function prepareMaze(maze: Maze): PreparedMaze {
  const { points } = maze;
  const count = points.length / 2;
  const cum = new Float64Array(count);
  const fullPath = new Path2D();
  const loops = loopsOf(maze);
  for (const loop of loops) {
    const end = loop.start + loop.count;
    cum[loop.start] = loop.s;
    fullPath.moveTo(points[loop.start * 2], points[loop.start * 2 + 1]);
    for (let i = loop.start + 1; i < end; i++) {
      const x = points[i * 2];
      const y = points[i * 2 + 1];
      cum[i] = cum[i - 1] + Math.hypot(x - points[i * 2 - 2], y - points[i * 2 - 1]);
      fullPath.lineTo(x, y);
    }
    if (loop.closed) fullPath.closePath();
    // Points are stored rounded, so a loop can measure a hair off its
    // length. Settle that within the loop: the next one starts exactly
    // where this one ends.
    if (maze.loops) {
      const scale = loop.length / (cum[end - 1] - loop.s);
      for (let i = loop.start + 1; i < end; i++) cum[i] = Math.min(loop.s + loop.length, loop.s + (cum[i] - loop.s) * scale);
    }
  }

  const cellsPath = new Path2D();
  for (const cell of maze.cells) {
    cellsPath.moveTo(cell[0], cell[1]);
    for (let i = 2; i < cell.length; i += 2) cellsPath.lineTo(cell[i], cell[i + 1]);
    cellsPath.closePath();
  }
  const prepared: PreparedMaze = {
    maze,
    count,
    cum,
    over: overPieces(maze),
    pieces: null,
    starts: new Set(loops.map(({ start }) => start)),
    fullPath,
    cellsPath,
  };
  if (maze.unders) prepared.pieces = cutPieces(prepared, maze.unders);
  return prepared;
}

function cutPieces(p: PreparedMaze, unders: [number, number][]): CutPiece[] {
  const { maze } = p;
  const strands = maze.crossings.map((span) => spanPieces(maze, span).flatMap(([a, b]) => pointsBetween(p, a, b)));
  const boxes = strands.map((points) => {
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  });
  const reach = maze.wallWidth;
  const meets = (i: number, j: number) => {
    const [a, b] = [boxes[i], boxes[j]];
    if (a[0] > b[2] + reach || b[0] > a[2] + reach || a[1] > b[3] + reach || b[1] > a[3] + reach) return false;
    return strands[i].some(([x, y]) => strands[j].some(([u, v]) => Math.hypot(x - u, y - v) < reach));
  };
  return maze.crossings.map((span, i) => ({
    over: spanPieces(maze, span),
    under: spanPieces(maze, unders[i]),
    above: maze.crossings.flatMap((_, j) => (j > i && meets(i, j) ? [j] : [])),
  }));
}

/** Index of the last point at or before distance `s`. */
function indexAt(p: PreparedMaze, s: number): number {
  let lo = 0;
  let hi = p.count - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (p.cum[mid] <= s) lo = mid;
    else hi = mid - 1;
  }
  return Math.min(lo, p.count - 2);
}

/** The point at distance `s` along the walk. */
export function pointAt(p: PreparedMaze, s: number): [number, number] {
  const { points } = p.maze;
  const i = indexAt(p, s);
  const span = p.cum[i + 1] - p.cum[i];
  const t = span > 0 ? Math.min(1, Math.max(0, (s - p.cum[i]) / span)) : 0;
  return [
    points[i * 2] + (points[i * 2 + 2] - points[i * 2]) * t,
    points[i * 2 + 1] + (points[i * 2 + 3] - points[i * 2 + 1]) * t,
  ];
}

/** The stretch of the walk between `a` and `b`, which lie on one loop, as points. */
export function pointsBetween(p: PreparedMaze, a: number, b: number): [number, number][] {
  const { points } = p.maze;
  const result = [pointAt(p, a)];
  const last = indexAt(p, b);
  for (let i = indexAt(p, a) + 1; i <= last && !p.starts.has(i); i++) result.push([points[i * 2], points[i * 2 + 1]]);
  // Where a loop ends, `b` is also where the next begins: the last point
  // reached is already the end.
  if (p.cum[last] < b) result.push(pointAt(p, b));
  return result;
}

/** The area a square-ended stroke of `width` along these stretches covers. */
export function bandPath(p: PreparedMaze, stretches: [number, number][], width: number): Path2D {
  const band = new Path2D();
  for (const [a, b] of stretches) {
    const spine = pointsBetween(p, a, b).filter(([x, y], i, all) => !i || Math.hypot(x - all[i - 1][0], y - all[i - 1][1]) > 1e-6);
    if (spine.length < 2) continue;
    // Across the band at each point: square to it at the ends, splitting
    // the bend at a joint.
    const along = spine.slice(1).map(([x, y], i): [number, number] => {
      const [dx, dy] = [x - spine[i][0], y - spine[i][1]];
      const length = Math.hypot(dx, dy);
      return [dx / length, dy / length];
    });
    const across = spine.map((_, i): [number, number] => {
      const before = along[i - 1] ?? along[i];
      const after = along[i] ?? before;
      const [x, y] = [before[0] + after[0], before[1] + after[1]];
      const length = Math.hypot(x, y) || 1;
      // Wider at a bend, so each side stays the full distance out.
      const lean = Math.max(0.5, (before[0] * x + before[1] * y) / length);
      return [(-y / length / lean) * (width / 2), (x / length / lean) * (width / 2)];
    });
    for (let i = 1; i < spine.length; i++) {
      const [[ax, ay], [bx, by]] = [spine[i - 1], spine[i]];
      const [[au, av], [bu, bv]] = [across[i - 1], across[i]];
      band.moveTo(ax + au, ay + av);
      band.lineTo(bx + bu, by + bv);
      band.lineTo(bx - bu, by - bv);
      band.lineTo(ax - au, ay - av);
      band.closePath();
    }
  }
  return band;
}

/** Adds the stretch of the walk between distances `a` and `b` to the current path. */
export function traceRange(ctx: CanvasRenderingContext2D, p: PreparedMaze, a: number, b: number): void {
  const { points } = p.maze;
  const [ax, ay] = pointAt(p, a);
  ctx.moveTo(ax, ay);
  const last = indexAt(p, b);
  for (let i = indexAt(p, a) + 1; i <= last; i++) {
    if (p.starts.has(i)) ctx.moveTo(points[i * 2], points[i * 2 + 1]);
    else ctx.lineTo(points[i * 2], points[i * 2 + 1]);
  }
  const [bx, by] = pointAt(p, b);
  ctx.lineTo(bx, by);
}
