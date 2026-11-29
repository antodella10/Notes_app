// POST /api/sync — contratto di @note-app/shared (syncNow):
//   req:  SyncRequest  { deviceId, since, changes: SyncChange[] }
//         SyncChange = { op: 'create'|'update'|'delete', noteId, note: Note | null }
//   res:  SyncResponse { serverTime, applied: [{ noteId, revision, updatedAt }],
//                        rejected: [{ noteId, reason }],
//                        notes: Note[], folders: Folder[], attachments: AttachmentMeta[] }
// Le note tornano in camelCase (come i tipi di @note-app/shared); `content` è parsato da JSON.
// Nota: i metadati degli allegati non hanno ancora una tabella D1 → `attachments: []` (da aggiungere con una migration).
import { nowIso } from '../auth';

import { json, pick, readJson } from '../index';

import type { Router } from '../index';

import type { Env, FolderRow, NoteRow } from '../types';

// ---- DTO in uscita (shape di @note-app/shared, dichiarati localmente per non tirare dentro expo-sqlite) ----

interface NoteDTO {
  id: string;
  userId: string;
  folderId: string | null;
  title: string;
  content: unknown;
  plainText: string;
  pinned: boolean;
  deleted: boolean;
  deletedAt: string | null;
  locked: boolean;
  tags: string[];
  reminderAt: string | null;
  archived: boolean;
  cover: { color?: string; style?: string } | null;
  revision: number;
  deviceId: string;
  createdAt: string;
  updatedAt: string;
}

interface FolderDTO {
  id: string;
  userId: string;
  name: string;
  color: string | null;
  position: number;
  deleted: boolean;
  revision: number;
  deviceId: string;
  createdAt: string;
  updatedAt: string;
}

