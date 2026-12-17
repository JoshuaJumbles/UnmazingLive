/**
 * A path style: what the line of a maze looks like. Shared code only knows the names —
 * the drawing itself belongs to each client (see web/src/render/styles.ts).
 */
export interface StyleListing {
  id: string;
  title: string;
}

export const STYLES: StyleListing[] = [
  { id: 'tube', title: 'Tube' },
  { id: 'neon', title: 'Neon' },
];

export const DEFAULT_STYLE_ID = 'tube';

/** A known style id, or the default — see schemeFor. */
export function styleIdFor(id: string | null | undefined): string {
  return STYLES.some((style) => style.id === id) ? id! : DEFAULT_STYLE_ID;
}
