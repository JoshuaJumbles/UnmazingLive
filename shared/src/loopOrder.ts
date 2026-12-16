/**
 * The order a maze's separate loops are walked in: smallest to largest,
 * and loops of the same size by a clockwise sweep around the centre of the
 * maze, starting from straight up.
 *
 * This is the one way of handling secondary loops so far. Another would be
 * another function like this one.
 */

type Point = [number, number];
interface Loop {
  pts: Point[];
  cum: Float64Array;
  total: number;
}

/** Copies of one loop differ in length by rounding only. */
const SAME_LENGTH = 0.002;
/** Degrees within which two loops lie in the same direction. Also how far
 * left of straight up still counts as straight up, not as the sweep's end. */
const SAME_ANGLE = 1;

export function orderLoops<T extends Loop>(loops: T[], centre: Point, tubeWidth: number): T[] {
  const placed = loops.map((loop) => {
    const middle = centroid(loop);
    const radius = Math.hypot(middle[0] - centre[0], middle[1] - centre[1]);
    // A loop around the centre lies in no direction, so its size's sweep
    // begins with it; several are told apart by where their tops are.
    const centred = radius < tubeWidth / 2;
    const angle = centred ? angleOf(top(loop, centre), centre) : angleOf(middle, centre);
    return { loop, centred, radius: centred ? 0 : radius, angle };
  });

  return runs(placed, ({ loop }) => loop.total, (first, next) => next - first <= first * SAME_LENGTH).flatMap((size) => [
    ...size.filter(({ centred }) => centred).sort((a, b) => a.angle - b.angle),
    ...runs(size.filter(({ centred }) => !centred), ({ angle }) => angle, (first, next) => next - first <= SAME_ANGLE)
      // In the same direction: from the centre outwards.
      .flatMap((direction) => direction.sort((a, b) => a.radius - b.radius)),
  ]).map(({ loop }) => loop);
}

/** Sorts by `key`, then splits into runs of items that count as the same. */
function runs<T>(items: T[], key: (item: T) => number, same: (first: number, next: number) => boolean): T[][] {
  const out: T[][] = [];
  for (const item of [...items].sort((a, b) => key(a) - key(b))) {
    const run = out[out.length - 1];
    if (run && same(key(run[0]), key(item))) run.push(item);
    else out.push([item]);
  }
  return out;
}

/** Degrees clockwise from straight up (y grows downwards). */
function angleOf([x, y]: Point, [cx, cy]: Point): number {
  const angle = (Math.atan2(x - cx, cy - y) * 180) / Math.PI;
  return angle < -SAME_ANGLE ? angle + 360 : angle;
}

/** The middle of the line itself, so uneven point spacing does not pull it. */
function centroid({ pts, cum, total }: Loop): Point {
  let x = 0;
  let y = 0;
  for (let i = 1; i < pts.length; i++) {
    const length = cum[i] - cum[i - 1];
    x += (length * (pts[i][0] + pts[i - 1][0])) / 2;
    y += (length * (pts[i][1] + pts[i - 1][1])) / 2;
  }
  return [x / total, y / total];
}

/** A loop's highest point; of several as high, the first the sweep meets. */
function top({ pts }: Loop, centre: Point): Point {
  const highest = Math.min(...pts.map(([, y]) => y));
  return pts.filter(([, y]) => y - highest < 0.5).sort((a, b) => angleOf(a, centre) - angleOf(b, centre))[0];
}
