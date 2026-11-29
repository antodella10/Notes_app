/**
 * Client API REST per il backend Cloudflare Worker.
 *
 * Uso:
 *   const api = createApiClient();                 // baseUrl da EXPO_PUBLIC_API_URL o default
 *   const api = createApiClient('https://...');    // baseUrl esplicito
 *   api.setToken(token); api.getToken();
 *   api.onUnauthorized(() => logout());            // 401 → logout automatico
 */
import type {
  AttachmentKind,
  AttachmentMeta,
  AuthResponse,
  Folder,
  Note,
  SyncRequest,
  SyncResponse,
  User,
} from './types';

/** Default: worker Cloudflare. Override via env EXPO_PUBLIC_API_URL o parametro di createApiClient. */
export const DEFAULT_BASE_URL = 'https://note-app-worker.<account>.workers.dev';

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export class ApiError extends Error {
  /** 0 = errore di rete (fetch fallita). */
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Legge EXPO_PUBLIC_API_URL (inlined da Expo in process.env). */
function readEnvApiUrl(): string | undefined {
  try {
    const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } })
      .process;
    const v = proc?.env?.EXPO_PUBLIC_API_URL;
    return typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Risolve il baseUrl: parametro esplicito > env EXPO_PUBLIC_API_URL > DEFAULT_BASE_URL.
 * Rimuove gli slash finali.
 */
export function resolveBaseUrl(explicit?: string): string {
  const raw = explicit ?? readEnvApiUrl() ?? DEFAULT_BASE_URL;
  return raw.replace(/\/+$/, '');
}

export interface ApiClientOptions {
  baseUrl?: string;
  /** fetch custom (utile nei test). Default: fetch globale. */
  fetchFn?: FetchFn;
}

export interface UploadAttachmentInput {
  /** id client (uuid) — se omesso il server ne genera uno */
  id?: string;
  noteId: string;
  blockId: string;
  kind: AttachmentKind;
  fileName: string;
  mimeType: string;
  /** Sorgente file: una tra uri (native), blob (web) o data (bytes). */
  uri?: string;
  blob?: Blob;
  data?: ArrayBuffer | Uint8Array;
}

export interface ApiClient {
  readonly baseUrl: string;

  /** Imposta il token JWT (in memoria). */
  setToken(token: string | null): void;
  getToken(): string | null;
  /** Handler chiamato su qualsiasi risposta 401 (l'app lo usa per fare logout). */
  onUnauthorized(handler: (() => void) | null): void;

  // auth — /api/auth/*
  login(email: string, password: string): Promise<AuthResponse>;
  register(email: string, password: string, displayName: string): Promise<AuthResponse>;
  logout(): Promise<void>;
  me(): Promise<User>;

  // notes — /api/notes
  listNotes(opts?: {
    since?: string | null;
    folderId?: string;
    includeDeleted?: boolean;
  }): Promise<Note[]>;
  getNote(id: string): Promise<Note>;
  createNote(note: Note): Promise<Note>;
  updateNote(id: string, note: Note): Promise<Note>;
  /** Soft-delete. */
  deleteNote(id: string): Promise<void>;

  // folders — /api/folders
  listFolders(): Promise<Folder[]>;
  createFolder(folder: Folder): Promise<Folder>;
  updateFolder(id: string, folder: Folder): Promise<Folder>;
  deleteFolder(id: string): Promise<void>;

  // sync — /api/sync
  sync(request: SyncRequest): Promise<SyncResponse>;

  // attachments — /api/attachments
  uploadAttachment(input: UploadAttachmentInput): Promise<AttachmentMeta>;
  getAttachment(id: string): Promise<AttachmentMeta>;
  /** Scarica i byte dell'allegato (endpoint autenticato). */
  downloadAttachment(id: string): Promise<ArrayBuffer>;
  deleteAttachment(id: string): Promise<void>;

  // hwr — /api/hwr
  /** Riconoscimento formula manoscritta server-side (Workers AI vision). */
  hwr(imageDataUri: string): Promise<HwrResponse>;

