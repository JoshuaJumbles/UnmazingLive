/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { gradientColours, gradientOf, IngestError, ingestSvg, loopsOf, overPieces, parseScheme, SchemeError, schemeProblems, SCHEMES, type Maze } from '@unmazing-live/shared';
import { isAdmin, mazeIdFrom, nameFrom, untitledName } from './admin';
import { presetFor } from './presets';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../mazes');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

describe('ingest', () => {
  it('makes the same record from every source maze as the one on file', () => {
    const sources = readdirSync(join(root, 'source')).filter((file) => file.endsWith('.svg'));
    expect(sources.length).toBeGreaterThan(0);
    for (const file of sources) {
      const id = file.replace(/\.svg$/, '');
      const made = ingestSvg(read(`source/${file}`), id);
      expect(JSON.stringify(made)).toBe(read(`records/${id}.json`).trim());
    }
  });

  it('says what is wrong with a file it cannot use', () => {
    expect(() => ingestSvg('<svg></svg>', 'x')).toThrow(IngestError);
    const none = read('source/maze-37.svg').replace(/(<g id="tubes"[^>]*>)[\s\S]*?\n  <\/g>/, '$1\n  </g>');
    expect(() => ingestSvg(none, 'x')).toThrow(/no path/);
  });
});

describe('crossings cut to the strand beneath', () => {
  const maze = JSON.parse(read('records/maze-237.json')) as Maze;

  it('keep what each is cut to, in drawing order', () => {
    expect(maze.crossings).toHaveLength(97);
    expect(maze.unders).toHaveLength(97);
    const starts = maze.crossings.map(([a]) => a);
    expect(starts).not.toEqual([...starts].sort((a, b) => a - b));
  });

  it('put a strand that starts on a loop\'s seam in that loop', () => {
    // It starts where the third loop does, not where the fourth does.
    const { crossings, loops } = JSON.parse(read('records/maze-221.json')) as Maze;
    expect(crossings.filter(([a]) => a === loops![2].s)).toHaveLength(1);
    const ends = loops!.map(({ s, length }) => s + length);
    expect(crossings.every(([a]) => ends.every((end) => Math.abs(a - end) > 0.02 || loops!.some(({ s }) => s === a)))).toBe(true);
  });

  it('are refused, not dropped, when they cannot be read', () => {
    const source = read('source/maze-237.svg');
    expect(() => ingestSvg(source.replaceAll('<g clip-path=', '<g mask='), 'x')).toThrow(/crossings/);
    expect(() => ingestSvg(source.replace('id="crossing-5"', 'id="other"'), 'x')).toThrow(/1 crossing/);
  });
});

describe('mazes with several loops', () => {
  /** An export of square loops, each given as [centre x, centre y, side], in a 200 × 200 maze. */
  const squares = (...loops: [number, number, number][]) =>
    ingestSvg(
      `<svg viewBox="0 0 200 200">
  <g id="walls" stroke-width="6">
  </g>
  <g id="tubes" stroke-width="4">
${loops
  .map(([x, y, side]) => {
    const h = side / 2;
    return `    <path d="M${x - h} ${y - h} L${x + h} ${y - h} L${x + h} ${y + h} L${x - h} ${y + h} Z"/>`;
  })
  .join('\n')}
  </g>
</svg>`,
      'x',
    );
  /** The middle of each loop, in walking order. */
  const middles = (maze: Maze) =>
    loopsOf(maze).map(({ start }) => {
      const [x0, y0, , , x1, y1] = maze.points.slice(start * 2);
      return [(x0 + x1) / 2, (y0 + y1) / 2];
    });

  it('go from smallest to largest', () => {
    expect(loopsOf(squares([100, 100, 90], [40, 40, 10], [150, 150, 30])).map(({ length }) => length)).toEqual([40, 120, 360]);
  });

  it('sweep clockwise from the top when they are the same size', () => {
    const [top, right, bottom, left] = [[100, 30], [170, 100], [100, 170], [30, 100]];
    const maze = squares([30, 100, 20], [100, 170, 20], [100, 30, 20], [170, 100, 20]);
    expect(middles(maze)).toEqual([top, right, bottom, left]);
  });

  it('treat a hair left of straight up as straight up', () => {
    expect(middles(squares([170, 100, 20], [99.9, 30, 20]))[0]).toEqual([99.9, 30]);
  });

  it('put a centred loop first, and go outwards in one direction', () => {
    const maze = squares([100, 20, 20], [100, 60, 20], [100, 100, 20]);
    expect(middles(maze)).toEqual([[100, 100], [100, 60], [100, 20]]);
  });

  it('are stored end to end, and their crossings stay within a loop', () => {
    for (const id of ['maze-48', 'maze-110']) {
      const maze = JSON.parse(read(`records/${id}.json`)) as Maze;
      const loops = loopsOf(maze);
      expect(loops.length).toBeGreaterThan(1);
      loops.forEach((loop, i) => {
        const next = loops[i + 1] ?? { s: maze.length, start: maze.points.length / 2 };
        expect(loop.s + loop.length).toBeCloseTo(next.s, 6);
        expect(loop.start + loop.count).toBe(next.start);
      });
      for (const [a, b] of overPieces(maze)) {
        const within = loops.some(({ s, length }) => a >= s - 0.02 && b <= s + length + 0.02);
        expect(within).toBe(true);
        expect(b - a).toBeLessThan(maze.tubeWidth * 10);
      }
    }
  });
});

