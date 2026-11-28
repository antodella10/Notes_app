// CRUD cartelle: soft delete su DELETE, LWW (su updated_at) su PUT.
import { newId, nowIso } from '../auth';
import { HttpError, json, pick, readJson } from '../index';
import type { Router } from '../index';
import type { FolderRow } from '../types';

export function registerFolderRoutes(router: Router): void {
  // GET /api/folders?since=<iso> → cartelle con updated_at > since (include soft-deleted)
  router.get('/api/folders', async ({ req, env, user }) => {
    const url = new URL(req.url);
    const since = url.searchParams.get('since');
    let sql = 'SELECT * FROM folders WHERE user_id = ?';
    const args: string[] = [user!.id];
    if (since) {
      sql += ' AND updated_at > ?';
      args.push(since);
    }
    sql += ' ORDER BY "sort" ASC, updated_at ASC';
    const res = await env.DB.prepare(sql).bind(...args).all<FolderRow>();
    return json({ folders: res.results });
  });

  // POST /api/folders { id?, name, color?, sort? } → 201 { folder }
  router.post('/api/folders', async ({ req, env, user }) => {
    const body = await readJson(req);
    const id = String(pick<string>(body, 'id') ?? newId());
    const name = String(pick<string>(body, 'name') ?? '');
    if (!name) throw new HttpError(400, 'Il nome della cartella è obbligatorio', 'bad_request');
    const now = nowIso();
    const updatedAt = String(pick<string>(body, 'updatedAt', 'updated_at') ?? now);
    try {
      await env.DB
        .prepare('INSERT INTO folders (id, user_id, name, color, "sort", deleted, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?)')
        .bind(id, user!.id, name, pick<string>(body, 'color') ?? null, Number(pick<number>(body, 'sort') ?? 0), updatedAt)
        .run();
    } catch (e) {
      if (String(e).includes('UNIQUE')) throw new HttpError(409, 'Esiste già una cartella con questo id', 'duplicate_id');
      throw e;
    }
    const folder = await env.DB.prepare('SELECT * FROM folders WHERE user_id = ? AND id = ?').bind(user!.id, id).first<FolderRow>();
    return json({ folder }, { status: 201 });
  });

  // PUT /api/folders/:id → update LWW su updated_at { name?, color?, sort?, deleted? }
  router.put('/api/folders/:id', async ({ req, env, user, params }) => {
    const body = await readJson(req);
    const existing = await env.DB
      .prepare('SELECT * FROM folders WHERE user_id = ? AND id = ?')
      .bind(user!.id, params.id)
      .first<FolderRow>();
    if (!existing) throw new HttpError(404, 'Cartella non trovata', 'not_found');

    const incomingUpdatedAt = String(pick<string>(body, 'updatedAt', 'updated_at') ?? nowIso());
    if (incomingUpdatedAt <= existing.updated_at) {
      return json({ folder: existing, conflict: true }); // LWW: vince il server
    }

    await env.DB
      .prepare('UPDATE folders SET name = ?, color = ?, "sort" = ?, deleted = ?, updated_at = ? WHERE user_id = ? AND id = ?')
      .bind(
        String(pick<string>(body, 'name') ?? existing.name),
        pick<string>(body, 'color') ?? existing.color,
        Number(pick<number>(body, 'sort') ?? existing.sort),
        Number(pick<number>(body, 'deleted') ?? existing.deleted),
        incomingUpdatedAt,
        user!.id,
        params.id,
      )
      .run();
    const folder = await env.DB.prepare('SELECT * FROM folders WHERE user_id = ? AND id = ?').bind(user!.id, params.id).first<FolderRow>();
    return json({ folder });
  });

  // DELETE /api/folders/:id → soft delete
  router.delete('/api/folders/:id', async ({ env, user, params }) => {
    const existing = await env.DB
      .prepare('SELECT id FROM folders WHERE user_id = ? AND id = ?')
      .bind(user!.id, params.id)
      .first<{ id: string }>();
    if (!existing) throw new HttpError(404, 'Cartella non trovata', 'not_found');
    await env.DB
      .prepare('UPDATE folders SET deleted = 1, updated_at = ? WHERE user_id = ? AND id = ?')
      .bind(nowIso(), user!.id, params.id)
      .run();
    return json({ ok: true });
  });
}
