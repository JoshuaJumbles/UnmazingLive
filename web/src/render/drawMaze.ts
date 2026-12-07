import { pointAt, traceRange, type PreparedMaze } from './prepare';

export const PALETTE = {
  background: '#17171a',
  wall: '#000000',
  path: '#6a6a70',
  cell: 'rgba(255, 255, 255, 0.045)',
  /** What the path looks like once 1, 2, then all 3 dots have passed:
   * red, red + green, red + green + blue. */
  trail: ['#f2282e', '#f6e32e', '#ffffff'],
  dots: ['#ff3038', '#2fe264', '#3b82ff'],
} as const;

export interface Viewport {
  /** CSS pixels. */
  width: number;
  height: number;
  dpr: number;
}

/** Fraction of the shorter viewport side kept clear around the maze. */
const MARGIN = 0.04;

/** The four stacked canvases a maze is drawn on, bottom to top. */
export interface MazeLayers {
  under: HTMLCanvasElement;
  dotsUnder: HTMLCanvasElement;
  over: HTMLCanvasElement;
  dotsOver: HTMLCanvasElement;
}

type Dot = { s: number; k: number };

/**
 * Draws one maze, frame after frame.
 *
 * Stroking a whole maze costs tens of milliseconds, and so does copying a
 * full-screen canvas — far too much to repeat at 60Hz, and almost nothing
 * changes between frames. So the maze lives on stacked canvases that the
 * browser composites for free, and a frame only paints the stretch of path
 * each dot has covered since the last one:
 *
 *   under      the whole path, its trails and rooms, ignoring crossings
 *   dotsUnder  dots currently passing beneath a crossing, or on open path
 *   over       just the strands that pass over another part of the path
 *   dotsOver   dots currently on one of those strands
 *
 * That stacking is what makes the weave read correctly, including dots
 * visibly ducking under the tubes they pass beneath.
 *
 * `walkers` is how far along the walk each dot is (see walkerDistances):
 * 0 = not set off, maze.length = arrived. If a dot ever moves backwards
 * (scrubbing) the layers are rebuilt from scratch.
 */
export class MazePainter {
  private readonly p: PreparedMaze;
  private readonly layers: MazeLayers;
  private readonly underCtx: CanvasRenderingContext2D;
  private readonly overCtx: CanvasRenderingContext2D;
  private readonly dotsUnderCtx: CanvasRenderingContext2D;
  private readonly dotsOverCtx: CanvasRenderingContext2D;
  /** How far each dot's trail has been painted onto the layers. */
  private painted: number[] = [];
  /** Device-pixel rects the dots occupied last frame, per dot layer. */
  private dirty = new Map<CanvasRenderingContext2D, [number, number, number, number][]>();
  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;

  constructor(prepared: PreparedMaze, layers: MazeLayers) {
    this.p = prepared;
    this.layers = layers;
    this.underCtx = layers.under.getContext('2d')!;
    this.overCtx = layers.over.getContext('2d')!;
    this.dotsUnderCtx = layers.dotsUnder.getContext('2d')!;
    this.dotsOverCtx = layers.dotsOver.getContext('2d')!;
    // Whatever a previous maze left behind must not survive into this one.
    this.painted = [];
    layers.under.width = 0;
  }

  draw(walkers: number[], view: Viewport): void {
    const { maze } = this.p;
    const L = maze.length;
    const pixelWidth = Math.round(view.width * view.dpr);
    const pixelHeight = Math.round(view.height * view.dpr);
    if (!pixelWidth || !pixelHeight) return;

    const stale =
      this.layers.under.width !== pixelWidth ||
      this.layers.under.height !== pixelHeight ||
      this.painted.length !== walkers.length ||
      walkers.some((s, k) => s < this.painted[k]);
    if (stale) this.rebuild(pixelWidth, pixelHeight, view, walkers.length);

    if (this.extendTrails(walkers) || stale) this.drawRooms(walkers);

    const travelling = walkers.map((s, k) => ({ s, k })).filter(({ s }) => s > 0 && s < L);
    const isOver = (s: number) =>
      maze.crossings.some(([c0, c1]) => (s >= c0 && s <= c1) || (c1 > L && s <= c1 - L));
    this.drawDots(this.dotsUnderCtx, travelling.filter(({ s }) => !isOver(s)), view);
    this.drawDots(this.dotsOverCtx, travelling.filter(({ s }) => isOver(s)), view);
  }

  /** Maps maze coordinates onto the viewport: centred, fitted, with a margin. */
  private place(ctx: CanvasRenderingContext2D, view: Viewport): void {
    const { maze } = this.p;
    const margin = Math.min(view.width, view.height) * MARGIN;
    this.scale = Math.min((view.width - margin * 2) / maze.width, (view.height - margin * 2) / maze.height);
    this.offsetX = (view.width - maze.width * this.scale) / 2;
    this.offsetY = (view.height - maze.height * this.scale) / 2;
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.translate(this.offsetX, this.offsetY);
    ctx.scale(this.scale, this.scale);
    ctx.lineJoin = 'round';
  }

  /** Each over-strand as one or two [a, b] stretches — two when a closed
   * walk's strand straddles the seam where the walk starts. */
  private overPieces(): [number, number][] {
    const L = this.p.maze.length;
    return this.p.maze.crossings.flatMap(([c0, c1]): [number, number][] =>
      c1 > L ? [[c0, L], [0, c1 - L]] : [[c0, c1]],
    );
  }

