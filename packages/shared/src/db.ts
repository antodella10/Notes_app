/**
 * DB locale (expo-sqlite, API sincrona `openDatabaseSync` — Expo SDK 50+).
 *
 * Schema:
 *  - notes       mirror delle note del server + flag `dirty` (da pushare)
 *  - outbox      operazioni in attesa di sync (op: create|update|delete)
 *  - folders     mirror delle cartelle + flag `dirty`
 *  - attachments metadati allegati + stato upload/download + percorso locale
 *  - meta        chiave/valore: lastSync, deviceId (uuid persistente), userId
 */
import * as SQLite from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { AttachmentMeta, Folder, Note, NoteBlock, SyncOp } from './types';
import { nowIso, uuidv4 } from './util';

export type { SQLiteDatabase } from 'expo-sqlite';

export const DEFAULT_DB_NAME = 'note-app.db';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  folder_id TEXT,
  title TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '[]',
  plain_text TEXT NOT NULL DEFAULT '',
  pinned INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  locked INTEGER NOT NULL DEFAULT 0,
  tags TEXT NOT NULL DEFAULT '[]',
  reminder_at TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  cover TEXT,
  revision INTEGER NOT NULL DEFAULT 0,
  device_id TEXT NOT NULL,
  dirty INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notes_updated_at ON notes(updated_at);
CREATE INDEX IF NOT EXISTS idx_notes_dirty ON notes(dirty);

CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  op TEXT NOT NULL CHECK (op IN ('create','update','delete')),
  note_id TEXT NOT NULL,
  payload TEXT,
  revision INTEGER NOT NULL DEFAULT 0,
  device_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_outbox_note_id ON outbox(note_id);

CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 0,
  device_id TEXT NOT NULL,
  dirty INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  note_id TEXT NOT NULL,
  block_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  url TEXT,
  local_path TEXT,
  downloaded INTEGER NOT NULL DEFAULT 0,
  dirty INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attachments_note ON attachments(note_id);
CREATE INDEX IF NOT EXISTS idx_attachments_dirty ON attachments(dirty);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

let currentDb: SQLiteDatabase | null = null;

/**
 * Colonne aggiunte allo schema dopo la prima versione (parity Samsung Notes).
 * Per i DB esistenti: ALTER TABLE idempotente — fallisce (e viene ignorato) se la
 * colonna è già presente. Le nuove installazioni le hanno già in SCHEMA, ma
 * eseguirle di nuovo è innocuo.
 */
const NOTE_MIGRATIONS = [
  'ALTER TABLE notes ADD COLUMN deleted_at TEXT',
  'ALTER TABLE notes ADD COLUMN locked INTEGER NOT NULL DEFAULT 0',
  `ALTER TABLE notes ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'`,
  'ALTER TABLE notes ADD COLUMN reminder_at TEXT',
  'ALTER TABLE notes ADD COLUMN archived INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE notes ADD COLUMN cover TEXT',
];

/** Applica le migrazioni ALTER idempotenti (colonna già presente → ignora l'errore). */
function migrate(database: SQLiteDatabase): void {
  for (const stmt of NOTE_MIGRATIONS) {
    try {
      database.execSync(stmt);
    } catch {
      // colonna già presente (o DDL non applicabile): niente da fare
    }
  }
}

/**
 * Apre (o crea) il DB locale ed esegue lo schema. Crea il deviceId uuid
 * persistente in `meta` se mancante. Ritorna l'handle del DB.
 */
export function initDb(name: string = DEFAULT_DB_NAME): SQLiteDatabase {
  const database = SQLite.openDatabaseSync(name);
  try {
    database.execSync('PRAGMA journal_mode = WAL;');
  } catch {
    // wa-sqlite (web) non supporta WAL: ignora
  }
  database.execSync(SCHEMA);
  migrate(database);
  currentDb = database;
  getDeviceId(database); // assicura il deviceId persistente
  return database;
}

/** DB corrente; lancia se initDb() non è stato chiamato. */
export function getDb(): SQLiteDatabase {
  if (!currentDb) throw new Error('DB non inizializzato: chiama prima initDb()');
  return currentDb;
}

export function closeDb(): void {
  if (currentDb) {
    try {
      currentDb.closeSync();
    } catch {
      // già chiuso
    }
    currentDb = null;
  }
}

// ----------------------------------------------------------------- meta ---

export type MetaKey = 'lastSync' | 'deviceId' | 'userId' | (string & {});

export function getMeta(key: MetaKey, database: SQLiteDatabase = getDb()): string | null {
  const row = database.getFirstSync<{ value: string }>(
    'SELECT value FROM meta WHERE key = ?',
    [key],
  );
  return row?.value ?? null;
}

