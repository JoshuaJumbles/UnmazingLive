import { gradientColours, gradientOf, loopsOf, type ColorScheme } from '@unmazing-live/shared';
import { MazePainter, type MazeLayers, type Viewport } from './drawMaze';
import { pointsBetween, traceRange, type PreparedMaze } from './prepare';
import type { MazeStyle } from './styles';

/** Colours in the gradient: enough that a step between two cannot be seen. */
const STEPS = 128;
/** The length of path drawn in one colour, in tube-widths. */
const SEGMENT_TUBES = 2;
/** How far short of a segment's ends its edges are cleaned, in device
 * pixels, so the cleaning stays inside the new paint. */
const INSET = 2;
/** How far each segment runs back over the last: no gap shows between them,
 * and each cleans the end the other leaves. */
const OVERLAP = INSET * 2;

/** A short stretch of path, drawn in one colour. */
interface Segment {
  a: number;
  b: number;
  /** The walk really begins or ends here, so the line gets a round end. */
  opens: boolean;
  closes: boolean;
  /** On the last segment of a closed loop: where its first one begins. */
  joins: number | null;
  /** The crossing pieces that lie on this stretch, by index. */
  pieces: number[];
  /** What is on the canvas: a step of the gradient, and how far along. */
  step: number;
  drawnTo: number;
}

/**
 * Draws the gradient animation: one dot, trailing a gradient that always
 * runs from the start of the walk to the dot, so it stretches as it goes.
 *
 * Every colour on the trail is always changing, but slowly, and the longer
 * the trail the slower. So the path is cut into short segments of one
 * colour each, and a frame redraws only those whose colour has moved on to
 * the next step. That is about ten, however long the trail is.
 */
export class GradientPainter extends MazePainter {
  private readonly colours: string[];
  private readonly segments: Segment[] = [];
  /** The whole pixels each crossing piece lies within: left, top, right, bottom. */
  private boxes: [number, number, number, number][] = [];
  /** The pieces that reach into each piece's box, itself included. */
  private neighbours: number[][] = [];
  /** One device pixel, in maze units. */
  private pixel = 1;

  constructor(prepared: PreparedMaze, layers: MazeLayers, scheme: ColorScheme, style: MazeStyle) {
    super(prepared, layers, scheme, style);
    this.colours = gradientColours(gradientOf(scheme), STEPS);
    const { maze, pieces } = prepared;
    for (const loop of loopsOf(maze)) {
      const count = Math.max(1, Math.ceil(loop.length / (SEGMENT_TUBES * maze.tubeWidth)));
      for (let i = 0; i < count; i++) {
        const a = loop.s + (loop.length * i) / count;
        const b = loop.s + (loop.length * (i + 1)) / count;
        const last = i === count - 1;
        this.segments.push({
          a,
          b,
          opens: !loop.closed && i === 0,
          closes: !loop.closed && last,
          joins: loop.closed && last ? loop.s : null,
          pieces: (pieces ?? []).flatMap(({ over }, j) => (over.some(([from, to]) => from < b && to > a) ? [j] : [])),
          step: -1,
          drawnTo: -1,
        });
      }
    }
  }

  protected override rebuild(pixelWidth: number, pixelHeight: number, view: Viewport, walkerCount: number): void {
    for (const segment of this.segments) segment.step = segment.drawnTo = -1;
    super.rebuild(pixelWidth, pixelHeight, view, walkerCount);
    this.pixel = 1 / (this.scale * view.dpr);
    const { p, style } = this;
    const reach = style.backingWidth(p.maze) / 2 + this.pixel * 2;
    this.boxes = (p.pieces ?? []).map(({ over }) => {
      const points = over.flatMap(([a, b]) => pointsBetween(p, a, b));
      const xs = points.map(([x]) => (this.offsetX + x * this.scale) * view.dpr);
      const ys = points.map(([, y]) => (this.offsetY + y * this.scale) * view.dpr);
      const out = reach / this.pixel;
      return [
        Math.floor(Math.min(...xs) - out),
        Math.floor(Math.min(...ys) - out),
        Math.ceil(Math.max(...xs) + out),
        Math.ceil(Math.max(...ys) + out),
      ];
    });
    this.neighbours = this.boxes.map(([left, top, right, bottom]) =>
      this.boxes.flatMap(([l, t, r, b], i) => (l < right && r > left && t < bottom && b > top ? [i] : [])),
    );
  }

  /**
   * Draws these pieces again on a clean canvas. The edge of a cut is soft,
   * so painting over it would leave a trace of every colour it has had.
   * A box of whole pixels has no soft edge: theirs are wiped, and everything
   * that reaches into them drawn again.
   */
  protected override redrawPieces(pieces: Set<number>): void {
    if (!pieces.size) return;
    const o = this.overCtx;
    const all = this.boxes.map((_, i) => i);
    if (pieces.size > all.length / 4) {
      o.save();
      o.setTransform(1, 0, 0, 1, 0, 0);
      o.clearRect(0, 0, o.canvas.width, o.canvas.height);
      o.restore();
      for (const i of all) this.drawPiece(i);
      return;
    }
    const transform = o.getTransform();
    const touched = new Set<number>();
    o.save();
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.beginPath();
    for (const i of pieces) {
      const [left, top, right, bottom] = this.boxes[i];
      o.rect(left, top, right - left, bottom - top);
      for (const j of this.neighbours[i]) touched.add(j);
    }
    o.clip();
    o.clearRect(0, 0, o.canvas.width, o.canvas.height);
    o.setTransform(transform);
    for (const i of [...touched].sort((a, b) => a - b)) this.drawPiece(i);
    o.restore();
  }

