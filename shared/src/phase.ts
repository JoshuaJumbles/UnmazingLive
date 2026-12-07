/**
 * The channel's phase enum. Exactly one is active at a time, driven by the
 * Durable Object's alarm loop. Clients never receive "do this now" events —
 * only a phase plus absolute start/end timestamps — so any viewer (new or
 * reconnecting) computes "how far into this phase are we" locally and
 * renders in sync with everyone else.
 */
export type WalkPhase =
  | 'standby' // waiting for a person to start the channel — no alarm scheduled, zero ongoing cost
  | 'intro' // the unworked maze fades in and rests
  | 'walking' // the dots travel the path
  | 'linger' // the finished maze holds
  | 'outro'; // the maze fades into the background

export interface PhaseWindow {
  phase: WalkPhase;
  phaseStartedAt: number; // epoch ms
  phaseEndsAt: number; // epoch ms
}
