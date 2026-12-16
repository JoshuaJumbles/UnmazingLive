import { IngestError, ingestSvg, loopsOf, type Maze, type MazeSummary } from '@unmazing-live/shared';
import { forgetCatalog, type SummaryRow, summaryOf } from './catalog';
import type { Env } from './channelDurableObject';
import { handleAdminSchemes } from './schemes';

/**
 * The admin API: everything that changes what the service plays. Mazes
 * arrive as TubeTiles SVG exports, become drafts, and join the live
 * playlist only when published.
 *
 *   GET    /admin/mazes                 every maze, drafts included
 *   POST   /admin/mazes?name=Maze 73    upload an SVG (the body) as a draft;
 *                                       &replace=1 to overwrite the same name
 *   PUT    /admin/mazes/:id/title       rename it (the body is the new title)
 *   GET    /admin/mazes/:id.json        its record, whatever its status
 *   GET    /admin/mazes/:id/source      the SVG it was made from
 *   POST   /admin/mazes/:id/publish     into the live playlist
 *   POST   /admin/mazes/:id/unpublish   out of it, back to a draft
 *   DELETE /admin/mazes/:id             gone for good
 *
 * Colour schemes have their own routes under /admin/schemes: see
 * schemes.ts.
 *
 * Every route needs `Authorization: Bearer <ADMIN_TOKEN>`.
 */

export interface AdminMaze extends MazeSummary {
  status: 'draft' | 'published';
  createdAt: number;
  /** How many separate loops (or paths) it is made of. */
  loopCount: number;
}

interface AdminRow extends SummaryRow {
  status: 'draft' | 'published';
  created_at: number;
  loop_count: number;
}

/** D1 will not store a value over 2 MB; stay clear of it. */
const MAX_BYTES = 1_900_000;
const MAX_TITLE = 60;
const COLUMNS = 'id, title, width, height, tube_width, length, closed, status, created_at, loop_count';

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
const fail = (status: number, error: string) => json({ error }, status);

const entryOf = (row: AdminRow): AdminMaze => ({
  ...summaryOf(row),
  status: row.status,
  createdAt: row.created_at,
  loopCount: row.loop_count,
});

