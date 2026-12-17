import { ANIMATIONS, STYLES } from '@unmazing-live/shared';

/**
 * This viewer's own choice of look, which wins over whatever the channel
 * (or the local player) would show. Kept in the URL so a look can be
 * linked: ?style=neon&animation=layered&scheme=sunrise. Null means "no preference".
 */
const params = new URLSearchParams(window.location.search);

type Part = 'style' | 'animation' | 'scheme';
function known(part: Part, id: string | null): string | null {
  if (!id) return null;
  // Schemes are published at runtime, so any well-formed id may turn out
  // to be one; an id nobody has heard of plays in the default scheme.
  if (part === 'scheme') return /^[a-z0-9-]{1,60}$/.test(id) ? id : null;
  return (part === 'style' ? STYLES : ANIMATIONS).some((entry) => entry.id === id) ? id : null;
}

export const look: Record<Part, string | null> = {
  style: known('style', params.get('style')),
  animation: known('animation', params.get('animation')),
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
