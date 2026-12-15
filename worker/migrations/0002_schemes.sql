-- Colour schemes, as stored. The three the service started with are put
-- in here so they can be edited and taken off air like any other; the
-- copies in shared/src/scheme.ts remain as what a client falls back to.
CREATE TABLE schemes (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  -- The whole ColorScheme, as JSON.
  scheme TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

INSERT INTO schemes (id, title, status, scheme, created_at) VALUES
  ('classic', 'Classic', 'published', '{"id":"classic","title":"Classic","background":"#17171a","wall":"#000000","path":"#6a6a70","cell":"rgba(255, 255, 255, 0.045)","trail":["#f2282e","#f6e32e","#ffffff"],"dots":["#ff3038","#2fe264","#3b82ff"]}', 0),
  ('sunrise', 'Sunrise', 'published', '{"id":"sunrise","title":"Sunrise","background":"#170b29","wall":"#08030f","path":"#4b3769","cell":"rgba(214, 170, 255, 0.05)","trail":["#b52f72","#f47a35","#ffdc8c"],"dots":["#ff4d9d","#ff9a3d","#fff3c4"]}', 1),
  ('tide', 'Tide', 'published', '{"id":"tide","title":"Tide","background":"#071722","wall":"#02090e","path":"#2e5163","cell":"rgba(150, 220, 255, 0.045)","trail":["#1c7fb0","#2fcdb6","#e8fff5"],"dots":["#3aa8ff","#4df0d2","#ffffff"]}', 2);
