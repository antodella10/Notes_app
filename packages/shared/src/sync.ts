/**
 * Sync engine offline-first.
 *
 * Flusso di syncNow():
 *   1. PUSH  — legge l'outbox locale e invia POST /api/sync con { deviceId, since, changes }
 *   2. PULL  — applica le note/cartelle/allegati ricevuti con confronto LWW
 *              (updatedAt, poi revision, poi deviceId come tie-break deterministico)
 *   3. ALLEGATI — upload dei dirty=1 e download dei nuovi metadati ricevuti
 *   4. aggiorna meta.lastSync = serverTime
 *
 * Ritorna { pushed, pulled, conflicts }.
 * Retry con backoff esponenziale (baseDelayMs * 2^attempt + jitter) su errori
 * di rete e 5xx; gli errori 4xx (salvo 408/429) non vengono ritentati.
 */
import { ApiError, type ApiClient } from './api';
import {
  clearOutboxForNote,
  getAttachmentLocal,
  getDb,
  getDeviceId,
  getFolderLocal,
  getLastSync,
  getNoteLocal,
  listOutbox,
  listPendingUploadAttachments,
  removeOutboxEntries,
  setAttachmentDownloaded,
  setAttachmentUploaded,
  setLastSync,
  setNoteDirty,
  upsertAttachmentLocal,
  upsertFolderLocal,
  upsertNoteLocal,
  type SQLiteDatabase,
} from './db';
import type {
  AttachmentMeta,
  Folder,
  Note,
  SyncChange,
  SyncConflict,
  SyncRequest,
} from './types';
import { sleep } from './util';

// ------------------------------------------------------------- store ----

/**
 * Storage binario degli allegati. Di default è in-memory (utile su web e nei
 * test); su native l'app può fornire uno store basato su expo-file-system.
 */
export interface AttachmentStore {
  /** Salva i byte e ritorna il percorso/uri locale. */
  save(id: string, bytes: Uint8Array, meta: AttachmentMeta): Promise<string>;
  /** Legge i byte locali di un allegato (per l'upload). */
  load(id: string): Promise<Uint8Array | null>;
}

const memoryMap = new Map<string, Uint8Array>();

export const memoryAttachmentStore: AttachmentStore = {
  async save(id, bytes) {
    memoryMap.set(id, bytes);
    return `memory://attachments/${id}`;
  },
  async load(id) {
    return memoryMap.get(id) ?? null;
  },
};

// ------------------------------------------------------------- types ----

export interface SyncProgress {
  phase: 'push' | 'pull' | 'attachments' | 'done';
  pushed: number;
  pulled: number;
  conflicts: number;
}

export interface SyncResult {
  pushed: number;
  pulled: number;
  conflicts: SyncConflict[];
  serverTime: string;
  lastSync: string;
}

export interface SyncOptions {
  api: ApiClient;
  /** Default: getDb() */
  database?: SQLiteDatabase;
  /** Default 4 tentativi extra oltre al primo */
  maxRetries?: number;
  /** Default 500 ms; backoff = baseDelayMs * 2^attempt + jitter(0-250ms) */
  baseDelayMs?: number;
  attachmentStore?: AttachmentStore;
  onProgress?: (p: SyncProgress) => void;
}

export class SyncError extends Error {
  readonly code: 'OFFLINE';
  constructor(code: 'OFFLINE', message: string) {
    super(message);
    this.name = 'SyncError';
    this.code = code;
  }
}

// -------------------------------------------------------------- lww ----

/**
 * Confronta due note con last-write-wins:
 *  1. updatedAt (più recente vince)
 *  2. a parità, revision (più alto vince)
 *  3. a parità, deviceId (lessicograficamente maggiore vince — deterministico)
 * Ritorna <0 se a perde, >0 se a vince, 0 se identiche.
 */
export function compareNotesLww(a: Note, b: Note): number {
  const ta = Date.parse(a.updatedAt);
  const tb = Date.parse(b.updatedAt);
  if (ta !== tb) return ta < tb ? -1 : 1;
  if (a.revision !== b.revision) return a.revision < b.revision ? -1 : 1;
  if (a.deviceId !== b.deviceId) return a.deviceId < b.deviceId ? -1 : 1;
  return 0;
}