  /** Repaints the layers as the unworked maze. */
  private rebuild(pixelWidth: number, pixelHeight: number, view: Viewport, walkerCount: number): void {
    const { p } = this;
    const { maze } = p;
    for (const canvas of Object.values(this.layers)) {
      canvas.width = pixelWidth; // also clears
      canvas.height = pixelHeight;
    }
    this.dirty.clear();

    const u = this.underCtx;
    this.place(u, view);
    u.lineCap = 'round';

    // Tiling and frame.
    u.lineWidth = 1;
    u.strokeStyle = PALETTE.cell;
    if (maze.bounds) {
      u.save();
      u.beginPath();
      u.rect(maze.bounds.x, maze.bounds.y, maze.bounds.width, maze.bounds.height);
      u.clip();
      u.stroke(p.cellsPath);
      u.restore();
      if (maze.bounds.drawn) {
        u.strokeStyle = PALETTE.wall;
        u.lineWidth = maze.bounds.strokeWidth;
        u.strokeRect(maze.bounds.x, maze.bounds.y, maze.bounds.width, maze.bounds.height);
      }
    } else {
      u.stroke(p.cellsPath);
    }

    u.strokeStyle = PALETTE.wall;
    u.lineWidth = maze.wallWidth;
    u.stroke(p.fullPath);
    u.strokeStyle = PALETTE.path;
    u.lineWidth = maze.tubeWidth;
    u.stroke(p.fullPath);

    const o = this.overCtx;
    this.place(o, view);
    o.lineCap = 'butt';
    for (const [a, b] of this.overPieces()) {
      o.beginPath();
      traceRange(o, p, a, b);
      o.strokeStyle = PALETTE.wall;
      o.lineWidth = maze.wallWidth;
      o.stroke();
      o.strokeStyle = PALETTE.path;
      o.lineWidth = maze.tubeWidth;
      o.stroke();
    }

    this.place(this.dotsUnderCtx, view);
    this.place(this.dotsOverCtx, view);
    this.painted = new Array(walkerCount).fill(0);
  }

  /** Paints whatever each dot has newly covered; returns whether anything was. */
  private extendTrails(walkers: number[]): boolean {
    const { p } = this;
    const { maze } = p;
    const u = this.underCtx;
    const o = this.overCtx;
    // Start each new stretch a little behind the last so no seam shows.
    const overlap = maze.tubeWidth * 0.5;
    let pieces: [number, number][] | null = null;

    // In order, so a later dot's colour lands on top of an earlier one's.
    for (let k = 0; k < walkers.length; k++) {
      const to = walkers[k];
      if (to <= this.painted[k]) continue;
      const from = Math.max(0, this.painted[k] - overlap);

      u.lineCap = 'round';
      u.lineWidth = maze.tubeWidth;
      u.strokeStyle = PALETTE.trail[k];
      u.beginPath();
      traceRange(u, p, from, to);
      u.stroke();

      o.lineWidth = maze.tubeWidth;
      o.strokeStyle = PALETTE.trail[k];
      pieces ??= this.overPieces();
      for (const [a, b] of pieces) {
        const start = Math.max(a, from);
        const end = Math.min(b, to);
        if (end <= start) continue;
        o.beginPath();
        traceRange(o, p, start, end);
        o.stroke();
      }

      this.painted[k] = to;
    }
    return pieces !== null;
  }

  /** Rooms sit on top of the path and take the colour of the trail that has
   * reached them. Repainted whenever a trail grows, since the path runs
   * through them. */
  private drawRooms(walkers: number[]): void {
    const ctx = this.underCtx;
    for (const room of this.p.maze.rooms) {
      let reached = 0;
      if (room.s !== null) for (const s of walkers) if (s > 0 && s >= room.s) reached++;
      ctx.fillStyle = PALETTE.wall;
      ctx.beginPath();
      ctx.arc(room.x, room.y, room.rOuter, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = reached ? PALETTE.trail[reached - 1] : PALETTE.path;
      ctx.beginPath();
      ctx.arc(room.x, room.y, room.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** Erases last frame's dots from a dot layer and draws this frame's. */
  private drawDots(ctx: CanvasRenderingContext2D, dots: Dot[], view: Viewport): void {
    const previous = this.dirty.get(ctx);
    if (previous?.length) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (const [x, y, w, h] of previous) ctx.clearRect(x, y, w, h);
      ctx.restore();
    }

    const { tubeWidth } = this.p.maze;
    const pixelsPerUnit = this.scale * view.dpr;
    const radius = tubeWidth * 0.62;
    const blur = tubeWidth * 1.6 * pixelsPerUnit;
    // Generous: a blurred shadow reaches well past its nominal radius.
    const reach = Math.ceil(radius * pixelsPerUnit + blur * 2 + 2);
    const rects: [number, number, number, number][] = [];

    ctx.save();
    ctx.shadowBlur = blur; // device pixels; ignores the transform
    for (const { s, k } of dots) {
      const [x, y] = pointAt(this.p, s);
      ctx.fillStyle = PALETTE.dots[k];
      ctx.shadowColor = PALETTE.dots[k];
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
      const px = (this.offsetX + x * this.scale) * view.dpr;
      const py = (this.offsetY + y * this.scale) * view.dpr;
      rects.push([Math.floor(px - reach), Math.floor(py - reach), reach * 2 + 1, reach * 2 + 1]);
    }
    ctx.restore();
    this.dirty.set(ctx, rects);
  }
}
