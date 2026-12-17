import type { ColorScheme } from '@unmazing-live/shared';
import { bandPath, pointAt, traceRange, type PreparedMaze } from './prepare';
import type { MazeStyle } from './styles';

export interface Viewport {
  /** CSS pixels. */
  width: number;
  height: number;
  dpr: number;
}

type Room = PreparedMaze['maze']['rooms'][number];

/** Fraction of the shorter viewport side kept clear around the maze. */
const MARGIN = 0.04;

/** The stacked canvases a maze is drawn on, bottom to top. */
export interface MazeLayers {
  under: HTMLCanvasElement;
  dotsUnder: HTMLCanvasElement;
  over: HTMLCanvasElement;
  dotsOver: HTMLCanvasElement;
  glow: HTMLCanvasElement;
}

type Dot = { s: number; k: number };

/**
 * Draws one maze in one style and colour scheme, frame after frame, in the
 * layered animation: each dot lays its colour over the last one's, and
 * colour once laid never changes. GradientPainter builds on this.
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
 *   glow       the light the trails give off, in styles that glow: drawn
 *              solid, then blurred and added on top by CSS
 *
 * That stacking is what makes the weave read correctly, including dots
 * visibly ducking under the tubes they pass beneath.
 *
 * Newer mazes say which strand each crossing passes over, and their over
 * strands are cut to it (see Maze.unders). There a strand can be on top at
 * one crossing while still beneath at the next, so a dot on it is cut away
 * wherever another strand covers it.
 *
 * `walkers` is how far along the walk each dot is (see walkerDistances):
 * 0 = not set off, maze.length = arrived. If a dot ever moves backwards
 * (scrubbing) the layers are rebuilt from scratch.
 */
export class MazePainter {
  protected readonly p: PreparedMaze;
  protected readonly layers: MazeLayers;
  protected readonly scheme: ColorScheme;
  protected readonly style: MazeStyle;
  protected readonly lineWidth: number;
  protected readonly underCtx: CanvasRenderingContext2D;
  protected readonly overCtx: CanvasRenderingContext2D;
  protected readonly dotsUnderCtx: CanvasRenderingContext2D;
  protected readonly dotsOverCtx: CanvasRenderingContext2D;
  protected readonly glowCtx: CanvasRenderingContext2D;
  /** How far each dot's trail has been painted onto the layers. */
  protected painted: number[] = [];
  /** Device-pixel rects the dots occupied last frame, per dot layer. */
  protected dirty = new Map<CanvasRenderingContext2D, [number, number, number, number][]>();
  /** What each crossing's piece is cut to, when the maze says: its backing,
   * and the line on top of that. */
  protected bands: { backing: Path2D; line: Path2D }[] = [];
  protected scale = 1;
  protected offsetX = 0;
  protected offsetY = 0;

  constructor(prepared: PreparedMaze, layers: MazeLayers, scheme: ColorScheme, style: MazeStyle) {
    this.p = prepared;
    this.scheme = scheme;
    this.style = style;
    this.lineWidth = style.lineWidth(prepared.maze);
    this.layers = layers;
    this.underCtx = layers.under.getContext('2d')!;
    this.overCtx = layers.over.getContext('2d')!;
    this.dotsUnderCtx = layers.dotsUnder.getContext('2d')!;
    this.dotsOverCtx = layers.dotsOver.getContext('2d')!;
    this.glowCtx = layers.glow.getContext('2d')!;
    layers.glow.style.display = style.glowWidth ? '' : 'none';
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
    const isOver = (s: number) => this.p.over.some(([a, b]) => s >= a && s <= b);
    this.drawDots(this.dotsUnderCtx, travelling.filter(({ s }) => !isOver(s)), view);
    this.drawDots(this.dotsOverCtx, travelling.filter(({ s }) => isOver(s)), view);
  }

  /** Runs `paint` cut to `band`. */
  protected within(band: Path2D, ctx: CanvasRenderingContext2D, paint: () => void): void {
    ctx.save();
    ctx.clip(band);
    paint();
    ctx.restore();
  }

  /** Draws piece `i` from nothing, with the trails painted so far. */
  protected drawPiece(i: number): void {
    const { p, style } = this;
    const o = this.overCtx;
    const piece = p.pieces![i];
    this.within(this.bands[i].backing, o, () => {
      o.beginPath();
      for (const [a, b] of piece.over) traceRange(o, p, a, b);
      o.strokeStyle = style.backing(this.scheme);
      o.lineWidth = style.backingWidth(p.maze);
      o.stroke();
    });
    this.within(this.bands[i].line, o, () => {
      o.lineWidth = this.lineWidth;
      this.drawPieceLine(i);
    });
  }

  /** Draws the line of piece `i`: the path, and the trails painted on it so far. */
  protected drawPieceLine(i: number): void {
    const o = this.overCtx;
    o.beginPath();
    for (const [a, b] of this.p.pieces![i].over) traceRange(o, this.p, a, b);
    o.strokeStyle = this.scheme.path;
    o.stroke();
    this.painted.forEach((s, k) => {
      o.beginPath();
      for (const [a, b] of this.p.pieces![i].over) if (s > a) traceRange(o, this.p, a, Math.min(b, s));
      o.strokeStyle = this.scheme.trail[k];
      o.stroke();
    });
  }

