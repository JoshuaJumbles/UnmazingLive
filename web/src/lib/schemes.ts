import { useSyncExternalStore } from 'react'
import { DEFAULT_SCHEME_ID, parseScheme, SCHEMES, type ColorScheme } from '@unmazing-live/shared'
import { API_ORIGIN } from './config'

/**
 * The colour schemes this viewer knows: the ones built in, replaced and
 * added to by whatever the service has published. Drawing never waits on
 * the network — an id not known yet plays in the default scheme until the
 * list arrives, a moment later.
 */

const builtIn = new Map(SCHEMES.map((scheme) => [scheme.id, scheme]))
let published: ColorScheme[] | null = null
let known = new Map(builtIn)
let listed: ColorScheme[] = SCHEMES
let askedAt = 0
const listeners = new Set<() => void>()

/** Not asked again sooner than this, however often an unknown id comes up. */
const ASK_AGAIN_MS = 10_000

/** Fetches the published schemes. Safe to call often. */
export function refreshSchemes(): void {
  if (Date.now() - askedAt < ASK_AGAIN_MS) return
  askedAt = Date.now()
  fetch(`${API_ORIGIN}/schemes`)
    .then((res) => (res.ok ? (res.json() as Promise<{ schemes: unknown[] }>) : Promise.reject(new Error(String(res.status)))))
    .then(({ schemes }) => {
      const next: ColorScheme[] = []
      for (const entry of schemes) {
        try {
          next.push(parseScheme(entry, String((entry as { id?: unknown }).id)))
        } catch {
          // One unreadable scheme should not cost us the rest.
        }
      }
      // Keep the same objects when nothing changed: a new scheme object
      // makes the stage repaint from scratch.
      if (JSON.stringify(next) === JSON.stringify(published)) return
      published = next
      known = new Map([...builtIn, ...next.map((scheme) => [scheme.id, scheme] as const)])
      listed = next.length > 0 ? next : SCHEMES
      listeners.forEach((listener) => listener())
    })
    .catch(() => {
      // Offline or the service is down: carry on with what we have.
    })
}

/** The scheme with this id, or the default while it is unknown. */
export function schemeById(id: string | null | undefined): ColorScheme {
  const scheme = id ? known.get(id) : undefined
  if (scheme) return scheme
  if (id) refreshSchemes()
  return known.get(DEFAULT_SCHEME_ID) ?? SCHEMES[0]
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The schemes on offer, re-rendering when the published list arrives. */
export function useSchemes(): ColorScheme[] {
  return useSyncExternalStore(subscribe, () => listed)
}

refreshSchemes()