  // ai — /api/stt, /api/ocr, /api/ai/assist
  /**
   * Speech-to-text server-side (Workers AI Whisper).
   * `audio`: data URI ("data:audio/mpeg;base64,...") oppure chiave allegato
   * ("<userId>/<uuid>.ext") di un audio già caricato su R2.
   */
  stt(audioDataUriOrAttachmentKey: string): Promise<SttResponse>;
  /** OCR server-side (Workers AI vision): estrae il testo leggibile da un'immagine. */
  ocr(imageDataUri: string): Promise<OcrResponse>;
  /** Operazioni LLM sul testo (Workers AI). */
  aiAssist(text: string, op: AssistOp, targetLang?: string): Promise<AssistResponse>;
}

/** Risposta di POST /api/hwr: LaTeX ripulito della formula riconosciuta ("" se nessuna formula). */
export interface HwrResponse {
  latex: string;
}

/** Risposta di POST /api/stt: testo trascritto ("" se nessuna parlata riconosciuta). */
export interface SttResponse {
  text: string;
}

/** Risposta di POST /api/ocr: testo leggibile estratto dall'immagine ("" se nessun testo). */
export interface OcrResponse {
  text: string;
}

/** Operazioni ammesse da POST /api/ai/assist. */
export type AssistOp = 'summarize' | 'format' | 'translate';

/** Risposta di POST /api/ai/assist: risultato elaborato dal modello. */
export interface AssistResponse {
  result: string;
}

