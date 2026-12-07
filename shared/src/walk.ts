import type { MazeSummary } from './maze';

/**
 * How a maze gets walked. Carried on every snapshot (so a fast debug
 * channel and the real one can differ) and interpreted by the functions
 * below, which the channel uses to know how long a walk lasts and every
 * renderer uses to know where each dot is — so the two can never disagree.
 */
export interface WalkConfig {
  /** Dots that travel the path, one after another. */
  dotCount: number;
  /** Head start each dot has on the one behind it. */
  dotDelayMs: number;
  /** Constant speed, in tube-widths per second — a maze's own scale, so a
   * dense maze and a sparse one are walked at the same pace through their
   * structure regardless of how large either is drawn. */
  speedTubesPerSec: number;
}

export const DEFAULT_WALK: WalkConfig = {
  dotCount: 3,
  dotDelayMs: 8_000,
  speedTubesPerSec: 14,
};

/** The fixed-length phases either side of the walk. */
export interface RestDurations {
  intro: number;
  linger: number;
  outro: number;
}

export const DEFAULT_REST_DURATIONS_MS: RestDurations = {
  intro: 4_000,
  linger: 8_000,
  outro: 4_000,
};

type Walkable = Pick<MazeSummary, 'length' | 'tubeWidth'>;

function unitsPerMs(maze: Walkable, walk: WalkConfig): number {
  return (walk.speedTubesPerSec * maze.tubeWidth) / 1000;
}

/** From the first dot setting off to the last dot arriving. */
export function walkDurationMs(maze: Walkable, walk: WalkConfig = DEFAULT_WALK): number {
  return Math.ceil(maze.length / unitsPerMs(maze, walk)) + (walk.dotCount - 1) * walk.dotDelayMs;
}

/**
 * How far along the walk each dot is, `elapsedMs` into the walking phase.
 * 0 means not yet set off; `maze.length` means arrived.
 */
export function walkerDistances(maze: Walkable, elapsedMs: number, walk: WalkConfig = DEFAULT_WALK): number[] {
  const out: number[] = [];
  for (let i = 0; i < walk.dotCount; i++) {
    const travelled = (elapsedMs - i * walk.dotDelayMs) * unitsPerMs(maze, walk);
    out.push(Math.min(maze.length, Math.max(0, travelled)));
  }
  return out;
}