  /** Extends trail `k` over the cut pieces it has newly covered. */
  protected extendOverPieces(k: number, from: number, to: number): void {
    const { p } = this;
    const o = this.overCtx;
    const covered = new Set<number>();
    p.pieces!.forEach((piece, i) => {
      for (const [a, b] of piece.over) {
        const start = Math.max(a, from);
        const end = Math.min(b, to);
        if (end <= start) continue;
        this.within(this.bands[i].line, o, () => {
          o.strokeStyle = this.scheme.trail[k];
          o.lineWidth = this.lineWidth;
          o.beginPath();
          traceRange(o, p, start, end);
          o.stroke();
        });
        for (const j of piece.above) covered.add(j);
      }
    });
    // The new paint may have run over pieces that belong on top of it.
    this.redrawPieces(covered);
  }

  /** Draws these pieces again, and any that belong on top of them. */
  protected redrawPieces(pieces: Set<number>): void {
    // A set grows as it is walked, so this follows pieces on top of pieces.
    for (const i of pieces) for (const j of this.p.pieces![i].above) pieces.add(j);
    for (const i of [...pieces].sort((a, b) => a - b)) this.drawPiece(i);
  }

  /** Maps maze coordinates onto the viewport: centred, fitted, with a margin. */
  protected place(ctx: CanvasRenderingContext2D, view: Viewport): void {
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

  /** Repaints the layers as the unworked maze. */
  protected rebuild(pixelWidth: number, pixelHeight: number, view: Viewport, walkerCount: number): void {
    const { p, style } = this;
    const { maze } = p;
    for (const canvas of Object.values(this.layers)) {
      canvas.width = pixelWidth; // also clears
      canvas.height = pixelHeight;
    }
    this.dirty.clear();

    const u = this.underCtx;
    this.place(u, view);
    u.lineCap = 'round';

    if (style.tiling) {
      u.lineWidth = 1;
      u.strokeStyle = this.scheme.cell;
      if (maze.bounds) {
        u.save();
        u.beginPath();
        u.rect(maze.bounds.x, maze.bounds.y, maze.bounds.width, maze.bounds.height);
        u.clip();
        u.stroke(p.cellsPath);
        u.restore();
        if (maze.bounds.drawn) {
          u.strokeStyle = this.scheme.wall;
          u.lineWidth = maze.bounds.strokeWidth;
          u.strokeRect(maze.bounds.x, maze.bounds.y, maze.bounds.width, maze.bounds.height);
        }
      } else {
        u.stroke(p.cellsPath);
      }
    }

    if (style.walled) {
      u.strokeStyle = this.scheme.wall;
      u.lineWidth = maze.wallWidth;
      u.stroke(p.fullPath);
    }
    u.strokeStyle = this.scheme.path;
    u.lineWidth = this.lineWidth;
    u.stroke(p.fullPath);

    const o = this.overCtx;
    this.place(o, view);
    o.lineCap = 'butt';
    this.painted = new Array(walkerCount).fill(0);
    if (p.pieces) {
      // A cut has a soft edge, which would leave a hairline of wall across
      // the strand on top. So the backing covers the strand beneath with
      // half a pixel to spare, and the line runs on a pixel past that.
      const pixel = 1 / (this.scale * view.dpr);
      this.bands = p.pieces.map(({ under }) => ({
        backing: bandPath(p, under, maze.wallWidth + pixel),
        line: bandPath(p, under, maze.wallWidth + pixel * 3),
      }));
      p.pieces.forEach((_, i) => this.drawPiece(i));
    }
    for (const [a, b] of p.pieces ? [] : p.over) {
      o.beginPath();
      traceRange(o, p, a, b);
      o.strokeStyle = style.backing(this.scheme);
      o.lineWidth = style.backingWidth(maze);
      o.stroke();
      o.strokeStyle = this.scheme.path;
      o.lineWidth = this.lineWidth;
      o.stroke();
    }

    if (style.glowWidth) {
      const g = this.glowCtx;
      this.place(g, view);
      g.lineCap = 'round';
      g.lineWidth = style.glowWidth(maze);
      this.layers.glow.style.filter = `blur(${(style.glowWidth(maze) * this.scale * 0.7).toFixed(2)}px)`;
    }

    this.place(this.dotsUnderCtx, view);
    this.place(this.dotsOverCtx, view);
  }

  /** Paints whatever each dot has newly covered; returns whether anything was. */
  protected extendTrails(walkers: number[]): boolean {
    const { p } = this;
    const { maze } = p;
    const u = this.underCtx;
    const o = this.overCtx;
    // Start each new stretch a little behind the last so no seam shows.
    const overlap = maze.tubeWidth * 0.5;
    let extended = false;

    // In order, so a later dot's colour lands on top of an earlier one's.
    for (let k = 0; k < walkers.length; k++) {
      const to = walkers[k];
      if (to <= this.painted[k]) continue;
      const from = Math.max(0, this.painted[k] - overlap);

      u.lineCap = 'round';
      u.lineWidth = this.lineWidth;
      u.strokeStyle = this.scheme.trail[k];
      u.beginPath();
      traceRange(u, p, from, to);
      u.stroke();

      if (this.style.glowWidth) {
        const g = this.glowCtx;
        g.strokeStyle = this.scheme.trail[k];
        g.beginPath();
        traceRange(g, p, from, to);
        g.stroke();
      }

      o.lineWidth = this.lineWidth;
      o.strokeStyle = this.scheme.trail[k];
      this.painted[k] = to;
      extended = true;
      if (p.pieces) {
        this.extendOverPieces(k, from, to);
        continue;
      }
      for (const [a, b] of p.over) {
        const start = Math.max(a, from);
        const end = Math.min(b, to);
        if (end <= start) continue;
        o.beginPath();
        traceRange(o, p, start, end);
        o.stroke();
      }
    }
    return extended;
  }

  /** The colour of a room `s` along the walk. */
  protected roomColour(s: number | null, walkers: number[]): string {
    const reached = s === null ? 0 : walkers.filter((walker) => walker > 0 && walker >= s).length;
    return reached ? this.scheme.trail[reached - 1] : this.scheme.path;
  }

  /** The colour of dot `k`. */
  protected dotColour(k: number): string {
    return this.scheme.dots[k];
  }

  /** Called before a room's ring is painted over the last one. */
  protected cleanRing(_room: Room): void {}

  /** Rooms sit on top of the path and take the colour of the trail that has
   * reached them. Repainted whenever a trail grows, since the path runs
   * through them. */
  protected drawRooms(walkers: number[]): void {
    const ctx = this.underCtx;
    const ring = this.style.rooms === 'ring';
    for (const room of this.p.maze.rooms) {
      const colour = this.roomColour(room.s, walkers);
      if (ring) {
        this.cleanRing(room);
        ctx.fillStyle = this.style.room(this.scheme);
        ctx.strokeStyle = colour;
        ctx.lineWidth = this.lineWidth;
        ctx.beginPath();
        ctx.arc(room.x, room.y, room.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (this.style.glowWidth) {
          // The path ends at the room's centre; its light stops at the ring.
          const g = this.glowCtx;
          g.save();
          g.globalCompositeOperation = 'destination-out';
          g.beginPath();
          g.arc(room.x, room.y, room.r, 0, Math.PI * 2);
          g.fill();
          g.restore();
          if (colour === this.scheme.path) continue;
          g.strokeStyle = colour;
          g.beginPath();
          g.arc(room.x, room.y, room.r, 0, Math.PI * 2);
          g.stroke();
        }
        continue;
      }
      ctx.fillStyle = this.scheme.wall;
      ctx.beginPath();
      ctx.arc(room.x, room.y, room.rOuter, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(room.x, room.y, room.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** Erases last frame's dots from a dot layer and draws this frame's. */
  protected drawDots(ctx: CanvasRenderingContext2D, dots: Dot[], view: Viewport): void {
    const previous = this.dirty.get(ctx);
    if (previous?.length) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (const [x, y, w, h] of previous) ctx.clearRect(x, y, w, h);
      ctx.restore();
    }

    const { tubeWidth } = this.p.maze;
    const pixelsPerUnit = this.scale * view.dpr;
    const radius = this.style.dotRadius(this.p.maze);
    const blur = tubeWidth * 1.6 * pixelsPerUnit;
    // Generous: a blurred shadow reaches well past its nominal radius.
    const reach = Math.ceil(radius * pixelsPerUnit + blur * 2 + 2);
    const rects: [number, number, number, number][] = [];

    ctx.save();
    ctx.shadowBlur = blur; // device pixels; ignores the transform
    for (const { s, k } of dots) {
      const [x, y] = pointAt(this.p, s);
      ctx.fillStyle = this.dotColour(k);
      ctx.shadowColor = this.dotColour(k);
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
      const px = (this.offsetX + x * this.scale) * view.dpr;
      const py = (this.offsetY + y * this.scale) * view.dpr;
      rects.push([Math.floor(px - reach), Math.floor(py - reach), reach * 2 + 1, reach * 2 + 1]);
    }
    ctx.restore();
    if (ctx === this.dotsOverCtx) for (const { s } of dots) this.coverDot(ctx, s);
    this.dirty.set(ctx, rects);
  }

  /** Cuts away whatever of a dot at `s` lies beneath another strand. */
  protected coverDot(ctx: CanvasRenderingContext2D, s: number): void {
    const { p } = this;
    const reach = p.maze.tubeWidth * 2;
    p.pieces?.forEach(({ over, under }, i) => {
      if (!under.some(([a, b]) => s > a - reach && s < b + reach)) return;
      this.within(this.bands[i].backing, ctx, () => {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.lineWidth = this.style.backingWidth(p.maze);
        ctx.beginPath();
        for (const [a, b] of over) traceRange(ctx, p, a, b);
        ctx.stroke();
      });
    });
  }
}
