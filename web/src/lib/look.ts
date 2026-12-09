import { SCHEMES, STYLES } from '@unmazing-live/shared';

/**
 * This viewer's own choice of look, which wins over whatever the channel
 * (or the local player) would show. Kept in the URL so a look can be
 * linked: ?style=neon&scheme=sunrise. Null means "no preference".
 */
const params = new URLSearchParams(window.location.search);

type Part = 'style' | 'scheme';
const KNOWN: Record<Part, { id: string }[]> = { style: STYLES, scheme: SCHEMES };

function known(part: Part, id: string | null): string | null {
  return KNOWN[part].some((entry) => entry.id === id) ? id : null;
}

export const look: Record<Part, string | null> = {
  style: known('style', params.get('style')),
  scheme: known('scheme', params.get('scheme')),
};

export function choose(part: Part, id: string | null): void {
  look[part] = known(part, id);
  const url = new URL(window.location.href);
  if (look[part]) url.searchParams.set(part, look[part]);
  else url.searchParams.delete(part);
  // Keep bare flags bare (?debug, not ?debug=).
  window.history.replaceState(null, '', url.pathname + url.search.replace(/=(?=&|$)/g, '') + url.hash);
}
