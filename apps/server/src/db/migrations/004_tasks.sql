CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  query TEXT NOT NULL,
  site_ids TEXT NOT NULL DEFAULT '[]',
  interval_sec INTEGER NOT NULL DEFAULT 3600,
  refresh_limit INTEGER NOT NULL DEFAULT 0,
  refresh_count INTEGER NOT NULL DEFAULT 0,
  last_refresh_at TEXT,
  next_refresh_at TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed')),
  auto_download INTEGER NOT NULL DEFAULT 1,
  download_limit INTEGER NOT NULL DEFAULT 5,
  min_seeders INTEGER,
  include_keywords TEXT NOT NULL DEFAULT '[]',
  exclude_keywords TEXT NOT NULL DEFAULT '[]',
  max_size_gb REAL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks (status, next_refresh_at);

CREATE TABLE IF NOT EXISTS downloads (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  info_hash TEXT NOT NULL,
  title TEXT NOT NULL,
  magnet TEXT NOT NULL,
  site_id TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  created_at TEXT NOT NULL,
  UNIQUE (task_id, info_hash)
);

CREATE INDEX IF NOT EXISTS idx_downloads_task ON downloads (task_id, created_at);