/** "Maze 73.svg" → "maze-73": the id a maze is known by everywhere. */
export function mazeIdFrom(name: string): string | null {
  const id = name
    .replace(/\.svg$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return id || null;
}

/** Names that say nothing about the maze: what a phone's share sheet and
 * TubeTiles call a file when nobody has named it. */
const GENERIC = /^(image|photo|file|document|drawing|untitled|svg|(tubetiles )?maze)([ _-]*\(?\d+\)?)?$/i;
/** TubeTiles numbers the mazes saved in it, so these are real names. */
const NUMBERED = /^maze \d+$/i;
const isGeneric = (name: string) => !name || (GENERIC.test(name) && !NUMBERED.test(name));

const unescapeXml = (text: string) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&(apos|#39);/g, "'")
    .replace(/&amp;/g, '&');

/**
 * What to call an upload: its file's name; if that says nothing, the name
 * TubeTiles wrote inside; if the maze was never named, null.
 */
export function nameFrom(fileName: string | null, source: string): string | null {
  const given = (fileName ?? '').replace(/\.svg$/i, '').trim();
  if (!isGeneric(given)) return given;
  const inside = unescapeXml(source.match(/<title>([^<]*)<\/title>/)?.[1] ?? '').trim();
  return isGeneric(inside) ? null : inside;
}

/** The first "Untitled N" whose id is not in use. */
export function untitledName(taken: Iterable<string>): string {
  const ids = new Set(taken);
  let n = 1;
  while (ids.has(`untitled-${n}`)) n++;
  return `Untitled ${n}`;
}

/** Whether a request carries the admin token. Never true when none is set. */
export function isAdmin(request: Request, env: Pick<Env, 'ADMIN_TOKEN'>): boolean {
  const given = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!env.ADMIN_TOKEN || !given) return false;
  // Compare digests of equal length, so the time taken says nothing about
  // how much of a guess was right.
  const encode = (text: string) => new TextEncoder().encode(text);
  const a = encode(given);
  const b = encode(env.ADMIN_TOKEN);
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

export async function handleAdmin(request: Request, env: Env, url: URL): Promise<Response> {
  if (!isAdmin(request, env)) return fail(401, 'unauthorized');
  const db = env.DB;
  const { method } = request;

  if (url.pathname.startsWith('/admin/schemes')) return handleAdminSchemes(request, db, url);

  if (url.pathname === '/admin/mazes' && method === 'GET') {
    const { results } = await db.prepare(`SELECT ${COLUMNS} FROM mazes ORDER BY created_at, id`).all<AdminRow>();
    return json({ mazes: results.map(entryOf) });
  }

  if (url.pathname === '/admin/mazes' && method === 'POST') return upload(request, db, url);

  const [, id, action] = url.pathname.match(/^\/admin\/mazes\/([a-z0-9-]+?)(\.json|\/source|\/title|\/publish|\/unpublish)?$/) ?? [];
  if (!id) return fail(404, 'not found');

  if (action === '.json' && method === 'GET') {
    const row = await db.prepare('SELECT record FROM mazes WHERE id = ?').bind(id).first<{ record: string }>();
    if (!row) return fail(404, 'no such maze');
    return new Response(row.record, {
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' },
    });
  }

  if (action === '/source' && method === 'GET') {
    const row = await db.prepare('SELECT source FROM mazes WHERE id = ?').bind(id).first<{ source: string | null }>();
    if (!row?.source) return fail(404, 'no source kept for this maze');
    return new Response(row.source, {
      headers: { 'Content-Type': 'image/svg+xml', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' },
    });
  }

  if (action === '/title' && method === 'PUT') {
    const title = (await request.text()).trim();
    if (!title) return fail(400, 'The maze needs a name.');
    if (title.length > MAX_TITLE) return fail(400, `A name can be at most ${MAX_TITLE} characters.`);
    const stored = await db.prepare('SELECT record FROM mazes WHERE id = ?').bind(id).first<{ record: string }>();
    if (!stored) return fail(404, 'no such maze');
    // Only the title: the id is the maze's address, and stays.
    const record = JSON.stringify({ ...(JSON.parse(stored.record) as Maze), title });
    const row = await db
      .prepare(`UPDATE mazes SET title = ?, record = ? WHERE id = ? RETURNING ${COLUMNS}`)
      .bind(title, record, id)
      .first<AdminRow>();
    if (!row) return fail(404, 'no such maze');
    forgetCatalog();
    return json({ maze: entryOf(row) });
  }

  if ((action === '/publish' || action === '/unpublish') && method === 'POST') {
    const status = action === '/publish' ? 'published' : 'draft';
    const row = await db
      .prepare(`UPDATE mazes SET status = ? WHERE id = ? RETURNING ${COLUMNS}`)
      .bind(status, id)
      .first<AdminRow>();
    if (!row) return fail(404, 'no such maze');
    forgetCatalog();
    return json({ maze: entryOf(row) });
  }

  if (!action && method === 'DELETE') {
    const { meta } = await db.prepare('DELETE FROM mazes WHERE id = ?').bind(id).run();
    if (!meta.changes) return fail(404, 'no such maze');
    forgetCatalog();
    return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
  }

  return fail(404, 'not found');
}

async function upload(request: Request, db: D1Database, url: URL): Promise<Response> {
  const source = await request.text();
  if (source.length > MAX_BYTES) return fail(413, 'That file is too large.');

  let name = nameFrom(url.searchParams.get('name'), source);
  if (!name) {
    const { results } = await db.prepare(`SELECT id FROM mazes WHERE id LIKE 'untitled-%'`).all<{ id: string }>();
    name = untitledName(results.map((row) => row.id));
  }
  const id = mazeIdFrom(name);
  if (!id) return fail(400, 'The maze needs a name.');

  let record: string;
  let maze;
  try {
    maze = ingestSvg(source, id);
    maze.title = name;
    record = JSON.stringify(maze);
  } catch (error) {
    if (error instanceof IngestError) return fail(422, error.message);
    throw error;
  }
  if (record.length > MAX_BYTES) return fail(422, 'This maze is too detailed to store.');

  const existing = await db.prepare('SELECT status FROM mazes WHERE id = ?').bind(id).first<{ status: string }>();
  if (existing && url.searchParams.get('replace') !== '1') {
    return fail(409, `There is already a maze called ${name}.`);
  }

  // A replacement keeps its place in the order and its status: fixing a
  // published maze should not take it off air.
  const row = await db
    .prepare(
      `INSERT INTO mazes (id, title, status, width, height, tube_width, length, closed, record, source, created_at, loop_count)
       VALUES (?1, ?2, 'draft', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
       ON CONFLICT (id) DO UPDATE SET
         title = excluded.title, width = excluded.width, height = excluded.height,
         tube_width = excluded.tube_width, length = excluded.length, closed = excluded.closed,
         record = excluded.record, source = excluded.source, loop_count = excluded.loop_count
       RETURNING ${COLUMNS}`,
    )
    .bind(
      id,
      maze.title,
      maze.width,
      maze.height,
      maze.tubeWidth,
      maze.length,
      maze.closed ? 1 : 0,
      record,
      source,
      Date.now(),
      loopsOf(maze).length,
    )
    .first<AdminRow>();
  forgetCatalog();
  return json({ maze: entryOf(row!) }, existing ? 200 : 201);
}
