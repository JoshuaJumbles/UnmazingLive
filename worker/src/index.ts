// Placeholder until the channel Durable Object lands. Ports 8789/9231 are
// deliberately one above TotalTossupLive's (8788/9230) so both projects'
// dev servers can run side by side.
export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/channels' && request.method === 'GET') {
      return Response.json(
        { channels: [] },
        { headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } },
      );
    }
    return new Response('not found', { status: 404 });
  },
};
