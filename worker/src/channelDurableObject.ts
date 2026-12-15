import type { ChannelPayload, ChannelSnapshot } from '@unmazing-live/shared';
import { isAdmin as carriesAdminToken } from './admin';
import { loadCatalog } from './catalog';
import { loadSchemes } from './schemes';
import { advance, createChannel, start, stop, type ChannelState } from './channel';
import { presetFor, type ChannelPreset } from './presets';

export interface Env {
  CHANNEL: DurableObjectNamespace;
  /** The mazes: see catalog.ts and migrations/. */
  DB: D1Database;
  /** Gates the destructive routes. Unset means they are disabled outright. */
  ADMIN_TOKEN?: string;
}

const STATE_KEY = 'state';

// Read-only routes are open to any origin, and never cached: a snapshot is
// only true for the phase it describes.
/** How far past its end a phase may be before its alarm counts as lost. */
const LOST_ALARM_MS = 5_000;
const READ_HEADERS = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };

/** Uniform integer in [0, n) from the platform's CSPRNG. */
function randomBelow(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n; // reject the biased tail
  const buffer = new Uint32Array(1);
  do crypto.getRandomValues(buffer);
  while (buffer[0] >= limit);
  return buffer[0] % n;
}

/**
 * The authoritative clock for one channel. Owns the phase window (via
 * alarm()), which maze is showing and which come next, and the WebSocket
 * fan-out to every viewer. What the phases *are* and how one leads to the
 * next lives in channel.ts as pure functions; this class is only storage,
 * timing and sockets.
 *
 * Clients never receive "do this now" events — every broadcast is a full
 * snapshot with absolute timestamps, so any viewer, new or reconnecting,
 * renders in sync from that plus their own clock.
 *
 * A walking channel wakes about four times per maze, minutes apart, and a
 * channel in standby schedules nothing at all.
 */
export class ChannelDurableObject implements DurableObject {
  private state: DurableObjectState;
  private env: Env;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
    // Lets clients keep a connection warm without waking a hibernating
    // object: the edge answers this exact message itself.
    this.state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const [, channelId, route = ''] = url.pathname.match(/^\/channels\/([^/]+)(\/[^/]*)?$/) ?? [];
    const preset = channelId ? await this.presetFor(channelId) : null;
    if (!channelId || !preset) return new Response('no such channel', { status: 404 });

    const current = await this.load(channelId, preset);
    const post = request.method === 'POST';
    // A channel that is meant to run forever can only be interrupted by an
    // admin; a test channel is anyone's to start, stop and skip.
    const admin = this.isAdmin(url) || carriesAdminToken(request, this.env);
    const mayInterrupt = !preset.autoStart || admin;

    if (route === '/ws') return this.acceptSocket(request, current);

    if (route === '/snapshot' && request.method === 'GET') return this.respond(current);

    if (route === '/start' && post) {
      return this.respond(await this.commit(start(current, preset, Date.now(), randomBelow)));
    }

    if (route === '/stop' && post) {
      if (!mayInterrupt) return new Response('unauthorized', { status: 401, headers: READ_HEADERS });
      return this.respond(await this.commit(stop(current, Date.now())));
    }

    if (route === '/skip' && post) {
      // Ends the current phase now instead of waiting for its alarm.
      if (!mayInterrupt) return new Response('unauthorized', { status: 401, headers: READ_HEADERS });
      return this.respond(await this.commit(advance(current, preset, Date.now(), randomBelow)));
    }

    if (route === '/reset' && post) {
      // Wipes the channel and bootstraps it fresh — for recovering one that
      // is wedged, or a deliberate clean slate.
      if (!admin) return new Response('unauthorized', { status: 401, headers: READ_HEADERS });
      await this.state.storage.deleteAlarm();
      await this.state.storage.deleteAll();
      return this.respond(await this.load(channelId, preset));
    }

