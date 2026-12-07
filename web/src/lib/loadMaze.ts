import type { Maze } from '@unmazing-live/shared';
import { prepareMaze, type PreparedMaze } from '../render/prepare';

const cache = new Map<string, Promise<PreparedMaze>>();
const ready = new Map<string, PreparedMaze>();

/** Fetches and prepares a maze once; later calls share the same promise. */
export function loadMaze(id: string): Promise<PreparedMaze> {
  let pending = cache.get(id);
  if (!pending) {
    pending = fetch(`/mazes/${id}.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`maze ${id}: ${res.status}`);
        return res.json() as Promise<Maze>;
      })
      .then(prepareMaze)
      .then((maze) => {
        ready.set(id, maze);
        return maze;
      });
    pending.catch(() => cache.delete(id));
    cache.set(id, pending);
  }
  return pending;
}

/** A maze that has already finished loading, or null — for the frame loop,
 * which cannot wait. */
export function peekMaze(id: string): PreparedMaze | null {
  return ready.get(id) ?? null;
}
