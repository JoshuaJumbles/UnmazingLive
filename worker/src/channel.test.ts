import { describe, expect, it } from 'vitest';
import { DEFAULT_WALK, walkDurationMs, type MazeSummary } from '@unmazing-live/shared';
import { advance, buildPass, createChannel, start, stop, type ChannelState } from './channel';
import { channelDirectory, presetFor as presetWith, type ChannelPreset } from './presets';

/** A stand-in for the published mazes: only their summaries matter here. */
const MAZES: MazeSummary[] = Array.from({ length: 10 }, (_, i) => ({
  id: `maze-${i + 1}`,
  title: `Maze ${i + 1}`,
  width: 1000,
  height: 1400,
  tubeWidth: 10,
  length: 5_000 + i * 700,
  closed: i % 2 === 0,
}));
const presetFor = (channelId: string) => presetWith(channelId, MAZES);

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
    expect(presetFor(`solo-${ids[0]}`)?.mazes.map((maze) => maze.id)).toEqual([ids[0]]);
    expect(presetFor('solo-nope')).toBeNull();
    expect(presetFor('mian')).toBeNull();
    expect(channelDirectory(MAZES).map((c) => c.id)).toEqual(['main', 'debug', ...ids.map((id) => `solo-${id}`)]);
  });

  it('only one channel starts itself', () => {
    expect(channelDirectory(MAZES).filter((c) => c.autoStart).map((c) => c.id)).toEqual(['main']);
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
    expect(started.snapshot.walk).toEqual({ ...debug.pace, dotCount: 3 });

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

describe('looks', () => {
  /** Plays `walks` walks and returns each one's [style, scheme]. */
  function looks(state: ChannelState, preset: ChannelPreset, walks: number, random = seeded()) {
    const seen: [string, string][] = [];
    let now = state.snapshot.phaseEndsAt;
    while (seen.length < walks && state.snapshot.phase !== 'standby') {
      if (state.snapshot.phase === 'outro') seen.push([state.snapshot.styleId, state.snapshot.schemeId]);
      state = advance(state, preset, now, random);
      now = state.snapshot.phaseEndsAt;
    }
    return seen;
  }

  it('gives every walk a style and scheme the channel plays', () => {
    for (const [style, scheme] of looks(createChannel('main', main, 0, seeded(3)), main, 40, seeded(3))) {
      expect(main.styleIds).toContain(style);
      expect(main.schemeIds).toContain(scheme);
    }
  });

  it('goes round each playlist on its own, so combinations drift', () => {
    const seen = looks(start(createChannel('debug', debug, 0, seeded()), debug, 0, seeded()), debug, ids.length);
    expect(seen.map(([style]) => style)).toEqual(ids.map((_, i) => debug.styleIds[i % debug.styleIds.length]));
    expect(seen.map(([, scheme]) => scheme)).toEqual(ids.map((_, i) => debug.schemeIds[i % debug.schemeIds.length]));
    expect(new Set(seen.map((pair) => pair.join('+'))).size).toBe(debug.styleIds.length * debug.schemeIds.length);
  });

  it('uses every scheme once per pass and never repeats one back to back', () => {
    const schemes = looks(createChannel('main', main, 0, seeded(5)), main, 30, seeded(5)).map(([, scheme]) => scheme);
    const n = main.schemeIds.length;
    for (let i = 0; i + n <= schemes.length; i += n) expect(new Set(schemes.slice(i, i + n)).size).toBe(n);
    for (let i = 1; i < schemes.length; i++) expect(schemes[i]).not.toBe(schemes[i - 1]);
  });

  it('starts a test channel the same way every run', () => {
    const first = start(createChannel('debug', debug, 0, seeded()), debug, 0, seeded());
    const again = start(stop(advance(first, debug, 1, seeded()), 2), debug, 3, seeded());
    expect([again.snapshot.styleId, again.snapshot.schemeId]).toEqual([first.snapshot.styleId, first.snapshot.schemeId]);
  });

  it('carries on from state saved before looks existed', () => {
    const old = createChannel('main', main, 0, seeded());
    delete old.pairQueue;
    delete old.schemeQueue;
    delete (old.snapshot as Partial<typeof old.snapshot>).styleId;
    delete (old.snapshot as Partial<typeof old.snapshot>).schemeId;
    delete (old.snapshot as Partial<typeof old.snapshot>).animationId;
    const [[style, scheme]] = looks(play(old, main, 1).state, main, 1);
    expect(main.styleIds).toContain(style);
    expect(main.schemeIds).toContain(scheme);
  });

  it('carries on from state saved before animation styles existed', () => {
    const { pairQueue: _, ...old } = createChannel('main', main, 0, seeded());
    delete (old.snapshot as Partial<typeof old.snapshot>).animationId;
    const saved = { ...old, styleQueue: ['neon'] } as ChannelState;
    const { snapshot, ...rest } = play(saved, main, 1).state;
    expect(main.animationIds).toContain(snapshot.animationId);
    expect(rest).not.toHaveProperty('styleQueue');
  });

  it('pairs every path style with every animation style, equally often', () => {
    // Two of each: the case where separate playlists would lock together.
    for (const channel of [main, debug]) {
      const preset = { ...channel, styleIds: ['tube', 'neon'], animationIds: ['layered', 'other'], autoStart: true };
      let state = createChannel('x', preset, 0, seeded(9));
      const random = seeded(9);
      const count = new Map<string, number>();
      let previous = '';
      for (let i = 0; i < 400; i++) {
        const pair = `${state.snapshot.styleId}+${state.snapshot.animationId}`;
        expect(pair).not.toBe(previous);
        previous = pair;
        count.set(pair, (count.get(pair) ?? 0) + 1);
        for (let phase = 0; phase < 4; phase++) state = advance(state, preset, state.snapshot.phaseEndsAt, random);
      }
      expect([...count.values()]).toEqual([100, 100, 100, 100]);
    }
  });

  it.each([['debug', debug], ['main', main]])('%s gives gradient walks one dot and layered walks three', (id, preset) => {
    const random = seeded();
    let state = start(createChannel(id, preset, 0, random), preset, 0, random);
    const dots = new Map<string, number>();
    // Debug stops after its one pass; main would go on forever.
    for (let phase = 0; phase < 4 * MAZES.length && state.snapshot.phase !== 'standby'; phase++) {
      const { snapshot } = state;
      dots.set(snapshot.animationId, snapshot.walk.dotCount);
      if (snapshot.phase === 'walking') {
        const maze = MAZES.find(({ id }) => id === snapshot.mazeId)!;
        expect(snapshot.phaseEndsAt - snapshot.phaseStartedAt).toBe(walkDurationMs(maze, snapshot.walk));
      }
      state = advance(state, preset, snapshot.phaseEndsAt, random);
    }
    expect(Object.fromEntries(dots)).toEqual({ layered: 3, gradient: 1 });
  });

  it('plays solo channels in the default look', () => {
    const solo = presetFor(`solo-${ids[0]}`)!;
    const state = start(createChannel(`solo-${ids[0]}`, solo, 0, seeded()), solo, 0, seeded());
    expect([state.snapshot.styleId, state.snapshot.animationId, state.snapshot.schemeId]).toEqual(['tube', 'layered', 'classic']);
  });
});

describe('a changing catalogue', () => {
  it('waits in standby when nothing is published, and starts once something is', () => {
    const empty = presetWith('main', [])!;
    const idle = createChannel('main', empty, 0, seeded());
    expect(idle.snapshot.phase).toBe('standby');
    expect(start(idle, main, 1, seeded()).snapshot.phase).toBe('intro');
  });

  it('goes quiet when the last maze is unpublished mid-run', () => {
    const playing = createChannel('main', main, 0, seeded());
    const { state } = play(playing, presetWith('main', [])!, 1);
    expect(state.snapshot.phase).toBe('standby');
  });

  it('drops an unpublished maze from the queue and plays a new one next pass', () => {
    const playing = createChannel('main', main, 0, seeded());
    const gone = playing.queue[0];
    const added: MazeSummary = { ...MAZES[0], id: 'maze-new' };
    const next = presetWith('main', [...MAZES.filter((maze) => maze.id !== gone), added])!;
    const { shown } = play(playing, next, MAZES.length * 2);
    expect(shown).not.toContain(gone);
    expect(shown).toContain('maze-new');
  });
});
