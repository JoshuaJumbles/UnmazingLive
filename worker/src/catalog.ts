import type { MazeSummary } from '@unmazing-live/shared';

/**
 * The mazes, as stored. Channels schedule from the published summaries;
 * clients fetch a full record when one is about to be shown.
 */

interface SummaryRow {
  id: string;
  title: string;
  width: number;
  height: number;
  tube_width: number;
  length: number;
  closed: number;
}

/** How long a listing is reused within one isolate. A channel asks at
 * every phase change, and the list changes a few times a week. */
const FRESH_FOR_MS = 15_000;
let recent: { at: number; mazes: MazeSummary[] } | null = null;

/** Every published maze, oldest first. */
export async function loadCatalog(db: D1Database): Promise<MazeSummary[]> {
  if (recent && Date.now() - recent.at < FRESH_FOR_MS) return recent.mazes;
  const { results } = await db
    .prepare(
      `SELECT id, title, width, height, tube_width, length, closed
       FROM mazes WHERE status = 'published' ORDER BY created_at, id`,
    )
    .all<SummaryRow>();
  const mazes = results.map((row) => ({
    id: row.id,
    title: row.title,
    width: row.width,
    height: row.height,
    tubeWidth: row.tube_width,
    length: row.length,
    closed: row.closed === 1,
  }));
  recent = { at: Date.now(), mazes };
  return mazes;
}

/** A published maze's full record, as the JSON text it was stored as. */
export async function loadRecord(db: D1Database, id: string): Promise<string | null> {
  const row = await db
    .prepare(`SELECT record FROM mazes WHERE id = ? AND status = 'published'`)
    .bind(id)
    .first<{ record: string }>();
  return row?.record ?? null;
}
