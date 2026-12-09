import { SCHEMES } from '@unmazing-live/shared';

/**
 * This viewer's own choice of look, which wins over whatever the channel
 * (or the local player) would show. Kept in the URL so a look can be
 * linked: ?scheme=sunrise. Null means "no preference".
 */
const params = new URLSearchParams(window.location.search);

function known(id: string | null): string | null {
  return SCHEMES.some((scheme) => scheme.id === id) ? id : null;
}

export const look = {
  schemeId: known(params.get('scheme')),
};

export function chooseScheme(id: string | null): void {
  look.schemeId = known(id);
  const url = new URL(window.location.href);
  if (look.schemeId) url.searchParams.set('scheme', look.schemeId);
  else url.searchParams.delete('scheme');
  // Keep bare flags bare (?debug, not ?debug=).
  window.history.replaceState(null, '', url.pathname + url.search.replace(/=(?=&|$)/g, '') + url.hash);
}