function noteRowToNote(r: NoteRow): NoteDTO {
  let content: unknown = [];
  try {
    content = JSON.parse(r.content || '[]');
  } catch {
    content = [];
  }
  let tags: string[] = [];
  try {
    tags = JSON.parse(r.tags || '[]');
  } catch {
    tags = [];
  }
  let cover: { color?: string; style?: string } | null = null;
  try {
    cover = r.cover ? JSON.parse(r.cover) : null;
  } catch {
    cover = null;
  }
  return {
    id: r.id,
    userId: r.user_id,
    folderId: r.folder_id,
    title: r.title,
    content,
    plainText: r.plain_text,
    pinned: Number(r.pinned) === 1,
    deleted: Number(r.deleted) === 1,
    deletedAt: r.deleted_at ?? null,
    locked: Number(r.locked) === 1,
    tags,
    reminderAt: r.reminder_at ?? null,
    archived: Number(r.archived) === 1,
    cover,
    revision: r.revision,
    deviceId: r.device_id ?? '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function folderRowToFolder(r: FolderRow): FolderDTO {
  return {
    id: r.id,
    userId: r.user_id,
    name: r.name,
    color: r.color,
    position: r.sort,
    deleted: Number(r.deleted) === 1,
    revision: 1,
    deviceId: '',
    createdAt: r.updated_at,
    updatedAt: r.updated_at,
  };
}

// ---- application dei change ----

interface ChangeItem {
  entity?: string;
  op?: string;
  [k: string]: unknown;
}

type ApplyResult =
  | { status: 'applied'; noteId: string; revision: number; updatedAt: string }
  | { status: 'rejected'; noteId: string; reason: string }
  | { status: 'ignored'; noteId: string };

function contentToJson(content: unknown, fallback = '[]'): string {
  if (content === undefined || content === null) return fallback;
  return typeof content === 'string' ? content : JSON.stringify(content);
}

/** Campi JSON (tags/cover) in arrivo come oggetto/array o stringa JSON: salvare come TEXT JSON. */
function jsonFieldToJson(value: unknown, fallback: string | null): string | null {
  if (value === undefined || value === null) return fallback;
  return typeof value === 'string' ? value : JSON.stringify(value);
}

async function applyNoteChange(env: Env, userId: string, ch: ChangeItem): Promise<ApplyResult> {
  const id = pick<string>(ch, 'id');
  if (!id) return { status: 'ignored', noteId: String(ch['noteId'] ?? '') };
  const updatedAt = String(pick<string>(ch, 'updatedAt', 'updated_at') ?? nowIso());
  const existing = await env.DB
    .prepare('SELECT * FROM notes WHERE user_id = ? AND id = ?')
    .bind(userId, id)
    .first<NoteRow>();
  const isDelete = ch.op === 'delete' || Number(pick(ch, 'deleted')) === 1;

  if (!existing) {
    if (isDelete) {
      // delete idempotente: la nota non esiste lato server → considera applicata
      return { status: 'applied', noteId: id, revision: 0, updatedAt };
    }
    await env.DB
      .prepare(
        `INSERT INTO notes (id, user_id, folder_id, title, content, plain_text, pinned, deleted,
                            deleted_at, locked, tags, reminder_at, archived, cover,
                            revision, device_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      )
      .bind(
        id,
        userId,
        pick<string>(ch, 'folder_id', 'folderId') ?? null,
        String(pick<string>(ch, 'title') ?? ''),
        contentToJson(pick(ch, 'content')),
        String(pick<string>(ch, 'plain_text', 'plainText') ?? ''),
        pick(ch, 'pinned') ? 1 : 0,
        pick<string>(ch, 'deleted_at', 'deletedAt') ?? null,
        pick(ch, 'locked') ? 1 : 0,
        jsonFieldToJson(pick(ch, 'tags'), '[]'),
        pick<string>(ch, 'reminder_at', 'reminderAt') ?? null,
        pick(ch, 'archived') ? 1 : 0,
        jsonFieldToJson(pick(ch, 'cover'), null),
        pick<string>(ch, 'device_id', 'deviceId') ?? null,
        String(pick<string>(ch, 'created_at', 'createdAt') ?? updatedAt),
        updatedAt,
      )
      .run();
    return { status: 'applied', noteId: id, revision: 1, updatedAt };
  }

  if (updatedAt <= existing.updated_at) {
    // LWW: il server ha una versione più recente → change rifiutato
    return { status: 'rejected', noteId: id, reason: 'stale: il server ha una versione più recente' };
  }

  if (isDelete) {
    await env.DB
      .prepare('UPDATE notes SET deleted = 1, deleted_at = ?, updated_at = ?, revision = revision + 1 WHERE user_id = ? AND id = ?')
      .bind(pick<string>(ch, 'deleted_at', 'deletedAt') ?? updatedAt, updatedAt, userId, id)
      .run();
  } else {
    await env.DB
      .prepare(
        `UPDATE notes SET folder_id = ?, title = ?, content = ?, plain_text = ?, pinned = ?,
           deleted = 0, deleted_at = NULL, locked = ?, tags = ?, reminder_at = ?, archived = ?, cover = ?,
           device_id = ?, updated_at = ?, revision = revision + 1
         WHERE user_id = ? AND id = ?`,
      )
      .bind(
        pick<string>(ch, 'folder_id', 'folderId') ?? existing.folder_id,
        String(pick<string>(ch, 'title') ?? existing.title),
        contentToJson(pick(ch, 'content'), existing.content),
        String(pick<string>(ch, 'plain_text', 'plainText') ?? existing.plain_text),
        pick(ch, 'pinned') ? 1 : 0,
        pick(ch, 'locked') ? 1 : 0,
        jsonFieldToJson(pick(ch, 'tags'), existing.tags),
        pick<string>(ch, 'reminder_at', 'reminderAt') ?? null,
        pick(ch, 'archived') ? 1 : 0,
        jsonFieldToJson(pick(ch, 'cover'), existing.cover),
        pick<string>(ch, 'device_id', 'deviceId') ?? existing.device_id,
        updatedAt,
        userId,
        id,
      )
      .run();
  }
  const after = await env.DB
    .prepare('SELECT revision, updated_at FROM notes WHERE user_id = ? AND id = ?')
    .bind(userId, id)
    .first<{ revision: number; updated_at: string }>();
  return {
    status: 'applied',
    noteId: id,
    revision: after?.revision ?? existing.revision + 1,
    updatedAt: after?.updated_at ?? updatedAt,
  };
}

async function applyFolderChange(env: Env, userId: string, ch: ChangeItem): Promise<void> {
  const id = pick<string>(ch, 'id');
  if (!id) return;
  const updatedAt = String(pick<string>(ch, 'updatedAt', 'updated_at') ?? nowIso());
  const existing = await env.DB
    .prepare('SELECT * FROM folders WHERE user_id = ? AND id = ?')
    .bind(userId, id)
    .first<FolderRow>();
  const isDelete = ch.op === 'delete' || Number(pick(ch, 'deleted')) === 1;

  if (!existing) {
    if (isDelete) return;
    await env.DB
      .prepare('INSERT INTO folders (id, user_id, name, color, "sort", deleted, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?)')
      .bind(id, userId, String(pick<string>(ch, 'name') ?? ''), pick<string>(ch, 'color') ?? null, Number(pick<number>(ch, 'sort', 'position') ?? 0), updatedAt)
      .run();
    return;
  }

  if (updatedAt <= existing.updated_at) return; // LWW

  if (isDelete) {
    await env.DB
      .prepare('UPDATE folders SET deleted = 1, updated_at = ? WHERE user_id = ? AND id = ?')
      .bind(updatedAt, userId, id)
      .run();
  } else {
    await env.DB
      .prepare('UPDATE folders SET name = ?, color = ?, "sort" = ?, deleted = 0, updated_at = ? WHERE user_id = ? AND id = ?')
      .bind(
        String(pick<string>(ch, 'name') ?? existing.name),
        pick<string>(ch, 'color') ?? existing.color,
        Number(pick<number>(ch, 'sort', 'position') ?? existing.sort),
        updatedAt,
        userId,
        id,
      )
      .run();
  }
}

export function registerSyncRoutes(router: Router): void {
  // POST /api/sync { deviceId, since, changes } → SyncResponse di @note-app/shared
  router.post('/api/sync', async ({ req, env, user }) => {
    const body = await readJson(req);
    const uid = user!.id;
    const since = String(pick<string>(body, 'since') ?? '');
    const deviceId = pick<string>(body, 'deviceId', 'device_id');
    const serverTime = nowIso();

    if (deviceId) {
      await env.DB.prepare('UPDATE devices SET last_seen = ? WHERE id = ? AND user_id = ?').bind(serverTime, deviceId, uid).run();
    }

    // normalizza `changes`:
    //  - formato @note-app/shared: [{ op, noteId, note }] → entity 'note' con id=noteId e campi della nota
    //  - formato legacy: array con `entity`, oppure oggetto { notes, folders }
    const raw = pick<unknown>(body, 'changes') ?? [];
    let items: ChangeItem[] = [];
    if (Array.isArray(raw)) {
      items = (raw as ChangeItem[]).map((c) => {
        if (c['noteId'] !== undefined || c['note'] !== undefined) {
          const note = (c['note'] as Record<string, unknown> | null) ?? {};
          return { ...note, ...c, entity: 'note', id: c['id'] ?? c['noteId'] };
        }
        return c;
      });
    } else if (typeof raw === 'object' && raw !== null) {
      const o = raw as Record<string, unknown>;
      if (Array.isArray(o['notes'])) items.push(...(o['notes'] as ChangeItem[]).map((c) => ({ ...c, entity: 'note' })));
      if (Array.isArray(o['folders'])) items.push(...(o['folders'] as ChangeItem[]).map((c) => ({ ...c, entity: 'folder' })));
    }

    const applied: { noteId: string; revision: number; updatedAt: string }[] = [];
    const rejected: { noteId: string; reason: string }[] = [];

    for (const ch of items) {
      try {
        const entity = String(ch.entity ?? '');
        if (entity === 'note') {
          const r = await applyNoteChange(env, uid, ch);
          if (r.status === 'applied') applied.push({ noteId: r.noteId, revision: r.revision, updatedAt: r.updatedAt });
          else if (r.status === 'rejected') rejected.push({ noteId: r.noteId, reason: r.reason });
        } else if (entity === 'folder') {
          await applyFolderChange(env, uid, ch);
        }
      } catch (e) {
        console.error('Errore applicando change di sync:', e); // un change malformato non blocca gli altri
      }
    }

    const notes = await env.DB
      .prepare('SELECT * FROM notes WHERE user_id = ? AND updated_at > ? ORDER BY updated_at ASC')
      .bind(uid, since)
      .all<NoteRow>();
    const folders = await env.DB
      .prepare('SELECT * FROM folders WHERE user_id = ? AND updated_at > ? ORDER BY updated_at ASC')
      .bind(uid, since)
      .all<FolderRow>();

    // SyncResponse di @note-app/shared (attachments: tabella metadati non ancora presente lato server)
    return json({
      serverTime,
      applied,
      rejected,
      notes: notes.results.map(noteRowToNote),
      folders: folders.results.map(folderRowToFolder),
      attachments: [],
    });
  });
}
