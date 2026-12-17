import type { ColorScheme } from '@unmazing-live/shared';
import { GradientPainter } from './drawGradient';
import { MazePainter, type MazeLayers } from './drawMaze';
import type { PreparedMaze } from './prepare';
import type { MazeStyle } from './styles';

/** The painter for an animation style (see shared/src/animation.ts). */
export function painterFor(
  animationId: string,
  maze: PreparedMaze,
  layers: MazeLayers,
  scheme: ColorScheme,
  style: MazeStyle,
): MazePainter {
  const Painter = animationId === 'gradient' ? GradientPainter : MazePainter;
  return new Painter(maze, layers, scheme, style);
}
