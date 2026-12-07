import { describe, expect, it } from 'vitest';
import { DEFAULT_WALK, MAZES, walkDurationMs } from '@unmazing-live/shared';
import { advance, buildPass, createChannel, start, stop, type ChannelState } from './channel';
import { channelDirectory, presetFor, type ChannelPreset } from './presets';

const main = presetFor('main')!;
const debug = presetFor('debug')!;
const ids = MAZES.map((maze) => maze.id);

/** Deterministic stand-in for the CSPRNG. */
function seeded(seed = 1) {
  let x = seed;
  return (n: number) => {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    return x % n;
  };
}

/** Runs the alarm loop until `mazes` mazes have finished, or standby. */
function play(state: ChannelState, preset: ChannelPreset, mazes: number, random = seeded()) {
  const shown: string[] = [];
  let now = state.snapshot.phaseEndsAt;
  while (shown.length < mazes && state.snapshot.phase !== 'standby') {
    if (state.snapshot.phase === 'outro') shown.push(state.snapshot.mazeId!);
    state = advance(state, preset, now, random);
    now = state.snapshot.phaseEndsAt;
  }
  return { state, shown };
}

describe('presets', () => {
  it('knows main, debug and one solo channel per maze, and nothing else', () => {
    expect(presetFor('main')?.autoStart).toBe(true);
    expect(presetFor('debug')?.autoStart).toBe(false);
    expect(presetFor(`solo-${ids[0]}`)?.mazeIds).toEqual([ids[0]]);
    expect(presetFor('solo-nope')).toBeNull();
    expect(presetFor('mian')).toBeNull();
    expect(channelDirectory().map((c) => c.id)).toEqual(['main', 'debug', ...ids.map((id) => `solo-${id}`)]);
  });

  it('only one channel starts itself', () => {
    expect(channelDirectory().filter((c) => c.autoStart).map((c) => c.id)).toEqual(['main']);
  });
});

describe('buildPass', () => {
  it('plays every maze exactly once per pass', () => {
    expect([...buildPass(main, seeded(7))].sort()).toEqual([...ids].sort());
  });

  it('keeps the listed order when not shuffling', () => {
    expect(buildPass(debug, seeded(7))).toEqual(ids);
  });

  it('never opens a new pass with the maze just shown', () => {
    for (let seed = 1; seed <= 200; seed++) {
      for (const last of ids) expect(buildPass(main, seeded(seed), last)[0]).not.toBe(last);
    }
  });
});

describe('channel', () => {
  it('main starts itself on creation', () => {
    const { snapshot } = createChannel('main', main, 1_000, seeded());
    expect(snapshot.phase).toBe('intro');
    expect(snapshot.phaseStartedAt).toBe(1_000);
    expect(snapshot.phaseEndsAt).toBe(1_000 + main.restDurationsMs.intro);
    expect(ids).toContain(snapshot.mazeId);
    expect(snapshot.walkNumber).toBe(1);
  });

  it('walks intro → walking → linger → outro → next maze', () => {
    let state = createChannel('main', main, 0, seeded());
    const first = state.snapshot.mazeId!;
    const maze = MAZES.find((m) => m.id === first)!;
    const phases = [state.snapshot.phase];
    for (let i = 0; i < 4; i++) {
      state = advance(state, main, state.snapshot.phaseEndsAt, seeded());
      phases.push(state.snapshot.phase);
      if (state.snapshot.phase === 'walking') {
        expect(state.snapshot.phaseEndsAt - state.snapshot.phaseStartedAt).toBe(walkDurationMs(maze, DEFAULT_WALK));
      }
    }
    expect(phases).toEqual(['intro', 'walking', 'linger', 'outro', 'intro']);
    expect(state.snapshot.mazeId).not.toBe(first);
    expect(state.snapshot.walkNumber).toBe(2);
  });

  it('main loops forever: every pass covers every maze, no immediate repeats', () => {
    const { state, shown } = play(createChannel('main', main, 0, seeded(3)), main, ids.length * 5, seeded(3));
    expect(state.snapshot.phase).not.toBe('standby');
    for (let pass = 0; pass < 5; pass++) {
      expect(shown.slice(pass * ids.length, (pass + 1) * ids.length).sort()).toEqual([...ids].sort());
    }
    for (let i = 1; i < shown.length; i++) expect(shown[i]).not.toBe(shown[i - 1]);
  });

  it('always announces the maze that actually comes next', () => {
    let state = createChannel('main', main, 0, seeded(5));
    const random = seeded(5);
    for (let i = 0; i < ids.length * 3; i++) {
      const promised = state.snapshot.nextMazeId;
      expect(promised).not.toBeNull();
      while (state.snapshot.phase !== 'outro') state = advance(state, main, state.snapshot.phaseEndsAt, random);
      state = advance(state, main, state.snapshot.phaseEndsAt, random);
      expect(state.snapshot.mazeId).toBe(promised);
    }
  });

  it('debug waits in standby, plays one ordered pass, and returns to standby', () => {
    const idle = createChannel('debug', debug, 0, seeded());
    expect(idle.snapshot.phase).toBe('standby');
    expect(idle.snapshot.mazeId).toBeNull();
    // An alarm that somehow fires in standby changes nothing.
    expect(advance(idle, debug, 5, seeded())).toBe(idle);

    const started = start(idle, debug, 10, seeded());
    expect(started.snapshot.phase).toBe('intro');
    expect(started.snapshot.mazeId).toBe(ids[0]);
    expect(started.snapshot.walk).toEqual(debug.walk);

    const { state, shown } = play(started, debug, 999);
    expect(shown).toEqual(ids);
    expect(state.snapshot.phase).toBe('standby');
    expect(state.snapshot.mazeId).toBeNull();
    expect(state.snapshot.walkNumber).toBe(ids.length);
  });

  it('the last maze of a one-pass channel announces no successor', () => {
    const solo = presetFor(`solo-${ids[2]}`)!;
    const started = start(createChannel('solo', solo, 0, seeded()), solo, 0, seeded());
    expect(started.snapshot.mazeId).toBe(ids[2]);
    expect(started.snapshot.nextMazeId).toBeNull();
  });

  it('start is a no-op while playing; stop returns to standby from anywhere', () => {
    const playing = createChannel('main', main, 0, seeded());
    expect(start(playing, main, 50, seeded())).toBe(playing);
    const stopped = stop(playing, 60);
    expect(stopped.snapshot.phase).toBe('standby');
    expect(stopped.queue).toEqual([]);
    expect(start(stopped, main, 70, seeded()).snapshot.phase).toBe('intro');
  });

  it('skips queued mazes that no longer exist', () => {
    const state = createChannel('main', main, 0, seeded());
    const stale: ChannelState = {
      snapshot: { ...state.snapshot, phase: 'outro' },
      queue: ['maze-removed', ids[4], 'maze-also-removed'],
    };
    expect(advance(stale, main, 100, seeded()).snapshot.mazeId).toBe(ids[4]);
  });
});
