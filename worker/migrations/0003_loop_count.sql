-- How many separate loops a maze is made of, for the admin list.
ALTER TABLE mazes ADD COLUMN loop_count INTEGER NOT NULL DEFAULT 1;
