// Entry point del Worker: router minimale, CORS, helper JSON e composizione delle route.
import { nowIso, requireAuth } from './auth';
import { registerAttachmentRoutes } from './routes/attachments.routes';
import { registerAuthRoutes } from './routes/auth.routes';
import { registerFolderRoutes } from './routes/folders.routes';
import { registerHwrRoutes } from './routes/hwr.routes';
import { registerNoteRoutes } from './routes/notes.routes';
import { registerSyncRoutes } from './routes/sync.routes';
import type { AuthUser, Env } from './types';

// ---------- helper JSON / errori ----------
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string = 'error',
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function err(status: number, message: string, code = 'error'): Response {
  return json({ error: { status, code, message } }, { status });
}

export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  const text = await req.text();
  if (!text) throw new HttpError(400, 'Body della richiesta mancante', 'bad_request');
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(400, 'JSON non valido', 'bad_json');
  }
}

/** Ritorna il primo valore non null/undefined tra le chiavi date (accetta camelCase o snake_case). */
export function pick<T = unknown>(obj: Record<string, unknown>, ...keys: string[]): T | undefined {
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null) return v as T;
  }
  return undefined;
}

// ---------- contesto e router ----------
export interface Ctx {
  req: Request;
  env: Env;
  params: Record<string, string>;
  /** Valorizzato solo sulle route con auth: true (garantito dal router). */
  user?: AuthUser;
}

type Handler = (ctx: Ctx) => Promise<Response> | Response;

interface Route {
  method: string;
  regex: RegExp;
  keys: string[];
  handler: Handler;
  auth: boolean;
}

export class Router {
  private routes: Route[] = [];

  private add(method: string, path: string, handler: Handler, auth: boolean): void {
    const keys: string[] = [];
    const pattern = path
      .replace(/\/+$/, '') // ignora slash finali nel pattern
      .replace(/:[^/]+/g, (m) => ((keys.push(m.slice(1)), '([^/]+)'))) // :param → gruppo
      .replace(/\*(\w+)/g, (m) => ((keys.push(m.slice(1)), '(.+)'))); // *param → wildcard (con slash)
    this.routes.push({ method, regex: new RegExp(`^${pattern}/?$`), keys, handler, auth });
  }

  get(path: string, handler: Handler, opts: { auth?: boolean } = {}): void {
    this.add('GET', path, handler, opts.auth ?? true);
  }
  post(path: string, handler: Handler, opts: { auth?: boolean } = {}): void {
    this.add('POST', path, handler, opts.auth ?? true);
  }
  put(path: string, handler: Handler, opts: { auth?: boolean } = {}): void {
    this.add('PUT', path, handler, opts.auth ?? true);
  }
  delete(path: string, handler: Handler, opts: { auth?: boolean } = {}): void {
    this.add('DELETE', path, handler, opts.auth ?? true);
  }

  async dispatch(req: Request, env: Env): Promise<Response> {
    const path = new URL(req.url).pathname;
    for (const r of this.routes) {
      if (r.method !== req.method) continue;
      const m = r.regex.exec(path);
      if (!m) continue;
      const params: Record<string, string> = {};
      r.keys.forEach((k, i) => {
        params[k] = decodeURIComponent(m[i + 1] ?? '');
      });
      let user: AuthUser | undefined;
      if (r.auth) {
        user = (await requireAuth(req, env)) ?? undefined;
        if (!user) return err(401, 'Token mancante o non valido', 'unauthorized');
      }
      return await r.handler({ req, env, params, user });
    }
    return err(404, `Nessuna rotta per ${req.method} ${path}`, 'not_found');
  }
}

// ---------- CORS ----------
function corsHeaders(env: Env, req: Request): Headers {
  const h = new Headers();
  const configured = (env.ALLOWED_ORIGIN ?? '*').trim();
  let origin = '*';
  if (configured !== '*') {
    const list = configured.split(',').map((s) => s.trim()).filter(Boolean);
    const reqOrigin = req.headers.get('Origin');
    origin = reqOrigin && list.includes(reqOrigin) ? reqOrigin : (list[0] ?? '*');
  }
  h.set('Access-Control-Allow-Origin', origin);
  if (origin !== '*') h.set('Vary', 'Origin');
  h.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  h.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  h.set('Access-Control-Max-Age', '86400');
  return h;
}

// ---------- registrazione route ----------
const router = new Router();
router.get('/api/health', () => json({ ok: true, time: nowIso() }), { auth: false });
registerAuthRoutes(router);
registerNoteRoutes(router);
registerFolderRoutes(router);
registerSyncRoutes(router);
registerAttachmentRoutes(router);
registerHwrRoutes(router);

// ---------- worker ----------
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const cors = corsHeaders(env, req);
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors }); // preflight
    }
    let res: Response;
    try {
      res = await router.dispatch(req, env);
    } catch (e) {
      if (e instanceof HttpError) {
        res = err(e.status, e.message, e.code);
      } else {
        console.error('Unhandled error:', e);
        res = err(500, 'Errore interno del server', 'internal');
      }
    }
    // fonde gli header CORS in ogni risposta
    const out = new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    });
    for (const [k, v] of cors.entries()) out.headers.set(k, v);
    return out;
  },
};