/** Stesso confronto LWW per le cartelle. */
export function compareFoldersLww(a: Folder, b: Folder): number {
  const ta = Date.parse(a.updatedAt);
  const tb = Date.parse(b.updatedAt);
  if (ta !== tb) return ta < tb ? -1 : 1;
  if (a.revision !== b.revision) return a.revision < b.revision ? -1 : 1;
  if (a.deviceId !== b.deviceId) return a.deviceId < b.deviceId ? -1 : 1;
  return 0;
}

// ----------------------------------------------------------- online ----

/**
 * Verifica connettività:
 *  - web: navigator.onLine
 *  - native: expo-network (peer opzionale), con fallback a navigator.onLine
 * Se non rilevabile, ritorna true (ottimistico) e lascia fallire il fetch.
 */
export async function isOnline(): Promise<boolean> {
  const g = globalThis as {
    navigator?: { onLine?: boolean; product?: string };
    window?: unknown;
    document?: unknown;
  };
  const nav = g.navigator;
  const isWeb =
    typeof g.window !== 'undefined' &&
    typeof g.document !== 'undefined' &&
    nav?.product !== 'ReactNative';
  if (isWeb) return typeof nav?.onLine === 'boolean' ? nav.onLine : true;
  try {
    // specifier dinamico: se expo-network non è installato il require lancia e cade nel catch
    const moduleName = 'expo-network';
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Network = require(moduleName) as {
      getNetworkStateAsync(): Promise<{
        isConnected: boolean | null;
        isInternetReachable: boolean | null;
      }>;
    };
    const state = await Network.getNetworkStateAsync();
    if (state.isConnected === false) return false;
    if (typeof state.isInternetReachable === 'boolean') return state.isInternetReachable;
    return true;
  } catch {
    if (nav && typeof nav.onLine === 'boolean') return nav.onLine;
    return true;
  }
}

// ------------------------------------------------------------ retry ----

export interface RetryOptions {
  maxRetries: number;
  baseDelayMs: number;
  onRetry?: (attempt: number, delayMs: number, err: unknown) => void;
}

/** True se l'errore vale un retry (rete, 408, 429, 5xx). */
function isRetryable(err: unknown): boolean {
  if (err instanceof ApiError) {
    if (err.status === 0) return true; // rete
    if (err.status === 408 || err.status === 429) return true;
    return err.status >= 500;
  }
  return true; // errori sconosciuti (timeout ecc.)
}

/** Esegue fn con backoff esponenziale: delay = baseDelayMs * 2^attempt + jitter. */
export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: RetryOptions,
): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      if (!isRetryable(err) || attempt >= opts.maxRetries) throw err;
      const delay = opts.baseDelayMs * 2 ** attempt + Math.floor(Math.random() * 250);
      attempt += 1;
      opts.onRetry?.(attempt, delay, err);
      await sleep(delay);
    }
  }
}

// ------------------------------------------------------------- sync ----

/**
 * Esegue un ciclo completo di sync: push outbox → POST /api/sync → pull con
 * LWW → allegati → aggiorna lastSync. Ritorna { pushed, pulled, conflicts }.
 * Lancia SyncError('OFFLINE') se il dispositivo è offline.
 */
