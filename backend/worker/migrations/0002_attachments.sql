-- Allegati su D1 (BLOB) — schema già applicato sul DB remoto.
-- (R2 resta disabilitato da wrangler.toml finché non viene abilitato da Dashboard.)

CREATE TABLE IF NOT EXISTS attachments (
  id         TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note_id    TEXT,
  kind       TEXT NOT NULL DEFAULT 'image',                  -- 'image' | 'drawing'
  mime       TEXT NOT NULL DEFAULT 'application/octet-stream',
  size       INTEGER NOT NULL DEFAULT 0,                      -- byte
  data       BLOB,                                            -- contenuto binario
  created_at TEXT NOT NULL,                                   -- ISO 8601 UTC
  PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_attachments_note ON attachments(user_id, note_id);
