import {
  DEFAULT_REST_DURATIONS_MS,
  DEFAULT_SCHEME_ID,
  DEFAULT_STYLE_ID,
  DEFAULT_WALK,
  MAZES,
  SCHEMES,
  STYLES,
  type ChannelListing,
  type RestDurations,
  type WalkConfig,
} from '@unmazing-live/shared';

/**
 * Everything that varies per channel. A channel's preset is decided by its
 * id alone and re-derived on every read, so nothing has to persist the
 * choice — changing a preset here changes the channel at its next phase.
 */
export interface ChannelPreset {
  description: string;
  /** The mazes this channel plays. */
  mazeIds: string[];
  /** The styles and colour schemes this channel rotates through, one of
   * each per walk. Each is its own playlist beside the mazes, so the three
   * drift against each other and combinations keep changing. */
  styleIds: string[];
  schemeIds: string[];
  /** true: each pass through a playlist is in a fresh random order.
   * false: always in listed order, so a run is repeatable. */
  shuffle: boolean;
  walk: WalkConfig;
  restDurationsMs: RestDurations;
  /** true (main only): starts itself and loops forever. false: waits in
   * 'standby' — no alarm scheduled, so an idle channel costs nothing —
   * until POST /channels/:id/start, plays one pass, and returns to
   * standby. A test channel nobody is watching should not run all night. */
  autoStart: boolean;
}

const ALL_MAZE_IDS = MAZES.map((maze) => maze.id);
const ALL_STYLE_IDS = STYLES.map((style) => style.id);
const ALL_SCHEME_IDS = SCHEMES.map((scheme) => scheme.id);

/** The real thing: what unmazing.live shows. Always on. */
const MAIN_PRESET: ChannelPreset = {
  description: 'The live channel: every maze, style and colour scheme, shuffled, forever.',
  mazeIds: ALL_MAZE_IDS,
  styleIds: ALL_STYLE_IDS,
  schemeIds: ALL_SCHEME_IDS,
  shuffle: true,
  walk: DEFAULT_WALK,
  restDurationsMs: DEFAULT_REST_DURATIONS_MS,
  autoStart: true,
};

/** Every maze in a fixed order at roughly 12× pace — a whole pass in a
 * couple of minutes, for watching phase changes and maze hand-offs. */
const DEBUG_PRESET: ChannelPreset = {
  description: 'Every maze in order, about 12× faster. Starts on request, plays one pass.',
  mazeIds: ALL_MAZE_IDS,
  styleIds: ALL_STYLE_IDS,
  schemeIds: ALL_SCHEME_IDS,
  shuffle: false,
  walk: { dotCount: 3, dotDelayMs: 700, speedTubesPerSec: 168 },
  restDurationsMs: { intro: 1_000, linger: 1_500, outro: 1_000 },
  autoStart: false,
};

const PRESETS_BY_CHANNEL: Record<string, ChannelPreset> = {
  main: MAIN_PRESET,
  debug: DEBUG_PRESET,
};

const SOLO_PREFIX = 'solo-';

/**
 * The preset for a channel id, or null if there is no such channel.
 *
 * Besides the named channels, `solo-<mazeId>` (e.g. solo-maze-73) plays
 * that one maze once at the real pace — for looking closely at a single
 * maze exactly as the live channel would show it.
 *
 * Unknown ids get null rather than a default. Minting a Durable Object is
 * just addressing a name, so a fallback preset would let any typo in a URL
 * create a new channel that runs forever.
 */
export function presetFor(channelId: string): ChannelPreset | null {
  const named = PRESETS_BY_CHANNEL[channelId];
  if (named) return named;
  if (channelId.startsWith(SOLO_PREFIX)) {
    const mazeId = channelId.slice(SOLO_PREFIX.length);
    if (!ALL_MAZE_IDS.includes(mazeId)) return null;
    return {
      description: `Just ${mazeId}, once, at the live pace.`,
      mazeIds: [mazeId],
      styleIds: [DEFAULT_STYLE_ID],
      schemeIds: [DEFAULT_SCHEME_ID],
      shuffle: false,
      walk: DEFAULT_WALK,
      restDurationsMs: DEFAULT_REST_DURATIONS_MS,
      autoStart: false,
    };
  }
  return null;
}

/**
 * What a client can be offered, derived from the presets rather than kept
 * as a second list beside them. Carries no live status: answering that
 * would mean waking every channel's Durable Object to serve a list that is
 * almost always read to pick one name out of.
 */
export function channelDirectory(): ChannelListing[] {
  const listing = (id: string, preset: ChannelPreset): ChannelListing => ({
    id,
    description: preset.description,
    mazeCount: preset.mazeIds.length,
    autoStart: preset.autoStart,
  });
  return [
    ...Object.entries(PRESETS_BY_CHANNEL).map(([id, preset]) => listing(id, preset)),
    ...ALL_MAZE_IDS.map((mazeId) => listing(`${SOLO_PREFIX}${mazeId}`, presetFor(`${SOLO_PREFIX}${mazeId}`)!)),
  ];
}
