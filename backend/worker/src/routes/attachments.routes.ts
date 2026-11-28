// Allegati su R2: upload (multipart/form-data oppure JSON base64) e download in streaming.
// Le chiavi sono sempre `<userId>/<uuid><ext>`: il download è allowed solo se la chiave
// inizia con `<userId>/` dell'utente autenticato (check di ownership).
import { newId } from '../auth';
import { err, HttpError, json, pick, readJson } from '../index';
import type { Router } from '../index';

function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80) || 'file';
}

function attachmentKey(userId: string, fileName: string): string {
  const ext = (sanitizeFileName(fileName).match(/(\.[a-zA-Z0-9]{1,10})$/)?.[1] ?? '').toLowerCase();
  return `${userId}/${newId()}${ext}`;
}

export function registerAttachmentRoutes(router: Router): void {
  // POST /api/attachments
  //  - multipart/form-data con campo "file"
  //  - oppure JSON { filename, contentType?, dataBase64 }
  // → 201 { key, size, contentType }
  router.post('/api/attachments', async ({ req, env, user }) => {
    const uid = user!.id;
    const contentTypeHeader = req.headers.get('Content-Type') ?? '';
    let key: string;
    let data: ArrayBuffer;
    let contentType = 'application/octet-stream';
    let size: number;
    let originalName = 'file';

    if (contentTypeHeader.includes('multipart/form-data')) {
      const form = await req.formData();
      const file = form.get('file') as unknown as File | null;
      if (file === null || typeof file === 'string') throw new HttpError(400, 'Campo "file" mancante (multipart)', 'bad_request');
      originalName = file.name || 'file';
      key = attachmentKey(uid, originalName);
      contentType = file.type || contentType;
      data = await file.arrayBuffer();
      size = file.size;
    } else {
      const body = await readJson(req);
      const dataBase64 = pick<string>(body, 'dataBase64', 'data_base64');
      if (!dataBase64) throw new HttpError(400, 'dataBase64 mancante', 'bad_request');
      originalName = String(pick<string>(body, 'filename', 'name') ?? 'file');
      key = attachmentKey(uid, originalName);
      contentType = String(pick<string>(body, 'contentType', 'content_type') ?? contentType);
      const bin = atob(dataBase64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      data = bytes.buffer;
      size = bytes.byteLength;
    }

    await env.ATTACHMENTS.put(key, data, {
      httpMetadata: { contentType },
      customMetadata: { userId: uid, originalName },
    });
    return json({ key, size, contentType }, { status: 201 });
  });

  // GET /api/attachments/*key → stream dall'oggetto R2 (solo se owner)
  router.get('/api/attachments/*key', async ({ env, user, params }) => {
    const key = params.key ?? '';
    if (!key.startsWith(`${user!.id}/`)) {
      return err(403, 'Non hai accesso a questo allegato', 'forbidden');
    }
    const obj = await env.ATTACHMENTS.get(key);
    if (!obj) return err(404, 'Allegato non trovato', 'not_found');
    const headers = new Headers();
    headers.set('Content-Type', obj.httpMetadata?.contentType ?? 'application/octet-stream');
    headers.set('Content-Length', String(obj.size));
    headers.set('ETag', obj.httpEtag);
    headers.set('Cache-Control', 'private, max-age=31536000, immutable');
    return new Response(obj.body, { status: 200, headers });
  });
}
