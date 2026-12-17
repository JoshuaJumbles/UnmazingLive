/**
 * What the channel needs to know about a maze to schedule it — enough to
 * pick it and time its walk, without loading its geometry.
 */
export interface MazeSummary {
  id: string;
  title: string;
  /** Size of the maze's own coordinate space (its SVG viewBox). */
  width: number;
  height: number;
  tubeWidth: number;
  /** Arc length of the whole walk, every loop included, in maze units. */
  length: number;
  /** Loops with no start or end: each walked once around from its path's own origin.
   * False when any part of the maze is an open path. */
  closed: boolean;
}

export interface MazeRoom {
  x: number;
  y: number;
  /** Radius of the fill. */
  r: number;
  /** Radius of the wall-coloured rim around it. */
  rOuter: number;
  /** Distance along the walk at which the path reaches this room, or null if it never does. */
  s: number | null;
}

/**
 * One separate path of a maze that has several. They are stored in the
 * order they are walked, end to end: the next begins, somewhere else on
 * the maze, at the distance where the last one finished.
 */
export interface MazeLoop {
  /** Index of its first point (not its first number) in `points`. */
  start: number;
  /** How many points it has. */
  count: number;
  /** Distance along the whole walk at which it begins. */
  s: number;
  length: number;
  closed: boolean;
}

/**
 * A full maze record, as served from /mazes/<id>.json. Everything placed
 * along the walk is an arc-length distance from the start of `points`.
 */
export interface Maze extends MazeSummary {
  wallWidth: number;
  /** Flat [x0, y0, x1, y1, ...] polyline of the whole walk. */
  points: number[];
  /** Present only when there is more than one; see loopsOf. */
  loops?: MazeLoop[];
  /** [s0, s1] spans of the walk that pass over another part of it. Sorted by
   * s0, unless `unders` says otherwise.
   * On a closed loop a span may run past the loop's end (it straddles the
   * seam, and carries on from the loop's start); see overPieces. */
  crossings: [number, number][];
  /** For each crossing, the [s0, s1] span of the walk it passes over, in the
   * same form. The over-strand is to be drawn only where it lies on that
   * span, cut to the width of its walls, and `crossings` is then in drawing
   * order: where pieces overlap, the later one is on top. Absent from mazes
   * exported before TubeTiles cut its crossings this way. */
  unders?: [number, number][];
  rooms: MazeRoom[];
  bounds: { x: number; y: number; width: number; height: number; drawn: boolean; strokeWidth: number } | null;
  /** The tiling the maze was built on: flat [x0, y0, ...] polygons. */
  cells: number[][];
}

/** A maze's separate paths in walking order; most mazes have just the one. */
export function loopsOf(maze: Maze): MazeLoop[] {
  return maze.loops ?? [{ start: 0, count: maze.points.length / 2, s: 0, length: maze.length, closed: maze.closed }];
}

/** A crossing's span as one or two [a, b] stretches of the walk: two when it
 * straddles the seam where its loop starts. */
export function spanPieces(maze: Maze, [c0, c1]: [number, number]): [number, number][] {
  const loops = loopsOf(maze);
  const loop = loops.filter(({ s }) => s <= c0).at(-1) ?? loops[0];
  const end = loop.s + loop.length;
  return c1 > end ? [[c0, end], [loop.s, loop.s + c1 - end]] : [[c0, c1]];
}

/** Every over-strand, as stretches of the walk. */
export function overPieces(maze: Maze): [number, number][] {
  return maze.crossings.flatMap((span) => spanPieces(maze, span));
}
