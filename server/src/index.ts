interface Env {
  DB: D1Database;
  SYNC_TOKEN?: string;
}

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });
}

type NoteRow = {
  id: string;
  folder_id: string;
  title: string;
  content: string;
  updated_at: number;
  device_id: string;
  deleted: number;
};

type FolderRow = {
  id: string;
  name: string;
  updated_at: number;
  deleted: number;
};

function noteToDto(r: NoteRow) {
  return {
    id: r.id,
    folder_id: r.folder_id,
    title: r.title,
    content: r.content,
    updated_at: r.updated_at,
    device_id: r.device_id,
    deleted: r.deleted === 1,
  };
}

function folderToDto(r: FolderRow) {
  return { id: r.id, name: r.name, updated_at: r.updated_at, deleted: r.deleted === 1 };
}

async function upsertNote(env: Env, n: any): Promise<void> {
  const existing = await env.DB.prepare("SELECT updated_at FROM note WHERE id = ?")
    .bind(n.id)
    .first<{ updated_at: number }>();
  if (existing && !(Number(n.updated_at) > existing.updated_at)) return; // last-write-wins
  await env.DB.prepare(
    "INSERT OR REPLACE INTO note (id, folder_id, title, content, updated_at, device_id, deleted) VALUES (?, ?, ?, ?, ?, ?, ?)"
  )
    .bind(n.id, n.folder_id, n.title, n.content, Number(n.updated_at), n.device_id, n.deleted ? 1 : 0)
    .run();
}

async function upsertFolder(env: Env, f: any): Promise<void> {
  const existing = await env.DB.prepare("SELECT updated_at FROM folder WHERE id = ?")
    .bind(f.id)
    .first<{ updated_at: number }>();
  if (existing && !(Number(f.updated_at) > existing.updated_at)) return; // last-write-wins
  await env.DB.prepare(
    "INSERT OR REPLACE INTO folder (id, name, updated_at, deleted) VALUES (?, ?, ?, ?)"
  )
    .bind(f.id, f.name, Number(f.updated_at), f.deleted ? 1 : 0)
    .run();
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return json({ error: "not found" }, 404);
    if (!env.SYNC_TOKEN) {
      return json({ error: "SYNC_TOKEN non configurato (wrangler secret put SYNC_TOKEN)" }, 500);
    }
    if (request.headers.get("Authorization") !== `Bearer ${env.SYNC_TOKEN}`) {
      return json({ error: "unauthorized" }, 401);
    }

    if (url.pathname === "/api/health" && request.method === "GET") {
      return json({ ok: true });
    }

    if (url.pathname === "/api/sync" && request.method === "GET") {
      const since = Number(url.searchParams.get("since") ?? "0") || 0;
      const notes =
        (await env.DB.prepare("SELECT * FROM note WHERE updated_at > ? ORDER BY updated_at ASC")
          .bind(since)
          .all<NoteRow>()).results ?? [];
      const folders =
        (await env.DB.prepare("SELECT * FROM folder WHERE updated_at > ? ORDER BY updated_at ASC")
          .bind(since)
          .all<FolderRow>()).results ?? [];
      return json({ notes: notes.map(noteToDto), folders: folders.map(folderToDto) });
    }

    const noteMatch = url.pathname.match(/^\/api\/notes\/([0-9a-f]{32})$/);
    if (noteMatch && request.method === "PUT") {
      const body = (await request.json()) as any;
      if (!body.id || body.id !== noteMatch[1]) return json({ error: "id mismatch" }, 400);
      await upsertNote(env, body);
      return json({ ok: true });
    }

    const folderMatch = url.pathname.match(/^\/api\/folders\/([0-9a-f]{32})$/);
    if (folderMatch && request.method === "PUT") {
      const body = (await request.json()) as any;
      if (!body.id || body.id !== folderMatch[1]) return json({ error: "id mismatch" }, 400);
      await upsertFolder(env, body);
      return json({ ok: true });
    }

    return json({ error: "not found" }, 404);
  },
};