export function setMeta(
  key: MetaKey,
  value: string,
  database: SQLiteDatabase = getDb(),
): void {
  database.runSync(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value],
  );
}

/** Ultimo timestamp di sync riuscito (ISO 8601), null se mai sincronizzato. */
export function getLastSync(database: SQLiteDatabase = getDb()): string | null {
  return getMeta('lastSync', database);
}

export function setLastSync(isoTimestamp: string, database: SQLiteDatabase = getDb()): void {
  setMeta('lastSync', isoTimestamp, database);
}

/** UUID del dispositivo, generato alla prima apertura e persistito in meta. */
export function getDeviceId(database: SQLiteDatabase = getDb()): string {
  let id = getMeta('deviceId', database);
  if (!id) {
    id = uuidv4();
    setMeta('deviceId', id, database);
  }
  return id;
}

export function getUserId(database: SQLiteDatabase = getDb()): string | null {
  return getMeta('userId', database);
}

export function setUserId(userId: string | null, database: SQLiteDatabase = getDb()): void {
  if (userId === null) database.runSync('DELETE FROM meta WHERE key = ?', ['userId']);
  else setMeta('userId', userId, database);
}

// ---------------------------------------------------------------- notes ---

export interface NoteRow {
  id: string;
  user_id: string;
  folder_id: string | null;
  title: string;
  content: string;
  plain_text: string;
  pinned: number;
  deleted: number;
  deleted_at: string | null;
  locked: number;
  /** JSON array di tag */
  tags: string;
  reminder_at: string | null;
  archived: number;
  /** JSON {color?, style?} o null */
  cover: string | null;
  revision: number;
  device_id: string;
  dirty: number;
  created_at: string;
  updated_at: string;
}

/** Nota letta dal DB locale, con il flag dirty. */
export type LocalNote = Note & { dirty: boolean };

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function rowToNote(row: NoteRow): LocalNote {
  return {
    id: row.id,
    userId: row.user_id,
    folderId: row.folder_id,
    title: row.title,
    content: JSON.parse(row.content) as NoteBlock[],
    plainText: row.plain_text,
    pinned: row.pinned === 1,
    deleted: row.deleted === 1,
    deletedAt: row.deleted_at ?? null,
    locked: row.locked === 1,
    tags: parseJsonSafe<string[]>(row.tags, []),
    reminderAt: row.reminder_at ?? null,
    archived: row.archived === 1,
    cover: parseJsonSafe<Note['cover']>(row.cover, null),
    revision: row.revision,
    deviceId: row.device_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    dirty: row.dirty === 1,
  };
}

/** Inserisce o aggiorna una nota nel DB locale impostando il flag dirty. */
export function upsertNoteLocal(
  note: Note,
  dirty: boolean,
  database: SQLiteDatabase = getDb(),
): void {
  database.runSync(
    `INSERT INTO notes (id, user_id, folder_id, title, content, plain_text, pinned, deleted,
                        deleted_at, locked, tags, reminder_at, archived, cover,
                        revision, device_id, dirty, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       user_id = excluded.user_id, folder_id = excluded.folder_id, title = excluded.title,
       content = excluded.content, plain_text = excluded.plain_text, pinned = excluded.pinned,
       deleted = excluded.deleted, deleted_at = excluded.deleted_at, locked = excluded.locked,
       tags = excluded.tags, reminder_at = excluded.reminder_at, archived = excluded.archived,
       cover = excluded.cover,
       revision = excluded.revision, device_id = excluded.device_id,
       dirty = excluded.dirty, created_at = excluded.created_at, updated_at = excluded.updated_at`,
    [
      note.id,
      note.userId,
      note.folderId,
      note.title,
      JSON.stringify(note.content),
      note.plainText,
      note.pinned ? 1 : 0,
      note.deleted ? 1 : 0,
      note.deletedAt ?? null,
      note.locked ? 1 : 0,
      JSON.stringify(note.tags ?? []),
      note.reminderAt ?? null,
      note.archived ? 1 : 0,
      note.cover ? JSON.stringify(note.cover) : null,
      note.revision,
      note.deviceId,
      dirty ? 1 : 0,
      note.createdAt,
      note.updatedAt,
    ],
  );
}

export function getNoteLocal(
  id: string,
  database: SQLiteDatabase = getDb(),
): LocalNote | null {
  const row = database.getFirstSync<NoteRow>('SELECT * FROM notes WHERE id = ?', [id]);
  return row ? rowToNote(row) : null;
}

