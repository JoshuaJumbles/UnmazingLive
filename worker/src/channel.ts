import { DEFAULT_SCHEME_ID, DEFAULT_STYLE_ID, walkDurationMs, type ChannelSnapshot, type WalkPhase } from '@unmazing-live/shared';
import type { ChannelPreset } from './presets';

/**
 * The channel's rules, as pure functions: given where a channel is and
 * what time it is, where it goes next. No storage, no sockets, no clock of
 * its own — the Durable Object supplies those — so every transition can be
 * tested by calling a function.
 */

/** Everything a channel persists. */
export interface ChannelState {
  snapshot: ChannelSnapshot;
  /** Maze ids still to play after the current one, in order. */
  queue: string[];
  /** Styles and colour schemes still to come, each its own playlist.
   * Absent on state saved before looks existed. */
  styleQueue?: string[];
  schemeQueue?: string[];
}

/** Returns an integer in [0, n). */
export type RandomBelow = (n: number) => number;

/** One pass through the preset's mazes, in the order they will play.
 * `avoidFirst` keeps a reshuffle from opening with the maze just shown. */
export function buildPass(preset: ChannelPreset, random: RandomBelow, avoidFirst: string | null = null): string[] {
  return orderPass(preset.mazes.map((maze) => maze.id), preset.shuffle, random, avoidFirst);
}

function orderPass(ids: string[], shuffle: boolean, random: RandomBelow, avoidFirst: string | null): string[] {
  const pass = [...ids];
  if (!shuffle) return pass;
  for (let i = pass.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [pass[i], pass[j]] = [pass[j], pass[i]];
  }
  if (pass.length > 1 && pass[0] === avoidFirst) {
    const swap = 1 + random(pass.length - 1);
    [pass[0], pass[swap]] = [pass[swap], pass[0]];
  }
  return pass;
}

function window(phase: WalkPhase, now: number, durationMs: number) {
  return { phase, phaseStartedAt: now, phaseEndsAt: now + durationMs };
}

function standby(state: ChannelState, now: number): ChannelState {
  // The look playlists go too, so a test channel's next run starts the same way.
  return {
    queue: [],
    snapshot: { ...state.snapshot, ...window('standby', now, 0), mazeId: null, nextMazeId: null },
  };
}

/** Takes the next entry of a look playlist, starting a new pass when it
 * runs out. Unlike mazes, a look playlist never ends: it just goes round. */
function nextLook(
  queue: string[] | undefined,
  ids: string[],
  shuffle: boolean,
  random: RandomBelow,
  last: string | undefined,
  fallback: string,
): [string, string[]] {
  // A deploy can remove a look that an older deploy already queued.
  let rest = (queue ?? []).filter((id) => ids.includes(id));
  if (rest.length === 0) rest = orderPass(ids, shuffle, random, last ?? null);
  const [id = fallback, ...remaining] = rest;
  return [id, remaining];
}

/** Puts the next maze on screen, or returns to standby if there is none. */
function beginNextMaze(state: ChannelState, preset: ChannelPreset, now: number, random: RandomBelow): ChannelState {
  // A maze can be unpublished after it was queued.
  let queue = state.queue.filter((id) => preset.mazes.some((maze) => maze.id === id));
  if (queue.length === 0) {
    if (!preset.autoStart) return standby(state, now);
    queue = buildPass(preset, random, state.snapshot.mazeId);
    // Nothing is published: wait, rather than spin on an empty playlist.
    if (queue.length === 0) return standby(state, now);
  }

  const [mazeId, ...rest] = queue;
  // Looping channels always know what comes next, so clients can preload
  // it even across the seam between two passes.
  if (rest.length === 0 && preset.autoStart) rest.push(...buildPass(preset, random, mazeId));

  const { shuffle } = preset;
  const [styleId, styleQueue] = nextLook(state.styleQueue, preset.styleIds, shuffle, random, state.snapshot.styleId, DEFAULT_STYLE_ID);
  const [schemeId, schemeQueue] = nextLook(state.schemeQueue, preset.schemeIds, shuffle, random, state.snapshot.schemeId, DEFAULT_SCHEME_ID);

  return {
    queue: rest,
    styleQueue,
    schemeQueue,
    snapshot: {
      ...state.snapshot,
      ...window('intro', now, preset.restDurationsMs.intro),
      mazeId,
      styleId,
      schemeId,
      nextMazeId: rest[0] ?? null,
      walk: preset.walk,
      walkNumber: state.snapshot.walkNumber + 1,
    },
  };
}

/** A brand-new channel: playing if it starts itself, otherwise in standby. */
export function createChannel(channelId: string, preset: ChannelPreset, now: number, random: RandomBelow): ChannelState {
  const idle: ChannelState = {
    queue: [],
    snapshot: {
      channelId,
      ...window('standby', now, 0),
      mazeId: null,
      nextMazeId: null,
      styleId: DEFAULT_STYLE_ID,
      schemeId: DEFAULT_SCHEME_ID,
      walk: preset.walk,
      walkNumber: 0,
    },
  };
  return preset.autoStart ? beginNextMaze(idle, preset, now, random) : idle;
}

/** Starts a channel that is in standby. No-op for one already playing. */
export function start(state: ChannelState, preset: ChannelPreset, now: number, random: RandomBelow): ChannelState {
  if (state.snapshot.phase !== 'standby') return state;
  return beginNextMaze({ ...state, queue: buildPass(preset, random) }, preset, now, random);
}

/** Sends a channel back to standby, abandoning whatever it was showing. */
export function stop(state: ChannelState, now: number): ChannelState {
  return standby(state, now);
}

/** Moves on from the current phase — what the alarm does when it ends. */
export function advance(state: ChannelState, preset: ChannelPreset, now: number, random: RandomBelow): ChannelState {
  const { snapshot } = state;
  switch (snapshot.phase) {
    case 'standby':
      return state;
    case 'intro': {
      const maze = preset.mazes.find((entry) => entry.id === snapshot.mazeId);
      // The maze was unpublished mid-intro: skip it.
      if (!maze) return beginNextMaze(state, preset, now, random);
      return { ...state, snapshot: { ...snapshot, ...window('walking', now, walkDurationMs(maze, preset.walk)) } };
    }
    case 'walking':
      return { ...state, snapshot: { ...snapshot, ...window('linger', now, preset.restDurationsMs.linger) } };
    case 'linger':
      return { ...state, snapshot: { ...snapshot, ...window('outro', now, preset.restDurationsMs.outro) } };
    case 'outro':
      return beginNextMaze(state, preset, now, random);
  }
}
