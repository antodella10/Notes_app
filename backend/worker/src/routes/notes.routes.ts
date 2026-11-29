// CRUD note: soft delete su DELETE, LWW (last-write-wins su updated_at) su PUT.
import { newId, nowIso } from '../auth';
import { HttpError, json, pick, readJson } from '../index';
import type { Router } from '../index';
import type { NoteRow } from '../types';

/** content può arrivare come stringa JSON o come array di blocchi: va sempre salvato come TEXT JSON. */
function contentToJson(content: unknown, fallback = '[]'): string {
  if (content === undefined || content === null) return fallback;
  return typeof content === 'string' ? content : JSON.stringify(content);
}

/** Campi JSON (tags/cover) possono arrivare come stringa JSON o come oggetto/array: salvare come TEXT JSON. */
function jsonFieldToJson(value: unknown, fallback: string | null): string | null {
  if (value === undefined || value === null) return fallback;
  return typeof value === 'string' ? value : JSON.stringify(value);
}

export function registerNoteRoutes(router: Router): void {
  // GET /api/notes?since=<iso>&folderId=<id> → note con updated_at > since (include quelle soft-deleted)
  router.get('/api/notes', async ({ req, env, user }) => {
    const url = new URL(req.url);
    const since = url.searchParams.get('since');
    const folderId = url.searchParams.get('folderId') ?? url.searchParams.get('folder_id');
    let sql = 'SELECT * FROM notes WHERE user_id = ?';
    const args: (string | null)[] = [user!.id];
    if (since) {
      sql += ' AND updated_at > ?';
      args.push(since);
    }
    if (folderId) {
      sql += ' AND folder_id = ?';
      args.push(folderId);
    }
    sql += ' ORDER BY updated_at ASC';
    const res = await env.DB.prepare(sql).bind(...args).all<NoteRow>();
    return json({ notes: res.results });
  });

  // POST /api/notes { id?, folderId?, title?, content?, plainText?, pinned?, deviceId? } → 201 { note }
  router.post('/api/notes', async ({ req, env, user }) => {
    const body = await readJson(req);
    const id = String(pick<string>(body, 'id') ?? newId());
    const now = nowIso();
    const createdAt = String(pick<string>(body, 'createdAt', 'created_at') ?? now);
    const updatedAt = String(pick<string>(body, 'updatedAt', 'updated_at') ?? now);
    try {
      await env.DB
        .prepare(
          `INSERT INTO notes (id, user_id, folder_id, title, content, plain_text, pinned, deleted,
                              deleted_at, locked, tags, reminder_at, archived, cover,
                              revision, device_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        )
        .bind(
          id,
          user!.id,
          pick<string>(body, 'folderId', 'folder_id') ?? null,
          String(pick<string>(body, 'title') ?? ''),
          contentToJson(pick(body, 'content')),
          String(pick<string>(body, 'plainText', 'plain_text') ?? ''),
          pick<number>(body, 'pinned') ? 1 : 0,
          pick<string>(body, 'deletedAt', 'deleted_at') ?? null,
          pick<number>(body, 'locked') ? 1 : 0,
          jsonFieldToJson(pick(body, 'tags'), '[]'),
          pick<string>(body, 'reminderAt', 'reminder_at') ?? null,
          pick<number>(body, 'archived') ? 1 : 0,
          jsonFieldToJson(pick(body, 'cover'), null),
          pick<string>(body, 'deviceId', 'device_id') ?? null,
          createdAt,
          updatedAt,
        )
        .run();
    } catch (e) {
      if (String(e).includes('UNIQUE')) throw new HttpError(409, 'Esiste già una nota con questo id', 'duplicate_id');
      throw e;
    }
    const note = await env.DB.prepare('SELECT * FROM notes WHERE user_id = ? AND id = ?').bind(user!.id, id).first<NoteRow>();
    return json({ note }, { status: 201 });
  });

  // PUT /api/notes/:id → update LWW: applica solo se updated_at in arrivo è più recente del server
  router.put('/api/notes/:id', async ({ req, env, user, params }) => {
    const body = await readJson(req);
    const existing = await env.DB
      .prepare('SELECT * FROM notes WHERE user_id = ? AND id = ?')
      .bind(user!.id, params.id)
      .first<NoteRow>();
    if (!existing) throw new HttpError(404, 'Nota non trovata', 'not_found');

    const incomingUpdatedAt = String(pick<string>(body, 'updatedAt', 'updated_at') ?? nowIso());
    if (incomingUpdatedAt <= existing.updated_at) {
      // il server vince (LWW): restituisce la versione corrente senza applicare
      return json({ note: existing, conflict: true });
    }

    await env.DB
      .prepare(
        `UPDATE notes SET folder_id = ?, title = ?, content = ?, plain_text = ?, pinned = ?,
           deleted = ?, deleted_at = ?, locked = ?, tags = ?, reminder_at = ?, archived = ?, cover = ?,
           device_id = ?, updated_at = ?, revision = revision + 1
         WHERE user_id = ? AND id = ?`,
      )
      .bind(
        pick<string>(body, 'folderId', 'folder_id') ?? existing.folder_id,
        String(pick<string>(body, 'title') ?? existing.title),
        contentToJson(pick(body, 'content'), existing.content),
        String(pick<string>(body, 'plainText', 'plain_text') ?? existing.plain_text),
        (pick<number>(body, 'pinned') ?? existing.pinned) ? 1 : 0,
        pick<number>(body, 'deleted') ?? existing.deleted,
        pick<string>(body, 'deletedAt', 'deleted_at') ?? existing.deleted_at,
        (pick<number>(body, 'locked') ?? existing.locked) ? 1 : 0,
        jsonFieldToJson(pick(body, 'tags'), existing.tags),
        pick<string>(body, 'reminderAt', 'reminder_at') ?? existing.reminder_at,
        (pick<number>(body, 'archived') ?? existing.archived) ? 1 : 0,
        jsonFieldToJson(pick(body, 'cover'), existing.cover),
        pick<string>(body, 'deviceId', 'device_id') ?? existing.device_id,
        incomingUpdatedAt,
        user!.id,
        params.id,
      )
      .run();
    const note = await env.DB.prepare('SELECT * FROM notes WHERE user_id = ? AND id = ?').bind(user!.id, params.id).first<NoteRow>();
    return json({ note });
  });

  // DELETE /api/notes/:id → soft delete (deleted=1). Body opzionale { updatedAt? } per LWW.
  router.delete('/api/notes/:id', async ({ req, env, user, params }) => {
    const existing = await env.DB
      .prepare('SELECT id FROM notes WHERE user_id = ? AND id = ?')
      .bind(user!.id, params.id)
      .first<{ id: string }>();
    if (!existing) throw new HttpError(404, 'Nota non trovata', 'not_found');

    let updatedAt = nowIso();
    let deletedAt: string | null = null;
    try {
      const body = await readJson(req);
      const ua = pick<string>(body, 'updatedAt', 'updated_at');
      if (ua) updatedAt = ua;
      deletedAt = pick<string>(body, 'deletedAt', 'deleted_at') ?? updatedAt;
    } catch {
      /* body opzionale su DELETE */
    }
    if (deletedAt === null) deletedAt = updatedAt;

    await env.DB
      .prepare('UPDATE notes SET deleted = 1, deleted_at = ?, updated_at = ?, revision = revision + 1 WHERE user_id = ? AND id = ?')
      .bind(deletedAt, updatedAt, user!.id, params.id)
      .run();
    const note = await env.DB.prepare('SELECT * FROM notes WHERE user_id = ? AND id = ?').bind(user!.id, params.id).first<NoteRow>();
    return json({ ok: true, note });
  });
}
