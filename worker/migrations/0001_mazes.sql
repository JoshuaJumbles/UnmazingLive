-- Every maze the service knows about. `record` is the full maze as clients
-- draw it (shared/src/maze.ts); the columns beside it are the summary the
-- channel schedules from, so listing never has to parse a record.
CREATE TABLE mazes (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  -- 'published' mazes are in the live playlist; 'draft' ones are not.
  status TEXT NOT NULL DEFAULT 'draft',
  width REAL NOT NULL,
  height REAL NOT NULL,
  tube_width REAL NOT NULL,
  length REAL NOT NULL,
  closed INTEGER NOT NULL,
  record TEXT NOT NULL,
  -- The SVG the record was made from, when it was uploaded as one.
  source TEXT,
  -- Milliseconds since 1970. Playlists that are not shuffled go in this order.
  created_at INTEGER NOT NULL
);

CREATE INDEX mazes_by_status ON mazes (status, created_at, id);
