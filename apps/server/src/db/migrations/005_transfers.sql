CREATE TABLE IF NOT EXISTS storages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('local', 'webdav')),
  config TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

ALTER TABLE tasks ADD COLUMN storage_id TEXT;
ALTER TABLE tasks ADD COLUMN post_action TEXT NOT NULL DEFAULT 'keep';

ALTER TABLE downloads ADD COLUMN progress REAL NOT NULL DEFAULT 0;
ALTER TABLE downloads ADD COLUMN storage_id TEXT;
ALTER TABLE downloads ADD COLUMN remote_path TEXT;
ALTER TABLE downloads ADD COLUMN uploaded_at TEXT;
ALTER TABLE downloads ADD COLUMN attempt_at TEXT;
ALTER TABLE downloads ADD COLUMN torrent_deleted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE downloads ADD COLUMN error TEXT;
