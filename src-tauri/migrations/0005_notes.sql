-- M6 (notes, vault, graph): where a note in the index came from.
--   app       created in LifeLikeGame
--   import    found by the first scan of an existing vault (does not count as "written")
--   external  appeared on disk later (written in Obsidian, synced, …)
-- Mirror and daily notes are told apart by `kind`, so this only matters for `kind = 'note'`.
ALTER TABLE notes ADD COLUMN origin TEXT NOT NULL DEFAULT 'app';
