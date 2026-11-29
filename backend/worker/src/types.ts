// Tipi condivisi: bindings Cloudflare (env) e righe delle tabelle D1.

export interface Env {
  DB: D1Database;
  ATTACHMENTS: R2Bucket;
  /** Workers AI (binding [ai] in wrangler.toml) — usato da POST /api/hwr (Llama 3.2 11B Vision). */
  AI: Ai;
  JWT_SECRET: string;
  ALLOWED_ORIGIN?: string;
}

export interface AuthUser {
  id: string;
  email: string;
}

export interface UserRow {
  id: string;
  email: string;
  pass_hash: string;
  salt: string;
  created_at: string;
}

export interface DeviceRow {
  id: string;
  user_id: string;
  name: string;
  last_seen: string;
}

export interface FolderRow {
  id: string;
  user_id: string;
  name: string;
  color: string | null;
  sort: number;
  deleted: number;
  updated_at: string;
}

export interface NoteRow {
  id: string;
  user_id: string;
  folder_id: string | null;
  title: string;
  content: string; // JSON serializzato dei blocchi dell'editor
  plain_text: string;
  pinned: number;
  deleted: number;
  deleted_at: string | null; // quando è finita nel cestino (ISO 8601)
  locked: number; // nota bloccata
  tags: string; // JSON array di tag
  reminder_at: string | null; // promemoria (ISO 8601)
  archived: number; // archiviata
  cover: string | null; // JSON {color?, style?} o null
  revision: number;
  device_id: string | null;
  created_at: string;
  updated_at: string;
}
