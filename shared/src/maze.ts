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
  /** Arc length of the whole walk, in maze units. */
  length: number;
  /** A loop with no start or end: walked once around from the path's own origin. */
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
 * A full maze record, as served from /mazes/<id>.json. Everything placed
 * along the walk is an arc-length distance from the start of `points`.
 */
export interface Maze extends MazeSummary {
  wallWidth: number;
  /** Flat [x0, y0, x1, y1, ...] polyline of the whole walk. */
  points: number[];
  /** [s0, s1] spans of the walk that pass over another part of it, sorted by s0.
   * On a closed walk a span may run past `length` (it straddles the seam). */
  crossings: [number, number][];
  rooms: MazeRoom[];
  bounds: { x: number; y: number; width: number; height: number; drawn: boolean; strokeWidth: number } | null;
  /** The tiling the maze was built on: flat [x0, y0, ...] polygons. */
  cells: number[][];
}
