import { describe, expect, it } from 'vitest';
import worker from './index';
import type { Env } from './channelDurableObject';

// An empty maze store: enough for routes that only list what is published.
const env = {
  DB: { prepare: () => ({ all: async () => ({ results: [] }) }) },
} as unknown as Env;

describe('www redirect', () => {
  it('sends www to the bare domain, keeping path and query', async () => {
    const res = await worker.fetch(new Request('https://www.unmazing.live/a/b?channel=debug'), env);
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://unmazing.live/a/b?channel=debug');
  });

  it('leaves the api host alone', async () => {
    const res = await worker.fetch(new Request('https://api.unmazing.live/channels'), env);
    expect(res.status).toBe(200);
  });
});
