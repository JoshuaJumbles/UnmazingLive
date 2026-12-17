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
  /** The colours of the gradient animation, from the start of the walk to
   * the dot. Absent: the trail colours. See gradientOf. */
  gradient?: string[];
}

/** The colours a scheme's gradient runs through. */
export function gradientOf(scheme: ColorScheme): string[] {
  return scheme.gradient ?? scheme.trail;
}

/** How many colours a gradient of its own may have. */
export const GRADIENT_STOPS = { min: 2, max: 6 };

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

// ------------------------------------------------------------ checking
//
// Schemes can be made in the admin tool and stored, so they arrive as
// data. These decide what counts as a scheme, and whether one keeps the
// rule at the top of this file.

/** A problem with a scheme, worded for the person editing it. */
export class SchemeError extends Error {}

const HEX = /^#[0-9a-f]{6}$/;
const RGBA = /^rgba\((\d{1,3}), ?(\d{1,3}), ?(\d{1,3}), ?(0|1|0?\.\d{1,4})\)$/;

function hex(value: unknown, role: string): string {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!HEX.test(text)) throw new SchemeError(`The ${role} colour must look like #1a2b3c.`);
  return text;
}

function three(value: unknown, role: string): [string, string, string] {
  if (!Array.isArray(value) || value.length !== 3) throw new SchemeError(`A scheme needs three ${role} colours.`);
  return [hex(value[0], `first ${role}`), hex(value[1], `second ${role}`), hex(value[2], `third ${role}`)];
}

function gradient(value: unknown): string[] {
  const { min, max } = GRADIENT_STOPS;
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    throw new SchemeError(`A gradient needs ${min} to ${max} colours.`);
  }
  return value.map((stop, i) => hex(stop, `gradient's number ${i + 1}`));
}

/** "#rrggbb" plus an opacity, as the one form `cell` is stored in. */
export function cellColor(color: string, opacity: number): string {
  const n = Number.parseInt(color.slice(1), 16);
  const alpha = Math.round(Math.min(1, Math.max(0, opacity)) * 1000) / 1000;
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** The colour and opacity of a `cell` value: the reverse of cellColor. */
export function cellParts(cell: string): { color: string; opacity: number } {
  const m = cell.match(RGBA);
  if (!m) return { color: HEX.test(cell) ? cell : '#ffffff', opacity: HEX.test(cell) ? 1 : 0.045 };
  const channel = (text: string) => Math.min(255, Number(text)).toString(16).padStart(2, '0');
  return { color: `#${channel(m[1])}${channel(m[2])}${channel(m[3])}`, opacity: Number(m[4]) };
}

/**
 * Reads a scheme out of untrusted data, keeping only what a scheme has and
 * only colours in the two exact forms the renderers read. Throws
 * SchemeError for anything else.
 */
export function parseScheme(input: unknown, id: string): ColorScheme {
  if (typeof input !== 'object' || input === null) throw new SchemeError('That is not a colour scheme.');
  const data = input as Record<string, unknown>;
  const title = typeof data.title === 'string' ? data.title.trim().slice(0, 40) : '';
  if (!title) throw new SchemeError('The scheme needs a name.');
  const cell = typeof data.cell === 'string' ? data.cell.trim().toLowerCase() : '';
  if (!HEX.test(cell) && !RGBA.test(cell)) throw new SchemeError('The cell colour is not one this can read.');
  const { color, opacity } = cellParts(cell);
  return {
    id,
    title,
    background: hex(data.background, 'background'),
    wall: hex(data.wall, 'wall'),
    path: hex(data.path, 'path'),
    cell: cellColor(color, opacity),
    trail: three(data.trail, 'trail'),
    dots: three(data.dots, 'dot'),
    ...(data.gradient == null ? {} : { gradient: gradient(data.gradient) }),
  };
}

/** How bright a colour looks, 0 (black) to 1 (white): WCAG relative luminance. */
export function luminance(color: string): number {
  const n = Number.parseInt(color.slice(1), 16);
  const linear = (channel: number) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(n >> 16) + 0.7152 * linear((n >> 8) & 255) + 0.0722 * linear(n & 255);
}

/** How strongly two colours stand apart, 1 (identical) to 21: WCAG contrast. */
export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** The finished trail must stand at least this far from the unworked path. */
export const MIN_FINISH_CONTRAST = 3;
/** Every colour of a gradient must stand at least this far from it. */
const MIN_GRADIENT_CONTRAST = 1.25;
/** Each trail stage must be at least this much brighter than the one before. */
const MIN_STEP = 1.15;

/**
 * The ways a scheme breaks the brightness rule; empty when it keeps it. A
 * scheme with problems can be saved as a draft but not put on air.
 */
export function schemeProblems(scheme: ColorScheme): string[] {
  const problems: string[] = [];
  const [first, second, third] = scheme.trail;
  if (contrast(first, second) < MIN_STEP || luminance(second) <= luminance(first)) {
    problems.push('The second trail colour should be brighter than the first.');
  }
  if (contrast(second, third) < MIN_STEP || luminance(third) <= luminance(second)) {
    problems.push('The third trail colour should be brighter than the second.');
  }
  if (luminance(third) <= luminance(scheme.path) || contrast(third, scheme.path) < MIN_FINISH_CONTRAST) {
    problems.push('The finished trail should be clearly brighter than the unwalked path.');
  }
  if (contrast(scheme.path, scheme.background) < 1.2) {
    problems.push('The unwalked path is too close to the background to see.');
  }
  // A gradient can run through any colours in any order, as long as walked
  // path never passes for unwalked.
  const lost = (stop: string) => luminance(stop) <= luminance(scheme.path) || contrast(stop, scheme.path) < MIN_GRADIENT_CONTRAST;
  if (scheme.gradient?.some(lost)) problems.push('Every gradient colour should be brighter than the unwalked path.');
  return problems;
}
