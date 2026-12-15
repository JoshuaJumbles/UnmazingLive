const params = new URLSearchParams(window.location.search);

/** The channel worker. Defaults to `wrangler dev`; production builds set
 * VITE_API_ORIGIN (see .env.production). */
export const API_ORIGIN: string = import.meta.env.VITE_API_ORIGIN ?? 'http://localhost:8789';

// Defaults to the real channel; ?channel=debug (or any other id) targets a
// different one. Every channel is an independently addressed Durable
// Object, so this is the entire mechanism — see worker/src/presets.ts.
export const CHANNEL_ID = params.get('channel') ?? 'main';

/** The admin tool: on admin.unmazing.live, or ?admin anywhere else. */
export const ADMIN = window.location.hostname.startsWith('admin.') || params.has('admin');
/** ?local plays from this tab's own clock with no server at all. */
export const LOCAL = params.has('local');
/** ?debug adds a readout and controls. */
export const DEBUG = params.has('debug');
