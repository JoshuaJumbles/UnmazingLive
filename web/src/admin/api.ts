import type { ChannelPayload, ColorScheme, Maze, MazeSummary } from '@unmazing-live/shared'
import { API_ORIGIN } from '../lib/config'

/** A maze as the admin API lists it: see worker/src/admin.ts. */
export interface AdminMaze extends MazeSummary {
  status: 'draft' | 'published'
  createdAt: number
  /** How many separate loops (or paths) it is made of. */
  loopCount: number
}

/** A colour scheme as the admin API lists it: see worker/src/schemes.ts. */
export interface AdminScheme extends ColorScheme {
  status: 'draft' | 'published'
  createdAt: number
}

/** The admin token, kept on this device once entered. */
const KEY = 'unmazing.adminToken'
export const savedToken = {
  get: () => window.localStorage.getItem(KEY),
  set: (token: string) => window.localStorage.setItem(KEY, token),
  clear: () => window.localStorage.removeItem(KEY),
}

/** The server said no: the token is missing, wrong or was changed. */
export class Unauthorized extends Error {}
/** There is already a maze with this name. */
export class NameTaken extends Error {}

async function call(path: string, init: RequestInit = {}, token = savedToken.get()): Promise<Response> {
  const res = await fetch(`${API_ORIGIN}${path}`, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${token ?? ''}` },
  })
  if (res.status === 401) throw new Unauthorized('That token was not accepted.')
  if (res.status === 409) throw new NameTaken(await message(res))
  if (!res.ok) throw new Error(await message(res))
  return res
}

async function message(res: Response): Promise<string> {
  try {
    return ((await res.clone().json()) as { error?: string }).error ?? `Something went wrong (${res.status}).`
  } catch {
    return `Something went wrong (${res.status}).`
  }
}

export const api = {
  /** Resolves if the token is good; used to sign in. */
  check: (token: string) => call('/admin/mazes', {}, token).then(() => undefined),
  mazes: async () => ((await (await call('/admin/mazes')).json()) as { mazes: AdminMaze[] }).mazes,
  record: async (id: string) => (await (await call(`/admin/mazes/${id}.json`)).json()) as Maze,
  upload: async (file: File, replace = false) => {
    const query = new URLSearchParams({ name: file.name, ...(replace ? { replace: '1' } : {}) })
    const res = await call(`/admin/mazes?${query}`, { method: 'POST', body: await file.text() })
    return ((await res.json()) as { maze: AdminMaze }).maze
  },
  rename: async (id: string, title: string) => {
    const res = await call(`/admin/mazes/${id}/title`, { method: 'PUT', body: title })
    return ((await res.json()) as { maze: AdminMaze }).maze
  },
  setPublished: async (id: string, published: boolean) => {
    const res = await call(`/admin/mazes/${id}/${published ? 'publish' : 'unpublish'}`, { method: 'POST' })
    return ((await res.json()) as { maze: AdminMaze }).maze
  },
  remove: (id: string) => call(`/admin/mazes/${id}`, { method: 'DELETE' }).then(() => undefined),
  schemes: async () => ((await (await call('/admin/schemes')).json()) as { schemes: AdminScheme[] }).schemes,
  saveScheme: async (scheme: ColorScheme) => {
    const res = await call(`/admin/schemes/${scheme.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(scheme),
    })
    return ((await res.json()) as { scheme: AdminScheme }).scheme
  },
  setSchemePublished: async (id: string, published: boolean) => {
    const res = await call(`/admin/schemes/${id}/${published ? 'publish' : 'unpublish'}`, { method: 'POST' })
    return ((await res.json()) as { scheme: AdminScheme }).scheme
  },
  removeScheme: (id: string) => call(`/admin/schemes/${id}`, { method: 'DELETE' }).then(() => undefined),
  /** start / stop / skip on a channel; the token lets it act on `main` too. */
  channel: async (id: string, action: 'start' | 'stop' | 'skip') =>
    (await (await call(`/channels/${id}/${action}`, { method: 'POST' })).json()) as ChannelPayload,
}

/** A channel's current state; public, no token needed. */
export async function snapshotOf(channelId: string): Promise<ChannelPayload> {
  const res = await fetch(`${API_ORIGIN}/channels/${channelId}/snapshot`)
  if (!res.ok) throw new Error(`channel ${channelId}: ${res.status}`)
  return (await res.json()) as ChannelPayload
}
