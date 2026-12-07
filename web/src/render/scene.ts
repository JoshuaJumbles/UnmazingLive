import { DEFAULT_REST_DURATIONS_MS, walkDurationMs, walkerDistances, type MazeSummary, type WalkPhase } from '@unmazing-live/shared';

/** Everything a frame needs beyond the maze itself. */
export interface Scene {
  walkers: number[];
  /** 0..1 — the maze fading in from, or out into, the background. */
  opacity: number;
}

export function phaseDurationMs(maze: MazeSummary, phase: WalkPhase): number {
  switch (phase) {
    case 'standby':
      return 0;
    case 'walking':
      return walkDurationMs(maze);
    default:
      return DEFAULT_REST_DURATIONS_MS[phase];
  }
}

const ease = (t: number) => t * t * (3 - 2 * t);

/**
 * The scene at `elapsedMs` into `phase` — a pure function of the two, which
 * is what lets any viewer land mid-walk and draw exactly what everyone else
 * is seeing.
 */
export function sceneAt(maze: MazeSummary, phase: WalkPhase, elapsedMs: number): Scene {
  const t = Math.min(1, Math.max(0, elapsedMs / Math.max(1, phaseDurationMs(maze, phase))));
  switch (phase) {
    case 'standby':
      return { walkers: walkerDistances(maze, 0), opacity: 0 };
    case 'intro':
      // Fade in over the first half, then rest unworked.
      return { walkers: walkerDistances(maze, 0), opacity: ease(Math.min(1, t * 2)) };
    case 'walking':
      return { walkers: walkerDistances(maze, elapsedMs), opacity: 1 };
    case 'linger':
      return { walkers: walkerDistances(maze, Infinity), opacity: 1 };
    case 'outro':
      return { walkers: walkerDistances(maze, Infinity), opacity: 1 - ease(t) };
  }
}
