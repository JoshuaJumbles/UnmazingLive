import type { ChannelPayload } from '@unmazing-live/shared';
import { API_ORIGIN } from './config';

/** Past a phase's end by this long with no word from the channel means a
 * broadcast was probably missed: ask instead of waiting. */
const OVERDUE_MS = 2_500;
const PING_EVERY_MS = 30_000;

/**
 * A live link to one channel.
 *
 * The channel sends a full snapshot on connect and on every phase change,
 * and nothing in between — so this holds the latest one, and the offset
 * between the server's clock and ours, and the renderer works out
 * everything else from the time. Dropping the socket therefore costs
 * nothing visible: the current phase keeps playing from the clock while
 * this reconnects.
 *
 * Deliberately not React state: the frame loop reads `payload` and `now()`
 * directly. `onChange` fires when either the snapshot or the connection
 * status changes, for the few things that do need to re-render.
 */
export class ChannelConnection {
  payload: ChannelPayload | null = null;
  connected = false;
  /** Set when the channel id doesn't exist — retrying won't help. */
  missing = false;
  onChange: () => void = () => {};

  private readonly base: string;
  private socket: WebSocket | null = null;
  private closed = false;
  private retryDelayMs = 500;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private watchTimer: ReturnType<typeof setInterval> | undefined;
  private lastPingAt = 0;
  private lastRefetchAt = 0;
  /** Server clock minus ours, as of the latest snapshot. */
  private offsetMs = 0;

  constructor(channelId: string) {
    this.base = `${API_ORIGIN}/channels/${encodeURIComponent(channelId)}`;
  }

  /** The time by the channel's clock, which is the one phases are stated in. */
  now(): number {
    return Date.now() + this.offsetMs;
  }

  open(): void {
    this.closed = false;
    this.connect();
    this.watchTimer = setInterval(() => this.watch(), 1_000);
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.retryTimer);
    clearInterval(this.watchTimer);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.socket?.close();
    this.socket = null;
  }

  /** start / stop / skip. Resolves to whether the channel accepted it. */
  async post(action: 'start' | 'stop' | 'skip'): Promise<boolean> {
    try {
      const res = await fetch(`${this.base}/${action}`, { method: 'POST' });
      if (res.ok) this.receive((await res.json()) as ChannelPayload);
      return res.ok;
    } catch {
      return false;
    }
  }

  private connect(): void {
    if (this.closed) return;
    const socket = new WebSocket(`${this.base.replace(/^http/, 'ws')}/ws`);
    this.socket = socket;

    socket.onopen = () => {
      this.connected = true;
      this.retryDelayMs = 500;
      this.lastPingAt = Date.now();
      this.onChange();
    };
    socket.onmessage = (event) => {
      if (event.data === 'pong') return;
      this.receive(JSON.parse(event.data as string) as ChannelPayload);
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.connected = false;
      this.onChange();
      if (this.closed) return;
      this.retryTimer = setTimeout(() => this.connect(), this.retryDelayMs);
      this.retryDelayMs = Math.min(this.retryDelayMs * 2, 8_000);
      // A refused socket looks the same whether the server is down or the
      // channel doesn't exist; the REST route can tell them apart.
      if (!this.payload) void this.refetch();
    };
    socket.onerror = () => socket.close();
  }

  private receive(payload: ChannelPayload): void {
    // A REST answer and a broadcast can cross; never step backwards.
    if (this.payload && payload.sentAt < this.payload.sentAt) return;
    this.payload = payload;
    this.offsetMs = payload.sentAt - Date.now();
    this.missing = false;
    this.onChange();
  }

  private async refetch(): Promise<void> {
    if (Date.now() - this.lastRefetchAt < 2_000) return;
    this.lastRefetchAt = Date.now();
    try {
      const res = await fetch(`${this.base}/snapshot`);
      if (res.ok) {
        this.receive((await res.json()) as ChannelPayload);
      } else if (res.status === 404 && !this.missing) {
        this.missing = true;
        this.onChange();
      }
    } catch {
      // offline or server down; the socket's own retry loop carries on
    }
  }

  private watch(): void {
    const { payload } = this;
    if (payload && payload.phase !== 'standby' && this.now() > payload.phaseEndsAt + OVERDUE_MS) {
      void this.refetch();
    }
    if (this.socket?.readyState === WebSocket.OPEN && Date.now() - this.lastPingAt > PING_EVERY_MS) {
      this.lastPingAt = Date.now();
      this.socket.send('ping'); // answered at the edge without waking the channel
    }
  }

  private onVisibility = (): void => {
    // Timers are throttled while hidden, so a phase may have changed
    // unnoticed: check as soon as the tab is looked at again.
    if (document.visibilityState === 'visible') void this.refetch();
  };
}
