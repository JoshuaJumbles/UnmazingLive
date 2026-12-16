#!/usr/bin/env node
// Fills an empty maze database from mazes/records, publishing every maze.
// For setting up a new database (a fresh checkout's local one, or a new
// deployment); day to day, mazes arrive through the service itself.
//
// Usage: npm run seed              the local dev database
//        npm run seed -- --remote  the deployed one
//        add --force to replace mazes that are already there

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RECORDS_DIR = join(ROOT, 'mazes/records');
const DATABASE = 'unmazing-live';
const where = process.argv.includes('--remote') ? '--remote' : '--local';
const force = process.argv.includes('--force');

// D1 refuses a statement over 100 KB, and a large maze's record is bigger
// than that, so a record goes in as a row and then a few appends.
const CHUNK = 60_000;

const d1 = (...args) =>
  execFileSync('npx', ['wrangler', 'd1', 'execute', DATABASE, where, ...args], {
    cwd: join(ROOT, 'worker'),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });

const quote = (text) => `'${String(text).replaceAll("'", "''")}'`;
const naturalOrder = (a, b) => a.localeCompare(b, undefined, { numeric: true });
const files = readdirSync(RECORDS_DIR).filter((f) => f.endsWith('.json')).sort(naturalOrder);

const [{ results }] = JSON.parse(d1('--json', '--command', 'SELECT count(*) AS n FROM mazes'));
if (results[0].n > 0 && !force) {
  console.error(`The ${where.slice(2)} database already has ${results[0].n} mazes. Pass --force to replace the seeded ones.`);
  process.exit(1);
}

const statements = [];
files.forEach((file, index) => {
  const text = readFileSync(join(RECORDS_DIR, file), 'utf8').trim();
  const maze = JSON.parse(text);
  statements.push(`DELETE FROM mazes WHERE id = ${quote(maze.id)};`);
  statements.push(
    `INSERT INTO mazes (id, title, status, width, height, tube_width, length, closed, loop_count, record, created_at) VALUES (` +
      `${quote(maze.id)}, ${quote(maze.title)}, 'published', ${maze.width}, ${maze.height}, ${maze.tubeWidth}, ` +
      `${maze.length}, ${maze.closed ? 1 : 0}, ${maze.loops?.length ?? 1}, '', ${1_700_000_000_000 + index});`,
  );
  for (let at = 0; at < text.length; at += CHUNK) {
    statements.push(`UPDATE mazes SET record = record || ${quote(text.slice(at, at + CHUNK))} WHERE id = ${quote(maze.id)};`);
  }
});

const sqlPath = join(mkdtempSync(join(tmpdir(), 'unmazing-seed-')), 'seed.sql');
writeFileSync(sqlPath, statements.join('\n') + '\n');
d1('--yes', '--file', sqlPath);

const [{ results: check }] = JSON.parse(
  d1('--json', '--command', 'SELECT count(*) AS n, sum(json_valid(record)) AS valid FROM mazes'),
);
console.log(`Seeded ${files.length} mazes into the ${where.slice(2)} database (${check[0].n} rows, ${check[0].valid} valid records).`);