    return new Response('not found', { status: 404 });
  }

  /** Fires when the current phase's phaseEndsAt is reached. */
  async alarm(): Promise<void> {
    const stored = await this.state.storage.get<ChannelState>(STATE_KEY);
    if (!stored) return;
    const preset = await this.presetFor(stored.snapshot.channelId);
    // The channel's preset is gone (a solo channel whose maze was
    // unpublished, say): let it go quiet.
    if (!preset) return;
    await this.commit(advance(stored, preset, Date.now(), randomBelow));
  }

  // Viewers only listen. Anything they send beyond the auto-answered ping
  // is ignored, and a closing socket needs nothing from us.
  webSocketMessage(): void {}

  webSocketClose(ws: WebSocket, code: number): void {
    try {
      // 1005/1006 mean "no code": reserved, and not legal to send back.
      ws.close(code === 1005 || code === 1006 ? 1000 : code);
    } catch {
      // already closed
    }
  }

  /** The channel's preset as of what is published right now. */
  private async presetFor(channelId: string): Promise<ChannelPreset | null> {
    const [mazes, schemes] = await Promise.all([loadCatalog(this.env.DB), loadSchemes(this.env.DB)]);
    return presetFor(channelId, mazes, schemes.map((scheme) => scheme.id));
  }

  private isAdmin(url: URL): boolean {
    return Boolean(this.env.ADMIN_TOKEN) && url.searchParams.get('token') === this.env.ADMIN_TOKEN;
  }

  /** The stored channel, bootstrapping it on first contact. */
  private async load(channelId: string, preset: ChannelPreset): Promise<ChannelState> {
    const stored = await this.state.storage.get<ChannelState>(STATE_KEY);
    if (!stored) return this.commit(createChannel(channelId, preset, Date.now(), randomBelow));
    // An always-on channel that ran out of mazes picks up again as soon as
    // one is published and somebody looks.
    if (preset.autoStart && stored.snapshot.phase === 'standby' && preset.mazes.length > 0) {
      return this.commit(start(stored, preset, Date.now(), randomBelow));
    }
    // A phase that is over with no alarm pending means the alarm was lost:
    // the runtime gives up on one that keeps failing (while the database
    // is unreachable, say). Move on now rather than stay frozen.
    const { phase, phaseEndsAt } = stored.snapshot;
    if (phase !== 'standby' && phaseEndsAt < Date.now() - LOST_ALARM_MS && (await this.state.storage.getAlarm()) === null) {
      return this.commit(advance(stored, preset, Date.now(), randomBelow));
    }
    return stored;
  }

  /** Persists a new state, schedules its end, and tells everyone. */
  private async commit(next: ChannelState): Promise<ChannelState> {
    await this.state.storage.put(STATE_KEY, next);
    // The whole point of standby: no alarm means the object does nothing,
    // and costs nothing, until a real request arrives.
    if (next.snapshot.phase === 'standby') {
      await this.state.storage.deleteAlarm();
    } else {
      await this.state.storage.setAlarm(next.snapshot.phaseEndsAt);
    }
    this.broadcast(next.snapshot);
    return next;
  }

  /** The wire form — see ChannelPayload. Every route out goes through here. */
  private payloadFor(snapshot: ChannelSnapshot): ChannelPayload {
    return { ...snapshot, sentAt: Date.now() };
  }

  private respond(state: ChannelState): Response {
    return Response.json(this.payloadFor(state.snapshot), { headers: READ_HEADERS });
  }

  private acceptSocket(request: Request, current: ChannelState): Response {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('expected websocket', { status: 426 });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    // Hibernatable API: the object can leave memory between phases while
    // sockets stay attached at the edge. Never keep sockets in a field —
    // always read them back from state.getWebSockets().
    this.state.acceptWebSocket(server);
    server.send(JSON.stringify(this.payloadFor(current.snapshot)));
    return new Response(null, { status: 101, webSocket: client });
  }

  private broadcast(snapshot: ChannelSnapshot): void {
    const payload = JSON.stringify(this.payloadFor(snapshot));
    for (const ws of this.state.getWebSockets()) {
      try {
        ws.send(payload);
      } catch {
        // socket already gone; the runtime reaps these on its own
      }
    }
  }
}