export function createApiClient(
  baseUrlOrOptions?: string | ApiClientOptions,
): ApiClient {
  const options: ApiClientOptions =
    typeof baseUrlOrOptions === 'string' ? { baseUrl: baseUrlOrOptions } : baseUrlOrOptions ?? {};
  const baseUrl = resolveBaseUrl(options.baseUrl);
  const fetchFn: FetchFn =
    options.fetchFn ?? ((input, init) => fetch(input, init));

  let token: string | null = null;
  let unauthorizedHandler: (() => void) | null = null;

  function authHeaders(): Record<string, string> {
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  async function parseError(res: Response): Promise<ApiError> {
    let details: unknown;
    let message = `HTTP ${res.status}`;
    let code = `HTTP_${res.status}`;
    try {
      const body = await res.json();
      details = body;
      const b = body as { error?: string; code?: string; message?: string };
      if (typeof b.error === 'string') message = b.error;
      else if (typeof b.message === 'string') message = b.message;
      if (typeof b.code === 'string') code = b.code;
    } catch {
      // corpo non JSON
    }
    return new ApiError(res.status, code, message, details);
  }

  async function request<T>(
    path: string,
    init: { method?: string; body?: unknown; form?: FormData } = {},
  ): Promise<T> {
    const headers: Record<string, string> = { ...authHeaders() };
    let body: BodyInit | undefined;
    if (init.form) {
      body = init.form; // il browser/Metro imposta Content-Type multipart con boundary
    } else if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(init.body);
    }

    let res: Response;
    try {
      res = await fetchFn(`${baseUrl}${path}`, { method: init.method ?? 'GET', headers, body });
    } catch (err) {
      throw new ApiError(
        0,
        'NETWORK_ERROR',
        err instanceof Error ? err.message : 'Errore di rete',
      );
    }

    if (res.status === 401) {
      unauthorizedHandler?.();
      throw new ApiError(401, 'UNAUTHORIZED', 'Token mancante o non valido');
    }
    if (!res.ok) throw await parseError(res);
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  const client: ApiClient = {
    baseUrl,

    setToken(t) {
      token = t;
    },
    getToken() {
      return token;
    },
    onUnauthorized(handler) {
      unauthorizedHandler = handler;
    },

    // ---------------------------------------------------------- auth ----
    async login(email, password) {
      const res = await request<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      token = res.token;
      return res;
    },
    async register(email, password, displayName) {
      const res = await request<AuthResponse>('/api/auth/register', {
        method: 'POST',
        body: { email, password, displayName },
      });
      token = res.token;
      return res;
    },
    async logout() {
      try {
        await request<undefined>('/api/auth/logout', { method: 'POST' });
      } finally {
        token = null;
      }
    },
    me: () => request<User>('/api/auth/me'),

    // --------------------------------------------------------- notes ----
    async listNotes(opts = {}) {
      const params = new URLSearchParams();
      if (opts.since) params.set('since', opts.since);
      if (opts.folderId) params.set('folderId', opts.folderId);
      if (opts.includeDeleted) params.set('includeDeleted', '1');
      const qs = params.toString();
      return request<Note[]>(`/api/notes${qs ? `?${qs}` : ''}`);
    },
    getNote: (id) => request<Note>(`/api/notes/${encodeURIComponent(id)}`),
    createNote: (note) =>
      request<Note>('/api/notes', { method: 'POST', body: note }),
    updateNote: (id, note) =>
      request<Note>(`/api/notes/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: note,
      }),
    deleteNote: (id) =>
      request<undefined>(`/api/notes/${encodeURIComponent(id)}`, { method: 'DELETE' }),

    // ------------------------------------------------------- folders ----
    listFolders: () => request<Folder[]>('/api/folders'),
    createFolder: (folder) =>
      request<Folder>('/api/folders', { method: 'POST', body: folder }),
    updateFolder: (id, folder) =>
      request<Folder>(`/api/folders/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: folder,
      }),
    deleteFolder: (id) =>
      request<undefined>(`/api/folders/${encodeURIComponent(id)}`, { method: 'DELETE' }),

    // ---------------------------------------------------------- sync ----
    sync: (req) => request<SyncResponse>('/api/sync', { method: 'POST', body: req }),

    // --------------------------------------------------- attachments ----
    async uploadAttachment(input) {
      const form = new FormData();
      if (input.id) form.append('id', input.id);
      form.append('noteId', input.noteId);
      form.append('blockId', input.blockId);
      form.append('kind', input.kind);
      let file: Blob | { uri: string; name: string; type: string };
      if (input.blob) {
        file = input.blob;
      } else if (input.data) {
        file = new Blob([input.data as BlobPart], { type: input.mimeType });
      } else if (input.uri) {
        // React Native: formato { uri, name, type }
        file = { uri: input.uri, name: input.fileName, type: input.mimeType };
      } else {
        throw new ApiError(0, 'BAD_REQUEST', 'uploadAttachment: manca uri, blob o data');
      }
      form.append('file', file as Blob, input.fileName);
      return request<AttachmentMeta>('/api/attachments', { method: 'POST', form });
    },
    getAttachment: (id) =>
      request<AttachmentMeta>(`/api/attachments/${encodeURIComponent(id)}`),
    async downloadAttachment(id) {
      let res: Response;
      try {
        res = await fetchFn(
          `${baseUrl}/api/attachments/${encodeURIComponent(id)}/download`,
          { method: 'GET', headers: authHeaders() },
        );
      } catch (err) {
        throw new ApiError(
          0,
          'NETWORK_ERROR',
          err instanceof Error ? err.message : 'Errore di rete',
        );
      }
      if (res.status === 401) {
        unauthorizedHandler?.();
        throw new ApiError(401, 'UNAUTHORIZED', 'Token mancante o non valido');
      }
      if (!res.ok) throw await parseError(res);
      return res.arrayBuffer();
    },
    deleteAttachment: (id) =>
      request<undefined>(`/api/attachments/${encodeURIComponent(id)}`, { method: 'DELETE' }),

    // ------------------------------------------------------------ hwr ----
    hwr: (imageDataUri) =>
      request<HwrResponse>('/api/hwr', { method: 'POST', body: { image: imageDataUri } }),

    // ------------------------------------------------------------- ai ----
    stt: (audioDataUriOrAttachmentKey) =>
      request<SttResponse>('/api/stt', {
        method: 'POST',
        body: { audio: audioDataUriOrAttachmentKey },
      }),
    ocr: (imageDataUri) =>
      request<OcrResponse>('/api/ocr', { method: 'POST', body: { image: imageDataUri } }),
    aiAssist: (text, op, targetLang) =>
      request<AssistResponse>('/api/ai/assist', {
        method: 'POST',
        body: targetLang !== undefined ? { text, op, targetLang } : { text, op },
      }),
  };

  return client;
}
