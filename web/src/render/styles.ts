import { DEFAULT_STYLE_ID, styleIdFor, type ColorScheme, type Maze } from '@unmazing-live/shared';

/**
 * How one style draws, as settings for MazePainter. Widths are in maze
 * units; colours always come from the scheme's roles.
 */
export interface MazeStyle {
  id: string;
  /** The colour of the page around and behind the maze. */
  room: (scheme: ColorScheme) => string;
  /** Width of the path and its trails. */
  lineWidth: (maze: Maze) => number;
  /** Whether the whole path sits on a wall-coloured outline. */
  walled: boolean;
  /** What an over-strand is backed with so the strand beneath reads as
   * passing under it. */
  backingWidth: (maze: Maze) => number;
  backing: (scheme: ColorScheme) => string;
  /** Width of the soft light a trail gives off, or null for none. */
  glowWidth: ((maze: Maze) => number) | null;
  /** Whether the tiling and frame behind the maze are drawn. */
  tiling: boolean;
  /** Rooms as solid discs, or as rings. */
  rooms: 'disc' | 'ring';
  dotRadius: (maze: Maze) => number;
}

const STYLES: Record<string, MazeStyle> = {
  // Fat tubes with black walls, weaving over and under each other.
  tube: {
    id: 'tube',
    room: (scheme) => scheme.background,
    lineWidth: (maze) => maze.tubeWidth,
    walled: true,
    backingWidth: (maze) => maze.wallWidth,
    backing: (scheme) => scheme.wall,
    glowWidth: null,
    tiling: true,
    rooms: 'disc',
    dotRadius: (maze) => maze.tubeWidth * 0.62,
  },
  // Thin lines in a dark room; walked stretches light up and glow.
  neon: {
    id: 'neon',
    room: (scheme) => scheme.wall,
    lineWidth: (maze) => maze.tubeWidth * 0.3,
    walled: false,
    backingWidth: (maze) => maze.tubeWidth * 0.95,
    backing: (scheme) => scheme.wall,
    glowWidth: (maze) => maze.tubeWidth * 0.9,
    tiling: false,
    rooms: 'ring',
    dotRadius: (maze) => maze.tubeWidth * 0.42,
  },
};

export function styleFor(id: string | null | undefined): MazeStyle {
  return STYLES[styleIdFor(id)] ?? STYLES[DEFAULT_STYLE_ID];
}
