import {
  DEFAULT_REST_DURATIONS_MS,
  DEFAULT_WALK,
  walkDurationMs,
  walkerDistances,
  type MazeSummary,
  type WalkConfig,
  type WalkPhase,
} from '@unmazing-live/shared';

/** Everything a frame needs beyond the maze itself. */
export interface Scene {
  walkers: number[];
  /** 0..1 — the maze fading in from, or out into, the background. */
  opacity: number;
}

/** How long a phase lasts under the default timing — local playback only;
 * a live channel states each phase's window itself. */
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
 * The scene at `elapsedMs` into a `phase` lasting `durationMs` — a pure
 * function of those, which is what lets any viewer land mid-walk and draw
 * exactly what everyone else is seeing.
 */
export function sceneAt(
  maze: MazeSummary,
  phase: WalkPhase,
  elapsedMs: number,
  durationMs: number,
  walk: WalkConfig = DEFAULT_WALK,
): Scene {
  const t = Math.min(1, Math.max(0, elapsedMs / Math.max(1, durationMs)));
  const unworked = walkerDistances(maze, 0, walk);
  const walked = walkerDistances(maze, Infinity, walk);
  switch (phase) {
    case 'standby':
      return { walkers: unworked, opacity: 0 };
    case 'intro':
      // Fade in over the first half, then rest unworked.
      return { walkers: unworked, opacity: ease(Math.min(1, t * 2)) };
    case 'walking':
      return { walkers: walkerDistances(maze, elapsedMs, walk), opacity: 1 };
    case 'linger':
      return { walkers: walked, opacity: 1 };
    case 'outro':
      return { walkers: walked, opacity: 1 - ease(t) };
  }
}
