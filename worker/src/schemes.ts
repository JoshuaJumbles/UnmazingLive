import { parseScheme, schemeProblems, SchemeError, type ColorScheme } from '@unmazing-live/shared';
import { mazeIdFrom } from './admin';

/**
 * The colour schemes, as stored. A channel rotates through the published
 * ones; clients fetch them to learn the colours. The schemes built into
 * shared/src/scheme.ts are only what a client falls back to.
 *
 * Admin routes (all behind the admin token, see admin.ts):
 *
 *   GET    /admin/schemes               every scheme, drafts included
 *   PUT    /admin/schemes/:id           create or change one (JSON body)
 *   POST   /admin/schemes/:id/publish   into the rotation
 *   POST   /admin/schemes/:id/unpublish out of it
 *   DELETE /admin/schemes/:id           gone for good
 */

export interface AdminScheme extends ColorScheme {
  status: 'draft' | 'published';
  createdAt: number;
}

interface Row {
  id: string;
  status: 'draft' | 'published';
  scheme: string;
  created_at: number;
}

/** Reused within one isolate for as long as the maze list: see catalog.ts. */
const FRESH_FOR_MS = 15_000;
let recent: { at: number; schemes: ColorScheme[] } | null = null;

/** A stored scheme, or null if what is stored no longer reads as one. */
function read(row: Row): ColorScheme | null {
  try {
    return parseScheme(JSON.parse(row.scheme), row.id);
  } catch {
    return null;
  }
}

/** Every published scheme, oldest first. */
export async function loadSchemes(db: D1Database): Promise<ColorScheme[]> {
  if (recent && Date.now() - recent.at < FRESH_FOR_MS) return recent.schemes;
  const { results } = await db
    .prepare(`SELECT id, status, scheme, created_at FROM schemes WHERE status = 'published' ORDER BY created_at, id`)
    .all<Row>();
  const schemes = results.map(read).filter((scheme): scheme is ColorScheme => scheme !== null);
  recent = { at: Date.now(), schemes };
  return schemes;
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
const fail = (status: number, error: string) => json({ error }, status);

const entryOf = (row: Row): AdminScheme | null => {
  const scheme = read(row);
  return scheme && { ...scheme, status: row.status, createdAt: row.created_at };
};

/** The caller has already been checked for the admin token. */
export async function handleAdminSchemes(request: Request, db: D1Database, url: URL): Promise<Response> {
  const { method } = request;

  if (url.pathname === '/admin/schemes' && method === 'GET') {
    const { results } = await db.prepare('SELECT id, status, scheme, created_at FROM schemes ORDER BY created_at, id').all<Row>();
    return json({ schemes: results.map(entryOf).filter(Boolean) });
  }

  const [, id, action] = url.pathname.match(/^\/admin\/schemes\/([a-z0-9-]+?)(\/publish|\/unpublish)?$/) ?? [];
  if (!id || mazeIdFrom(id) !== id) return fail(404, 'not found');
  const existing = await db.prepare('SELECT id, status, scheme, created_at FROM schemes WHERE id = ?').bind(id).first<Row>();

  if (!action && method === 'PUT') {
    let scheme: ColorScheme;
    try {
      scheme = parseScheme(await request.json(), id);
    } catch (error) {
      return fail(422, error instanceof SchemeError ? error.message : 'That is not a colour scheme.');
    }
    // Viewers see a published scheme as soon as it changes, so it has to
    // keep the rule at every save; a draft can be anything.
    const problems = schemeProblems(scheme);
    if (existing?.status === 'published' && problems.length > 0) return fail(422, problems[0]);
    const row = await db
      .prepare(
        `INSERT INTO schemes (id, title, status, scheme, created_at) VALUES (?1, ?2, 'draft', ?3, ?4)
         ON CONFLICT (id) DO UPDATE SET title = excluded.title, scheme = excluded.scheme
         RETURNING id, status, scheme, created_at`,
      )
      .bind(id, scheme.title, JSON.stringify(scheme), Date.now())
      .first<Row>();
    recent = null;
    return json({ scheme: entryOf(row!) }, existing ? 200 : 201);
  }

  if (!existing) return fail(404, 'no such scheme');

  if ((action === '/publish' || action === '/unpublish') && method === 'POST') {
    if (action === '/publish') {
      const scheme = read(existing);
      const problems = scheme ? schemeProblems(scheme) : ['This scheme can no longer be read.'];
      if (problems.length > 0) return fail(422, problems[0]);
    }
    const row = await db
      .prepare('UPDATE schemes SET status = ? WHERE id = ? RETURNING id, status, scheme, created_at')
      .bind(action === '/publish' ? 'published' : 'draft', id)
      .first<Row>();
    recent = null;
    return json({ scheme: entryOf(row!) });
  }

  if (!action && method === 'DELETE') {
    await db.prepare('DELETE FROM schemes WHERE id = ?').bind(id).run();
    recent = null;
    return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
  }

  return fail(404, 'not found');
}
