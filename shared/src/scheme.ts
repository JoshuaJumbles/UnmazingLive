/**
 * A colour scheme: the colours of a walk, named by the job each one does.
 * Styles draw with these roles and never with colours of their own, so any
 * scheme works with any style.
 *
 * One rule every scheme keeps: the trail gets brighter with each dot, and
 * its last stage is clearly brighter than the unworked path. That is the
 * payoff of a finished maze.
 */
export interface ColorScheme {
  id: string;
  title: string;
  background: string;
  wall: string;
  /** The path before any dot has walked it. */
  path: string;
  /** The faint tiling behind the maze. */
  cell: string;
  /** The path once 1, 2, then all 3 dots have passed. */
  trail: [string, string, string];
  dots: [string, string, string];
}

export const SCHEMES: ColorScheme[] = [
  {
    // Red, then red + green, then red + green + blue: light adding up to white.
    id: 'classic',
    title: 'Classic',
    background: '#17171a',
    wall: '#000000',
    path: '#6a6a70',
    cell: 'rgba(255, 255, 255, 0.045)',
    trail: ['#f2282e', '#f6e32e', '#ffffff'],
    dots: ['#ff3038', '#2fe264', '#3b82ff'],
  },
  {
    // Night purple through magenta and orange to full morning gold.
    id: 'sunrise',
    title: 'Sunrise',
    background: '#170b29',
    wall: '#08030f',
    path: '#4b3769',
    cell: 'rgba(214, 170, 255, 0.05)',
    trail: ['#b52f72', '#f47a35', '#ffdc8c'],
    dots: ['#ff4d9d', '#ff9a3d', '#fff3c4'],
  },
  {
    // Deep water rising through teal to sea foam.
    id: 'tide',
    title: 'Tide',
    background: '#071722',
    wall: '#02090e',
    path: '#2e5163',
    cell: 'rgba(150, 220, 255, 0.045)',
    trail: ['#1c7fb0', '#2fcdb6', '#e8fff5'],
    dots: ['#3aa8ff', '#4df0d2', '#ffffff'],
  },
];

export const DEFAULT_SCHEME_ID = 'classic';

/** The scheme with this id, or the default: a client that has never heard
 * of a newer scheme still plays, in the look it knows. */
export function schemeFor(id: string | null | undefined): ColorScheme {
  return SCHEMES.find((scheme) => scheme.id === id) ?? SCHEMES.find((scheme) => scheme.id === DEFAULT_SCHEME_ID)!;
}
