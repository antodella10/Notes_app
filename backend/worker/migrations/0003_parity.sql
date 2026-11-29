-- 0003 — colonna parity per la tabella notes (trash, lock, tags, reminder, archivio, cover).
-- Idempotente a livello di colonna: D1 applica le migration una sola volta, quindi gli
-- ALTER qui non hanno bisogno di guardie. I valori di default mantengono la
-- retrocompatibilità con le righe esistenti.

ALTER TABLE notes ADD COLUMN deleted_at TEXT;             -- quando è finita nel cestino (ISO 8601, per purge 30 gg)
ALTER TABLE notes ADD COLUMN locked INTEGER NOT NULL DEFAULT 0;   -- nota bloccata (gate PIN/biometria)
ALTER TABLE notes ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';     -- JSON array di tag
ALTER TABLE notes ADD COLUMN reminder_at TEXT;            -- promemoria (ISO 8601)
ALTER TABLE notes ADD COLUMN archived INTEGER NOT NULL DEFAULT 0; -- archiviata (fuori home, non eliminata)
ALTER TABLE notes ADD COLUMN cover TEXT;                  -- JSON {color?, style?} o null