describe('maze ids', () => {
  it('come from the file name', () => {
    expect(mazeIdFrom('Maze 73.svg')).toBe('maze-73');
    expect(mazeIdFrom('  Spiral (v2) FINAL.SVG')).toBe('spiral-v2-final');
    expect(mazeIdFrom('***')).toBeNull();
  });

  it('fall back to the name inside the file when the file name says nothing', () => {
    const titled = '<svg><title>Fish &amp; chips</title></svg>';
    expect(nameFrom('Maze 73.svg', titled)).toBe('Maze 73');
    for (const generic of ['Image', 'image.svg', 'Image 2', 'TubeTiles maze.svg', 'TubeTiles maze 3.svg', 'Untitled (1).svg', '', null]) {
      expect(nameFrom(generic, titled)).toBe('Fish & chips');
      expect(nameFrom(generic, '<svg></svg>')).toBeNull();
    }
    expect(nameFrom('Image', '<svg><title>Maze 12</title></svg>')).toBe('Maze 12');
    expect(nameFrom('Imaginary.svg', titled)).toBe('Imaginary');
  });

  it('number the mazes nobody named', () => {
    expect(untitledName([])).toBe('Untitled 1');
    expect(untitledName(['untitled-1', 'untitled-3'])).toBe('Untitled 2');
  });
});

describe('admin token', () => {
  const asking = (header?: string) => new Request('https://api.test/admin/mazes', { headers: header ? { Authorization: header } : {} });

  it('lets the right token in and nothing else', () => {
    const env = { ADMIN_TOKEN: 'correct-horse' };
    expect(isAdmin(asking('Bearer correct-horse'), env)).toBe(true);
    expect(isAdmin(asking('Bearer correct-hors'), env)).toBe(false);
    expect(isAdmin(asking('Bearer wrong-horse!!'), env)).toBe(false);
    expect(isAdmin(asking('correct-horse'), env)).toBe(false);
    expect(isAdmin(asking(), env)).toBe(false);
  });

  it('lets nobody in when no token is set', () => {
    expect(isAdmin(asking('Bearer '), {})).toBe(false);
    expect(isAdmin(asking('Bearer undefined'), {})).toBe(false);
  });
});

describe('colour schemes', () => {
  it('built-in schemes keep the brightness rule and survive a round trip', () => {
    for (const scheme of SCHEMES) {
      expect(schemeProblems(scheme)).toEqual([]);
      expect(parseScheme(JSON.parse(JSON.stringify(scheme)), scheme.id)).toEqual(scheme);
    }
  });

  it('names what breaks the rule', () => {
    const [classic] = SCHEMES;
    expect(schemeProblems({ ...classic, trail: ['#ffffff', '#f6e32e', '#f2282e'] })).toHaveLength(3);
    expect(schemeProblems({ ...classic, path: '#f0f0f0' })).toEqual([
      'The finished trail should be clearly brighter than the unwalked path.',
    ]);
    expect(schemeProblems({ ...classic, path: '#18181b' })).toEqual(['The unwalked path is too close to the background to see.']);
  });

  it('accepts only colours in the forms the renderers read', () => {
    const [classic] = SCHEMES;
    expect(() => parseScheme({ ...classic, wall: 'red' }, 'x')).toThrow(SchemeError);
    expect(() => parseScheme({ ...classic, cell: 'url(javascript:1)' }, 'x')).toThrow(SchemeError);
    expect(() => parseScheme({ ...classic, trail: ['#000000'] }, 'x')).toThrow(/three trail/);
    expect(() => parseScheme({ ...classic, title: ' ' }, 'x')).toThrow(/needs a name/);
    expect(parseScheme({ ...classic, wall: '#ABCDEF', extra: 1 }, 'mine')).toEqual({ ...classic, id: 'mine', wall: '#abcdef' });
  });

  it('a gradient of its own is optional, checked, and kept apart from the path', () => {
    const classic = SCHEMES[0];
    expect(gradientOf(classic)).toEqual(classic.trail);
    const own = parseScheme({ ...classic, gradient: ['#FF8800', '#22ccff'] }, 'classic');
    expect(gradientOf(own)).toEqual(['#ff8800', '#22ccff']);
    expect(schemeProblems(own)).toEqual([]);
    expect(parseScheme({ ...classic, gradient: null }, 'classic')).toEqual(classic);
    for (const gradient of [['#ffffff'], Array(7).fill('#ffffff'), ['#ffffff', 'red'], 'red']) {
      expect(() => parseScheme({ ...classic, gradient }, 'x')).toThrow(SchemeError);
    }
    expect(schemeProblems({ ...classic, gradient: ['#ffffff', classic.path] })).toEqual([
      'Every gradient colour should be brighter than the unwalked path.',
    ]);
  });

  it('a gradient passes exactly through its colours', () => {
    const colours = gradientColours(['#f2282e', '#f6e32e', '#ffffff'], 129);
    expect([colours[0], colours[64], colours[128]]).toEqual(['#f2282e', '#f6e32e', '#ffffff']);
    expect(new Set(colours).size).toBeGreaterThan(120);
  });

  it('a channel rotates through the published schemes', () => {
    expect(presetFor('main', [], ['dusk', 'tide'])?.schemeIds).toEqual(['dusk', 'tide']);
    expect(presetFor('main', [], [])?.schemeIds).toEqual(['classic']);
    expect(presetFor('main', [])?.schemeIds).toEqual(SCHEMES.map((scheme) => scheme.id));
  });
});