  private stepAt(s: number, head: number): number {
    return Math.round(Math.min(1, s / head) * (STEPS - 1));
  }

  protected override extendTrails([head]: number[]): boolean {
    if (head <= this.painted[0]) return false;
    this.painted[0] = head;
    const pieces = new Set<number>();
    for (const segment of this.segments) {
      if (segment.a >= head) break;
      const to = Math.min(segment.b, head);
      const step = this.stepAt((segment.a + to) / 2, head);
      if (step === segment.step && to === segment.drawnTo) continue;
      segment.step = step;
      segment.drawnTo = to;
      this.drawSegment(segment);
      for (const i of segment.pieces) pieces.add(i);
    }
    this.redrawPieces(pieces);
    return true;
  }

  private drawSegment(segment: Segment): void {
    const { p, style, pixel } = this;
    const { a, drawnTo: b, opens, closes, joins } = segment;
    const colour = this.colours[segment.step];
    // Start a little behind, over the end of the last segment, so no gap shows.
    const from = opens || a === 0 || p.maze.loops?.some((loop) => loop.s === a) ? a : a - pixel * OVERLAP;
    const finished = b === segment.b;

    const line = (ctx: CanvasRenderingContext2D, start: number, end: number) => {
      ctx.beginPath();
      traceRange(ctx, p, start, end);
      if (joins !== null && finished) traceRange(ctx, p, joins, joins + pixel * OVERLAP);
    };
    /** Strokes `colour` from `start` to `end`, over clean edges: painting a
     * soft edge again and again would turn it hard. The cleaning stops
     * short of both ends, where it would show between two segments. */
    const repaint = (ctx: CanvasRenderingContext2D, start: number, end: number, clean: string | null) => {
      ctx.lineCap = 'butt';
      if (end - start > pixel * INSET * 2) {
        ctx.beginPath();
        traceRange(ctx, p, start + pixel * INSET, end - pixel * INSET);
        ctx.lineWidth = this.lineWidth + pixel * 2;
        ctx.strokeStyle = clean ?? '#000';
        if (!clean) ctx.globalCompositeOperation = 'destination-out';
        ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.lineWidth = this.lineWidth;
      ctx.strokeStyle = colour;
      line(ctx, start, end);
      ctx.stroke();
    };

    const u = this.underCtx;
    repaint(u, from, b, style.walled ? this.scheme.wall : null);
    // A stroke of no length with round caps is a dot: the line's round end.
    for (const end of [...(opens ? [a] : []), ...(closes && finished ? [b] : [])]) {
      u.lineCap = 'round';
      u.beginPath();
      traceRange(u, p, end, end);
      u.stroke();
    }

    if (style.glowWidth) {
      const g = this.glowCtx;
      g.lineCap = 'butt';
      g.strokeStyle = colour;
      line(g, from, b);
      g.stroke();
    }

    // Older mazes draw their over-strands whole, with nothing cut away.
    if (p.pieces) return;
    for (const [start, end] of p.over) {
      const [lo, hi] = [Math.max(start, from), Math.min(end, b)];
      if (hi > lo) repaint(this.overCtx, lo, hi, style.backing(this.scheme));
    }
  }

  /** In the same colours as the path either side of the crossing. */
  protected override drawPieceLine(i: number): void {
    for (const [start, end] of this.p.pieces![i].over) this.drawLine(this.overCtx, start, end);
  }

  /** Draws the path from `start` to `end` as it is now, walked or not. */
  private drawLine(ctx: CanvasRenderingContext2D, start: number, end: number): void {
    const { p, pixel } = this;
    const [head] = this.painted;
    // Only where nothing has walked: it would show at the trail's edges.
    if (head < end) {
      ctx.beginPath();
      traceRange(ctx, p, Math.max(start, head), end);
      ctx.strokeStyle = this.scheme.path;
      ctx.stroke();
    }
    for (const { a, drawnTo, step } of this.segments) {
      if (a >= end) break;
      const [lo, hi] = [Math.max(start, a - pixel * OVERLAP), Math.min(end, drawnTo)];
      if (step < 0 || hi <= lo) continue;
      ctx.beginPath();
      traceRange(ctx, p, lo, hi);
      ctx.strokeStyle = this.colours[step];
      ctx.stroke();
    }
  }

  /** A room changes colour along with the trail, so its ring is painted
   * every frame, and needs clean edges as the path does. */
  protected override cleanRing(room: { x: number; y: number; r: number; s: number | null }): void {
    const u = this.underCtx;
    u.globalCompositeOperation = 'destination-out';
    u.lineWidth = this.lineWidth + this.pixel * 2;
    u.beginPath();
    u.arc(room.x, room.y, room.r, 0, Math.PI * 2);
    u.stroke();
    u.globalCompositeOperation = 'source-over';
    if (room.s === null) return;
    // That cut the path where it meets the ring.
    const reach = room.r + this.lineWidth / 2 + this.pixel * 2;
    u.lineCap = 'butt';
    u.lineWidth = this.lineWidth;
    this.drawLine(u, Math.max(0, room.s - reach), Math.min(this.p.maze.length, room.s + reach));
  }

  protected override roomColour(s: number | null, [head]: number[]): string {
    return s === null || head <= 0 || head < s ? this.scheme.path : this.colours[this.stepAt(s, head)];
  }

  /** The dot that goes with the end of the gradient, as the third goes with
   * the last trail colour. */
  protected override dotColour(): string {
    return this.scheme.dots[2];
  }
}
