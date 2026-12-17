import type { WalkConfig } from './walk';

/**
 * An animation style: how many dots walk the maze, and how colour follows
 * them. It is separate from the path style (style.ts), which decides what
 * the line looks like, and from the colour scheme (scheme.ts), which
 * decides the colours. Any three go together.
 *
 * Shared code knows the names and the number of dots, because the channel
 * needs those to time a walk. The drawing belongs to each client.
 */
export interface AnimationStyle {
  id: string;
  title: string;
  dotCount: number;
}

export const ANIMATIONS: AnimationStyle[] = [
  // Three dots, each laying its colour over the last one's.
  { id: 'layered', title: 'Layered', dotCount: 3 },
  // One dot, trailing a gradient that stretches as it goes: the whole of it
  // always lies between the start of the walk and the dot.
  { id: 'gradient', title: 'Gradient', dotCount: 1 },
];

export const DEFAULT_ANIMATION_ID = 'layered';

/** The animation style with this id, or the default; see schemeFor. */
export function animationFor(id: string | null | undefined): AnimationStyle {
  return ANIMATIONS.find((animation) => animation.id === id) ?? ANIMATIONS.find((animation) => animation.id === DEFAULT_ANIMATION_ID)!;
}

/** How a maze is walked in this animation style, at a given pace. */
export function walkIn(animation: AnimationStyle, pace: Omit<WalkConfig, 'dotCount'>): WalkConfig {
  return { dotDelayMs: pace.dotDelayMs, speedTubesPerSec: pace.speedTubesPerSec, dotCount: animation.dotCount };
}