export async function syncNow(options: SyncOptions): Promise<SyncResult> {
  const { api } = options;
  const database = options.database ?? getDb();
  const maxRetries = options.maxRetries ?? 4;
  const baseDelayMs = options.baseDelayMs ?? 500;
  const store = options.attachmentStore ?? memoryAttachmentStore;
  const conflicts: SyncConflict[] = [];

  const emit = (phase: SyncProgress['phase'], pushed: number, pulled: number) =>
    options.onProgress?.({ phase, pushed, pulled, conflicts: conflicts.length });

  if (!(await isOnline())) {
    throw new SyncError('OFFLINE', 'Dispositivo offline: sync rimandata');
  }

  const deviceId = getDeviceId(database);
  const since = getLastSync(database);
  const retryOpts = {
    maxRetries,
    baseDelayMs,
    onRetry: (attempt: number, delayMs: number, err: unknown) =>
      options.onProgress?.({
        phase: 'push',
        pushed: 0,
        pulled: 0,
        conflicts: conflicts.length,
      }),
  };

  // ------------------------------------------------ 1) PUSH outbox ----
  const outbox = listOutbox(database);
  const changes: SyncChange[] = outbox.map((r) => ({
    op: r.op,
    noteId: r.note_id,
    note: r.payload ? (JSON.parse(r.payload) as Note) : null,
  }));
  emit('push', 0, 0);

  const request: SyncRequest = { deviceId, since, changes };
  const response = await withRetry(() => api.sync(request), retryOpts);

  const appliedNoteIds = new Set(response.applied.map((a) => a.noteId));
  const appliedRowIds = outbox
    .filter((r) => appliedNoteIds.has(r.note_id))
    .map((r) => r.id);
  removeOutboxEntries(appliedRowIds, database);
  for (const a of response.applied) setNoteDirty(a.noteId, false, database);
  const pushed = response.applied.length;
  emit('push', pushed, 0);

  // ------------------------------------------- 2) PULL + applica LWW ----
  let pulled = 0;
  emit('pull', pushed, pulled);
  for (const remote of response.notes) {
    const local = getNoteLocal(remote.id, database);
    if (!local) {
      upsertNoteLocal(remote, false, database);
      pulled += 1;
      continue;
    }
    const cmp = compareNotesLww(local, remote);
    if (cmp < 0) {
      // il server vince: applica remote; se c'erano modifiche locali in sospeso → conflict
      if (local.dirty) {
        conflicts.push({ noteId: remote.id, local, remote, winner: 'remote' });
        clearOutboxForNote(remote.id, database);
      }
      upsertNoteLocal(remote, false, database);
      pulled += 1;
    } else if (cmp > 0) {
      // la versione locale vince: resta dirty e verrà pushata al prossimo sync
      if (local.dirty) {
        conflicts.push({ noteId: remote.id, local, remote, winner: 'local' });
      }
    } else {
      // identiche: se dirty, allinea e pulisci outbox/dirty
      if (local.dirty) {
        clearOutboxForNote(remote.id, database);
        setNoteDirty(remote.id, false, database);
      }
    }
  }
  for (const remoteFolder of response.folders) {
    const localFolder = getFolderLocal(remoteFolder.id, database);
    if (!localFolder || compareFoldersLww(localFolder, remoteFolder) < 0) {
      upsertFolderLocal(remoteFolder, false, database);
    }
  }
  emit('pull', pushed, pulled);

  // ------------------------------------------------- 3) allegati --------
  emit('attachments', pushed, pulled);
  // upload allegati locali in sospeso (dirty=1)
  for (const att of listPendingUploadAttachments(database)) {
    const bytes = await store.load(att.id);
    if (!bytes) continue;
    await withRetry(
      () =>
        api.uploadAttachment({
          id: att.id,
          noteId: att.noteId,
          blockId: att.blockId,
          kind: att.kind,
          fileName: `${att.id}.bin`,
          mimeType: att.mimeType,
          data: bytes,
        }),
      retryOpts,
    );
    setAttachmentUploaded(att.id, database);
  }
  // registra metadati ricevuti e scarica i nuovi allegati
  for (const meta of response.attachments) {
    const local = getAttachmentLocal(meta.id, database);
    upsertAttachmentLocal(meta, { dirty: false, downloaded: local?.downloaded ?? false }, database);
    if (!local || !local.downloaded) {
      const bytes = await withRetry(
        async () => new Uint8Array(await api.downloadAttachment(meta.id)),
        retryOpts,
      );
      const localPath = await store.save(meta.id, bytes, meta);
      setAttachmentDownloaded(meta.id, localPath, database);
    }
  }
  emit('attachments', pushed, pulled);

  // --------------------------------------------- 4) lastSync ------------
  setLastSync(response.serverTime, database);
  const result: SyncResult = {
    pushed,
    pulled,
    conflicts,
    serverTime: response.serverTime,
    lastSync: response.serverTime,
  };
  emit('done', pushed, pulled);
  return result;
}
