import {
  ANIMATIONS,
  DEFAULT_ANIMATION_ID,
  DEFAULT_REST_DURATIONS_MS,
  DEFAULT_SCHEME_ID,
  DEFAULT_STYLE_ID,
  DEFAULT_WALK,
  SCHEMES,
  STYLES,
  type ChannelListing,
  type MazeSummary,
  type RestDurations,
  type WalkConfig,
} from '@unmazing-live/shared';

/**
 * Everything that varies per channel. A channel's preset is decided by its
 * id and the mazes and colour schemes currently published, and re-derived on every read, so
 * nothing has to persist the choice — changing a preset here, or
 * publishing a maze, changes the channel at its next phase.
 */
export interface ChannelPreset {
  description: string;
  /** The mazes this channel plays, in playlist order. */
  mazes: MazeSummary[];
  /** The path styles, animation styles and colour schemes this channel
   * rotates through, one of each per walk. Path and animation styles are
   * drawn as pairs from one playlist: there are few of each, and two short
   * playlists going round side by side would pair up the same way forever. */
  styleIds: string[];
  animationIds: string[];
  schemeIds: string[];
  /** true: each pass through a playlist is in a fresh random order.
   * false: always in listed order, so a run is repeatable. */
  shuffle: boolean;
  /** How fast the dots go, and how far apart. How many there are is up to
   * the animation style. */
  pace: Omit<WalkConfig, 'dotCount'>;
  restDurationsMs: RestDurations;
  /** true (main only): starts itself and loops forever. false: waits in
   * 'standby' — no alarm scheduled, so an idle channel costs nothing —
   * until POST /channels/:id/start, plays one pass, and returns to
   * standby. A test channel nobody is watching should not run all night. */
  autoStart: boolean;
}

const ALL_STYLE_IDS = STYLES.map((style) => style.id);
const ALL_ANIMATION_IDS = ANIMATIONS.map((animation) => animation.id);
/** What the live channel plays. Gradient joins once the iOS app draws it:
 * until then it would show one dot leaving a single flat colour. */
const LIVE_ANIMATION_IDS = [DEFAULT_ANIMATION_ID];
/** The schemes a channel rotates through when it is not told which are
 * published: the ones every client has built in. */
const BUILT_IN_SCHEME_IDS = SCHEMES.map((scheme) => scheme.id);

/** The real thing: what unmazing.live shows. Always on. */
const main = (mazes: MazeSummary[], schemeIds: string[]): ChannelPreset => ({
  description: 'The live channel: every maze, style and colour scheme, shuffled, forever.',
  mazes,
  styleIds: ALL_STYLE_IDS,
  animationIds: LIVE_ANIMATION_IDS,
  schemeIds,
  shuffle: true,
  pace: DEFAULT_WALK,
  restDurationsMs: DEFAULT_REST_DURATIONS_MS,
  autoStart: true,
});

/** Every maze in a fixed order at roughly 12× pace — a whole pass in a
 * couple of minutes, for watching phase changes and maze hand-offs. */
const debug = (mazes: MazeSummary[], schemeIds: string[]): ChannelPreset => ({
  description: 'Every maze in order, about 12× faster. Starts on request, plays one pass.',
  mazes,
  styleIds: ALL_STYLE_IDS,
  animationIds: ALL_ANIMATION_IDS,
  schemeIds,
  shuffle: false,
  pace: { dotDelayMs: 700, speedTubesPerSec: 168 },
  restDurationsMs: { intro: 1_000, linger: 1_500, outro: 1_000 },
  autoStart: false,
});

const PRESETS_BY_CHANNEL: Record<string, (mazes: MazeSummary[], schemeIds: string[]) => ChannelPreset> = { main, debug };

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
export function presetFor(
  channelId: string,
  catalog: MazeSummary[],
  schemeIds: string[] = BUILT_IN_SCHEME_IDS,
): ChannelPreset | null {
  const named = PRESETS_BY_CHANNEL[channelId];
  // With every scheme unpublished a channel still needs a look.
  if (named) return named(catalog, schemeIds.length > 0 ? schemeIds : [DEFAULT_SCHEME_ID]);
  if (channelId.startsWith(SOLO_PREFIX)) {
    const mazeId = channelId.slice(SOLO_PREFIX.length);
    const maze = catalog.find((entry) => entry.id === mazeId);
    if (!maze) return null;
    return {
      description: `Just ${mazeId}, once, at the live pace.`,
      mazes: [maze],
      styleIds: [DEFAULT_STYLE_ID],
      animationIds: [DEFAULT_ANIMATION_ID],
      schemeIds: [DEFAULT_SCHEME_ID],
      shuffle: false,
      pace: DEFAULT_WALK,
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
export function channelDirectory(catalog: MazeSummary[]): ChannelListing[] {
  const listing = (id: string, preset: ChannelPreset): ChannelListing => ({
    id,
    description: preset.description,
    mazeCount: preset.mazes.length,
    autoStart: preset.autoStart,
  });
  return [
    ...Object.entries(PRESETS_BY_CHANNEL).map(([id, preset]) => listing(id, preset(catalog, BUILT_IN_SCHEME_IDS))),
    ...catalog.map((maze) => listing(`${SOLO_PREFIX}${maze.id}`, presetFor(`${SOLO_PREFIX}${maze.id}`, catalog)!)),
  ];
}
