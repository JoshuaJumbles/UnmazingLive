import type { PhaseWindow } from './phase';
import type { WalkConfig } from './walk';

/**
 * The full state of a channel — broadcast over WebSocket on every phase
 * change and returned as-is from the REST snapshot endpoint. This is the
 * entire sync contract: clients derive all rendering (which maze, where
 * each dot is, how faded the maze is) from this object plus their own
 * clock, never from when a message happened to arrive.
 */
export interface ChannelSnapshot extends PhaseWindow {
  channelId: string;

  /** The maze on screen, or null while the channel is in standby. Its
   * geometry is fetched separately (/mazes/<id>.json on the web origin). */
  mazeId: string | null;
  /** The maze after this one, so clients can load it ahead of time. Null
   * when the channel will return to standby once this maze is done. */
  nextMazeId: string | null;

  /** How this channel walks its mazes. Static for the life of a channel;
   * denormalised here so clients need no per-channel knowledge. */
  /** The look of this walk. Clients fall back to their default for an id
   * they do not know (see schemeFor, styleIdFor). */
  styleId: string;
  schemeId: string;
  walk: WalkConfig;

  /** Mazes this channel has begun since it was created, counting this one. */
  walkNumber: number;
}

/**
 * What actually goes over the wire: the stored snapshot plus the server's
 * clock at the moment of sending, which lets a client whose own clock is
 * wrong still place itself correctly within the phase.
 */
export interface ChannelPayload extends ChannelSnapshot {
  sentAt: number; // epoch ms
}

/** One entry of GET /channels: what there is to connect to. */
export interface ChannelListing {
  id: string;
  description: string;
  mazeCount: number;
  /** false: waits in standby until POST /channels/<id>/start. */
  autoStart: boolean;
}
