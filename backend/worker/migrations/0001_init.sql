-- Schema iniziale note-app (D1 / SQLite)

CREATE TABLE IF NOT EXISTS users (
  id         TEXT PRIMARY KEY,               -- uuid
  email      TEXT NOT NULL UNIQUE,
  pass_hash  TEXT NOT NULL,                  -- hex(PBKDF2-SHA256, 100k iterazioni, 256 bit)
  salt       TEXT NOT NULL,                  -- salt esadecimale (16 byte)
  created_at TEXT NOT NULL                   -- ISO 8601 UTC
);

CREATE TABLE IF NOT EXISTS devices (
  id        TEXT PRIMARY KEY,                -- uuid dispositivo
  user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name      TEXT NOT NULL DEFAULT '',
  last_seen TEXT NOT NULL                    -- ISO 8601 UTC
);
CREATE INDEX IF NOT EXISTS idx_devices_user ON devices(user_id);

CREATE TABLE IF NOT EXISTS folders (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  color      TEXT,                           -- es. "#FF8800" oppure null
  "sort"     INTEGER NOT NULL DEFAULT 0,
  deleted    INTEGER NOT NULL DEFAULT 0,     -- soft delete
  updated_at TEXT NOT NULL                   -- ISO 8601 UTC (LWW)
);
CREATE INDEX IF NOT EXISTS idx_folders_user_updated ON folders(user_id, updated_at);

CREATE TABLE IF NOT EXISTS notes (
  id         TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  folder_id  TEXT,
  title      TEXT NOT NULL DEFAULT '',
  content    TEXT NOT NULL DEFAULT '[]',     -- JSON dei blocchi dell'editor
  plain_text TEXT NOT NULL DEFAULT '',       -- testo plano per ricerca
  pinned     INTEGER NOT NULL DEFAULT 0,
  deleted    INTEGER NOT NULL DEFAULT 0,     -- soft delete
  revision   INTEGER NOT NULL DEFAULT 1,     -- contatore optimistic concurrency
  device_id  TEXT,                           -- dispositivo che ha fatto l'ultima modifica
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,                  -- ISO 8601 UTC (LWW)
  PRIMARY KEY (user_id, id)                  -- unique(user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_notes_user_updated ON notes(user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_notes_user_folder  ON notes(user_id, folder_id);
