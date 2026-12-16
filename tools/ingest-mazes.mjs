#!/usr/bin/env node
// Turns the TubeTiles SVG exports in mazes/source into the maze records in
// mazes/records, which are what a fresh database is seeded from
// (tools/seed-mazes.mjs). The running service ingests uploads itself, with
// the same code: shared/src/ingest.ts.
//
// Usage: node tools/ingest-mazes.mjs

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ingestSvg } from '../shared/src/ingest.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_DIR = join(ROOT, 'mazes/source');
const OUT_DIR = join(ROOT, 'mazes/records');

const naturalOrder = (a, b) => a.localeCompare(b, undefined, { numeric: true });
const files = readdirSync(SOURCE_DIR).filter((f) => f.endsWith('.svg')).sort(naturalOrder);
mkdirSync(OUT_DIR, { recursive: true });

for (const file of files) {
  const maze = ingestSvg(readFileSync(join(SOURCE_DIR, file), 'utf8'), file.replace(/\.svg$/, ''));
  writeFileSync(join(OUT_DIR, `${maze.id}.json`), JSON.stringify(maze));
  console.log(
    `${maze.id.padEnd(9)} ${maze.loops ? `${maze.loops.length} loops` : maze.closed ? 'loop' : 'path'}  length ${String(Math.round(maze.length)).padStart(6)}` +
      `  ${String(maze.points.length / 2).padStart(5)} pts  ${String(maze.crossings.length).padStart(3)} crossings  ${maze.rooms.length} rooms`,
  );
}

console.log(`\n${files.length} mazes → mazes/records. \`npm run seed\` loads them into a fresh database.`);