export function listNotesLocal(
  opts: { includeDeleted?: boolean; folderId?: string | null; dirtyOnly?: boolean } = {},
  database: SQLiteDatabase = getDb(),
): LocalNote[] {
  const where: string[] = [];
  const params: (string | null)[] = [];
  if (!opts.includeDeleted) where.push('deleted = 0');
  if (opts.folderId !== undefined) {
    where.push('folder_id IS ?');
    params.push(opts.folderId);
  }
  if (opts.dirtyOnly) where.push('dirty = 1');
  const sql = `SELECT * FROM notes${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY pinned DESC, updated_at DESC`;
  return database.getAllSync<NoteRow>(sql, params).map(rowToNote);
}

export function setNoteDirty(
  id: string,
  dirty: boolean,
  database: SQLiteDatabase = getDb(),
): void {
  database.runSync('UPDATE notes SET dirty = ? WHERE id = ?', [dirty ? 1 : 0, id]);
}

/** Cancellazione fisica locale (dopo conferma del server). */
export function purgeNoteLocal(id: string, database: SQLiteDatabase = getDb()): void {
  database.runSync('DELETE FROM notes WHERE id = ?', [id]);
}

// --------------------------------------------------------------- outbox ---

export interface OutboxRow {
  id: number;
  op: SyncOp;
  note_id: string;
  payload: string | null;
  revision: number;
  device_id: string;
  updated_at: string;
  created_at: string;
}

/**
 * Accoda una modifica nell'outbox (coalescing: una sola entry per nota,
 * l'ultima vince) e marca la nota dirty. Chiamare dentro saveLocalNote().
 */
