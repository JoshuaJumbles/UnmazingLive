import { animationFor, DEFAULT_WALK, walkIn, type MazeSummary, type WalkConfig, type WalkPhase } from '@unmazing-live/shared';
import { look } from './look';
import { phaseDurationMs } from '../render/scene';

const SEQUENCE: WalkPhase[] = ['intro', 'walking', 'linger', 'outro'];

function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Plays the maze sequence from a local clock — a stand-in for the live
 * channel, with the same shape of answer (which maze, which phase, how far
 * in), so swapping in the server later changes the source and nothing else.
 */
export class LocalPlayer {
  playing = true;
  rate = 1;
  /** Milliseconds into the current maze's whole sequence. */
  timeMs = 0;
  private playlist: MazeSummary[];
  private readonly mazes: MazeSummary[];
  private index = 0;
  private pinned: MazeSummary | null;

  /** `pinned`, if given, is replayed forever instead of the shuffled playlist. */
  constructor(mazes: MazeSummary[], pinned: MazeSummary | null = null) {
    this.mazes = mazes;
    this.pinned = pinned;
    this.playlist = pinned ? [pinned] : shuffled(mazes);
  }

  get maze(): MazeSummary {
    return this.playlist[this.index];
  }

  /** How the maze is walked, in whichever animation style is picked. */
  get walk(): WalkConfig {
    return walkIn(animationFor(look.animation), DEFAULT_WALK);
  }

  get totalMs(): number {
    return SEQUENCE.reduce((sum, phase) => sum + phaseDurationMs(this.maze, phase, this.walk), 0);
  }

  /** Which phase `timeMs` falls in, and how far into it. */
  get position(): { phase: WalkPhase; elapsedMs: number } {
    let remaining = this.timeMs;
    for (const phase of SEQUENCE) {
      const duration = phaseDurationMs(this.maze, phase, this.walk);
      if (remaining < duration) return { phase, elapsedMs: remaining };
      remaining -= duration;
    }
    return { phase: 'outro', elapsedMs: phaseDurationMs(this.maze, 'outro', this.walk) };
  }

  pin(maze: MazeSummary | null): void {
    this.pinned = maze;
    this.playlist = maze ? [maze] : shuffled(this.mazes);
    this.index = 0;
    this.timeMs = 0;
  }

  /** Advances the clock; returns true when it moved on to another maze. */
  tick(deltaMs: number): boolean {
    if (!this.playing) return false;
    this.timeMs += deltaMs * this.rate;
    if (this.timeMs < this.totalMs) return false;
    this.timeMs = 0;
    this.index++;
    if (this.index >= this.playlist.length) {
      // End of the playlist: reshuffle and start over, forever.
      if (!this.pinned) this.playlist = shuffled(this.mazes);
      this.index = 0;
    }
    return true;
  }
}
