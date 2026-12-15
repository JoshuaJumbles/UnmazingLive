import { handleAdmin } from './admin';
import { loadCatalog, loadRecord } from './catalog';
import { ChannelDurableObject, type Env } from './channelDurableObject';
import { channelDirectory, presetFor } from './presets';
import { loadSchemes } from './schemes';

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
        headers: {
          ...CORS,
          'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    if (url.pathname.startsWith('/admin/')) return handleAdmin(request, env, url);

    // The channel directory: a property of the code and the published
    // mazes, not of any one channel's state, so no Durable Object is woken
    // to serve it.
    if (url.pathname === '/channels' && request.method === 'GET') {
      return Response.json({ channels: channelDirectory(await loadCatalog(env.DB)) }, { headers: CORS });
    }

    // The published mazes: the list, then one full record at a time.
    if (url.pathname === '/mazes' && request.method === 'GET') {
      return Response.json({ mazes: await loadCatalog(env.DB) }, { headers: CORS });
    }
    // The published colour schemes, colours and all: small, and read by
    // every viewer, so browsers and the edge may keep it for a moment.
    if (url.pathname === '/schemes' && request.method === 'GET') {
      return Response.json(
        { schemes: await loadSchemes(env.DB) },
        { headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=30' } },
      );
    }
    const mazeId = url.pathname.match(/^\/mazes\/([^/]+?)(\.json)?$/)?.[1];
    if (mazeId && request.method === 'GET') {
      const record = await loadRecord(env.DB, mazeId);
      if (!record) return new Response('not found', { status: 404, headers: CORS });
      return new Response(record, {
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
          // A record can be replaced, but rarely: let browsers keep it a while.
          'Cache-Control': 'public, max-age=300',
        },
      });
    }

    // Each channel is its own Durable Object, addressed by name. Only ids
    // with a preset are routed: reaching an object creates it, and a
    // made-up id must not be able to mint a channel.
    const channelId = url.pathname.match(/^\/channels\/([^/]+)(\/.*)?$/)?.[1];
    if (!channelId || !presetFor(channelId, await loadCatalog(env.DB))) {
      return new Response('not found', { status: 404, headers: CORS });
    }
    return env.CHANNEL.get(env.CHANNEL.idFromName(channelId)).fetch(request);
  },
};
