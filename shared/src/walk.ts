import type { MazeSummary } from './maze';

/**
 * How a maze gets walked. Shared so the channel (which must know how long a
 * walk lasts to schedule the next phase) and every renderer (which must
 * know where each dot is) can never disagree.
 */
export const WALK = {
  /** Dots that travel the path, one after another. */
  dotCount: 3,
  /** Head start each dot has on the one behind it. */
  dotDelayMs: 8_000,
  /** Constant speed, in tube-widths per second — a maze's own scale, so a
   * dense maze and a sparse one are walked at the same pace through their
   * structure regardless of how large either is drawn. */
  speedTubesPerSec: 14,
} as const;

/** The fixed-length phases either side of the walk. */
export const REST_DURATIONS_MS = {
  intro: 4_000,
  linger: 8_000,
  outro: 4_000,
} as const;

function unitsPerMs(maze: MazeSummary): number {
  return (WALK.speedTubesPerSec * maze.tubeWidth) / 1000;
}

/** From the first dot setting off to the last dot arriving. */
export function walkDurationMs(maze: MazeSummary): number {
  return Math.ceil(maze.length / unitsPerMs(maze)) + (WALK.dotCount - 1) * WALK.dotDelayMs;
}

/**
 * How far along the walk each dot is, `elapsedMs` into the walking phase.
 * 0 means not yet set off; `maze.length` means arrived.
 */
export function walkerDistances(maze: MazeSummary, elapsedMs: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < WALK.dotCount; i++) {
    const travelled = (elapsedMs - i * WALK.dotDelayMs) * unitsPerMs(maze);
    out.push(Math.min(maze.length, Math.max(0, travelled)));
  }
  return out;
}