export function enqueueChange(
  op: SyncOp,
  noteId: string,
  note: Note | null,
  database: SQLiteDatabase = getDb(),
): void {
  database.runSync('DELETE FROM outbox WHERE note_id = ?', [noteId]);
  database.runSync(
    `INSERT INTO outbox (op, note_id, payload, revision, device_id, updated_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      op,
      noteId,
      note ? JSON.stringify(note) : null,
      note?.revision ?? 0,
      note?.deviceId ?? getDeviceId(database),
      note?.updatedAt ?? nowIso(),
      nowIso(),
    ],
  );
  database.runSync('UPDATE notes SET dirty = 1 WHERE id = ?', [noteId]);
}

export function listOutbox(database: SQLiteDatabase = getDb()): OutboxRow[] {
  return database.getAllSync<OutboxRow>('SELECT * FROM outbox ORDER BY id ASC', []);
}

export function removeOutboxEntries(
  ids: number[],
  database: SQLiteDatabase = getDb(),
): void {
  if (ids.length === 0) return;
  const placeholders = ids.map(() => '?').join(',');
  database.runSync(`DELETE FROM outbox WHERE id IN (${placeholders})`, ids);
}

export function clearOutboxForNote(
  noteId: string,
  database: SQLiteDatabase = getDb(),
): void {
  database.runSync('DELETE FROM outbox WHERE note_id = ?', [noteId]);
}

/**
 * Salva una nota modificata in locale: upsert con dirty=1 + enqueue nell'outbox
 * (op create/update/delete decidido in base all'esistenza locale e a deleted).
 */
export function saveLocalNote(note: Note, database: SQLiteDatabase = getDb()): void {
  database.withTransactionSync(() => {
    const existing = getNoteLocal(note.id, database);
    const op: SyncOp = existing ? (note.deleted ? 'delete' : 'update') : 'create';
    upsertNoteLocal(note, true, database);
    enqueueChange(op, note.id, note, database);
  });
}

// -------------------------------------------------------------- folders ---

export interface FolderRow {
  id: string;
  user_id: string;
  name: string;
  color: string | null;
  position: number;
  deleted: number;
  revision: number;
  device_id: string;
  dirty: number;
  created_at: string;
  updated_at: string;
}

export type LocalFolder = Folder & { dirty: boolean };

export function rowToFolder(row: FolderRow): LocalFolder {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    color: row.color,
    position: row.position,
    deleted: row.deleted === 1,
    revision: row.revision,
    deviceId: row.device_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    dirty: row.dirty === 1,
  };
}

export function upsertFolderLocal(
  folder: Folder,
  dirty: boolean,
  database: SQLiteDatabase = getDb(),
): void {
  database.runSync(
    `INSERT INTO folders (id, user_id, name, color, position, deleted, revision, device_id, dirty, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       user_id = excluded.user_id, name = excluded.name, color = excluded.color,
       position = excluded.position, deleted = excluded.deleted, revision = excluded.revision,
       device_id = excluded.device_id, dirty = excluded.dirty,
       created_at = excluded.created_at, updated_at = excluded.updated_at`,
    [
      folder.id,
      folder.userId,
      folder.name,
      folder.color,
      folder.position,
      folder.deleted ? 1 : 0,
      folder.revision,
      folder.deviceId,
      dirty ? 1 : 0,
      folder.createdAt,
      folder.updatedAt,
    ],
  );
}

export function getFolderLocal(
  id: string,
  database: SQLiteDatabase = getDb(),
): LocalFolder | null {
  const row = database.getFirstSync<FolderRow>('SELECT * FROM folders WHERE id = ?', [id]);
  return row ? rowToFolder(row) : null;
}

export function listFoldersLocal(
  opts: { includeDeleted?: boolean } = {},
  database: SQLiteDatabase = getDb(),
): LocalFolder[] {
  const sql = `SELECT * FROM folders${opts.includeDeleted ? '' : ' WHERE deleted = 0'} ORDER BY position ASC, updated_at DESC`;
  return database.getAllSync<FolderRow>(sql, []).map(rowToFolder);
}

// ----------------------------------------------------------- attachments ---

export interface AttachmentRow {
  id: string;
  note_id: string;
  block_id: string;
  kind: string;
  mime_type: string;
  size: number;
  sha256: string;
  url: string | null;
  local_path: string | null;
  downloaded: number;
  dirty: number;
  created_at: string;
  updated_at: string;
}

export type LocalAttachment = AttachmentMeta & {
  localPath: string | null;
  downloaded: boolean;
  dirty: boolean;
};

export function rowToAttachment(row: AttachmentRow): LocalAttachment {
  return {
    id: row.id,
    noteId: row.note_id,
    blockId: row.block_id,
    kind: row.kind as AttachmentMeta['kind'],
    mimeType: row.mime_type,
    size: row.size,
    sha256: row.sha256,
    url: row.url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    localPath: row.local_path,
    downloaded: row.downloaded === 1,
    dirty: row.dirty === 1,
  };
}

export function upsertAttachmentLocal(
  meta: AttachmentMeta,
  opts: { downloaded?: boolean; localPath?: string | null; dirty?: boolean } = {},
  database: SQLiteDatabase = getDb(),
): void {
  database.runSync(
    `INSERT INTO attachments (id, note_id, block_id, kind, mime_type, size, sha256, url,
                              local_path, downloaded, dirty, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       note_id = excluded.note_id, block_id = excluded.block_id, kind = excluded.kind,
       mime_type = excluded.mime_type, size = excluded.size, sha256 = excluded.sha256,
       url = excluded.url, local_path = COALESCE(excluded.local_path, attachments.local_path),
       downloaded = excluded.downloaded, dirty = excluded.dirty,
       created_at = excluded.created_at, updated_at = excluded.updated_at`,
    [
      meta.id,
      meta.noteId,
      meta.blockId,
      meta.kind,
      meta.mimeType,
      meta.size,
      meta.sha256,
      meta.url,
      opts.localPath ?? null,
      opts.downloaded ? 1 : 0,
      opts.dirty ? 1 : 0,
      meta.createdAt,
      meta.updatedAt,
    ],
  );
}

export function getAttachmentLocal(
  id: string,
  database: SQLiteDatabase = getDb(),
): LocalAttachment | null {
  const row = database.getFirstSync<AttachmentRow>(
    'SELECT * FROM attachments WHERE id = ?',
    [id],
  );
  return row ? rowToAttachment(row) : null;
}

export function listAttachmentsLocal(
  noteId?: string,
  database: SQLiteDatabase = getDb(),
): LocalAttachment[] {
  const rows = noteId
    ? database.getAllSync<AttachmentRow>('SELECT * FROM attachments WHERE note_id = ?', [noteId])
    : database.getAllSync<AttachmentRow>('SELECT * FROM attachments', []);
  return rows.map(rowToAttachment);
}

/** Allegati con dirty=1: da uploadare verso il server. */
export function listPendingUploadAttachments(
  database: SQLiteDatabase = getDb(),
): LocalAttachment[] {
  return database
    .getAllSync<AttachmentRow>('SELECT * FROM attachments WHERE dirty = 1', [])
    .map(rowToAttachment);
}

/** Allegati con downloaded=0: da scaricare dal server. */
export function listPendingDownloadAttachments(
  database: SQLiteDatabase = getDb(),
): LocalAttachment[] {
  return database
    .getAllSync<AttachmentRow>('SELECT * FROM attachments WHERE downloaded = 0', [])
    .map(rowToAttachment);
}

export function markAttachmentDirty(
  id: string,
  database: SQLiteDatabase = getDb(),
): void {
  database.runSync('UPDATE attachments SET dirty = 1 WHERE id = ?', [id]);
}

export function setAttachmentUploaded(
  id: string,
  database: SQLiteDatabase = getDb(),
): void {
  database.runSync('UPDATE attachments SET dirty = 0 WHERE id = ?', [id]);
}

export function setAttachmentDownloaded(
  id: string,
  localPath: string,
  database: SQLiteDatabase = getDb(),
): void {
  database.runSync('UPDATE attachments SET downloaded = 1, local_path = ? WHERE id = ?', [
    localPath,
    id,
  ]);
}
