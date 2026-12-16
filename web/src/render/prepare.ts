import { loopsOf, overPieces, type Maze } from '@unmazing-live/shared';

/** A maze plus the lookups the renderer needs every frame. */
export interface PreparedMaze {
  maze: Maze;
  count: number;
  /** cum[i] = arc length from the start of the walk to point i. */
  cum: Float64Array;
  /** The stretches of the walk that pass over another part of it. */
  over: [number, number][];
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
  return { maze, count, cum, over: overPieces(maze), starts: new Set(loops.map(({ start }) => start)), fullPath, cellsPath };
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
