import { ChannelDurableObject, type Env } from './channelDurableObject';
import { channelDirectory, presetFor } from './presets';

export { ChannelDurableObject };

const CORS = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // www is attached to this worker only to be sent to the bare domain,
    // where the site lives; the site itself is static and can't redirect.
    if (url.hostname.startsWith('www.')) {
      url.hostname = url.hostname.slice(4);
      return Response.redirect(url.toString(), 301);
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { ...CORS, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Max-Age': '86400' },
      });
    }

    // The channel directory: a property of the deployed code, not of any
    // one channel's state, so no Durable Object is woken to serve it.
    if (url.pathname === '/channels' && request.method === 'GET') {
      return Response.json({ channels: channelDirectory() }, { headers: CORS });
    }

    // Each channel is its own Durable Object, addressed by name. Only ids
    // with a preset are routed: reaching an object creates it, and a
    // made-up id must not be able to mint a channel.
    const channelId = url.pathname.match(/^\/channels\/([^/]+)(\/.*)?$/)?.[1];
    if (!channelId || !presetFor(channelId)) {
      return new Response('not found', { status: 404, headers: CORS });
    }
    return env.CHANNEL.get(env.CHANNEL.idFromName(channelId)).fetch(request);
  },
};
