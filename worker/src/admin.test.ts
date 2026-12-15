/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { IngestError, ingestSvg } from '@unmazing-live/shared';
import { isAdmin, mazeIdFrom } from './admin';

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
    const two = read('source/maze-37.svg').replace(
      /(<g id="tubes"[^>]*>)/,
      '$1\n    <path d="M0 0 L1 1"/>',
    );
    expect(() => ingestSvg(two, 'x')).toThrow(/single path; this one has 2/);
  });
});

describe('maze ids', () => {
  it('come from the file name', () => {
    expect(mazeIdFrom('Maze 73.svg')).toBe('maze-73');
    expect(mazeIdFrom('  Spiral (v2) FINAL.SVG')).toBe('spiral-v2-final');
    expect(mazeIdFrom('***')).toBeNull();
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
