// Allegati locali su file (expo-file-system) + registro nel DB locale di
// @note-app/shared (tabella `attachments`, dirty=1 → upload al prossimo syncNow).
//
// - fsAttachmentStore implementa AttachmentStore di @note-app/shared e viene
//   passata a syncNow({ attachmentStore }) per upload/download binari.
// - registerLocalAttachment salva i byte su disco e inserisce i metadati dirty.
// - saveDrawingStrokes / loadDrawingStrokes serializzano gli stroke del disegno
//   (blocco `drawing`) come JSON in un attachment.
import * as FileSystem from 'expo-file-system';

import { getAttachmentLocal, nowIso, upsertAttachmentLocal, uuidv4 } from '@note-app/shared';

import type { AttachmentKind, AttachmentMeta, AttachmentStore, LocalAttachment } from '@note-app/shared';

import type { Stroke } from '../types';

import { base64ToBytes, bytesToBase64, bytesToUtf8, sha256Hex, utf8ToBytes } from './binary';

const DIR = `${FileSystem.documentDirectory ?? 'file://' }attachments/`;

/** AttachmentStore su expo-file-system: file binari in documentDirectory/attachments/<id>.bin. */
export const fsAttachmentStore: AttachmentStore = {
  async save(id, bytes) {
    await FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => {});
    const path = `${DIR}${id}.bin`;
    await FileSystem.writeAsStringAsync(path, bytesToBase64(bytes), {
      encoding: FileSystem.EncodingType.Base64,
    });
    return path;
  },
  async load(id) {
    try {
      const b64 = await FileSystem.readAsStringAsync(`${DIR}${id}.bin`, {
        encoding: FileSystem.EncodingType.Base64,
      });
      return base64ToBytes(b64);
    } catch {
      return null;
    }
  },
};

export interface RegisterAttachmentInput {
  /** uuid del attachment; se omesso ne viene generato uno */
  id?: string;
  noteId: string;
  blockId: string;
  kind: AttachmentKind;
  fileName: string;
  mimeType: string;
  /** sorgente: uri di un file locale oppure bytes diretti */
  uri?: string;
  bytes?: Uint8Array;
}

/**
 * Salva un allegato su disco (via fsAttachmentStore) e registra i metadati nel
 * DB locale con dirty=1 (così syncNow lo uploada) e downloaded=1 (è locale).
 * Ritorna i metadati completi.
 */
export async function registerLocalAttachment(input: RegisterAttachmentInput): Promise<AttachmentMeta> {
  let bytes = input.bytes ?? null;
  if (!bytes && input.uri) {
    const b64 = await FileSystem.readAsStringAsync(input.uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    bytes = base64ToBytes(b64);
  }
  if (!bytes || bytes.length === 0) throw new Error('registerLocalAttachment: sorgente vuota');

  const id = input.id ?? uuidv4();
  const now = nowIso();
  const meta: AttachmentMeta = {
    id,
    noteId: input.noteId,
    blockId: input.blockId,
    kind: input.kind,
    mimeType: input.mimeType,
    size: bytes.length,
    sha256: sha256Hex(bytes),
    url: null,
    createdAt: now,
    updatedAt: now,
  };
  const localPath = await fsAttachmentStore.save(id, bytes, meta);
  upsertAttachmentLocal(meta, { dirty: true, downloaded: true, localPath });
  return meta;
}

export interface ImageAssetLike {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
  width?: number;
  height?: number;
}

/** Registra un'immagine scelta dalla galleria come attachment del blocco. Ritorna l'attachmentId. */
export async function registerImageAsset(noteId: string, blockId: string, asset: ImageAssetLike): Promise<string> {
  const ext = (asset.uri.split('.').pop() ?? 'jpg').split('?')[0]?.toLowerCase() || 'jpg';
  const meta = await registerLocalAttachment({
    noteId,
    blockId,
    kind: 'image',
    fileName: asset.fileName ?? `image.${ext}`,
    mimeType: asset.mimeType ?? (ext === 'png' ? 'image/png' : 'image/jpeg'),
    uri: asset.uri,
  });
  return meta.id;
}

// cache in-memory degli stroke (evita di rileggere il file ad ogni render)
const drawingCache = new Map<string, Stroke[]>();

/**
 * Salva gli stroke di un blocco disegno come attachment JSON (kind 'drawing').
 * Se attachmentId è null ne crea uno nuovo; ritorna sempre l'id da mettere in
 * payload.attachmentId.
 */
export async function saveDrawingStrokes(
  noteId: string,
  blockId: string,
  attachmentId: string | null,
  strokes: Stroke[],
): Promise<string> {
  const id = attachmentId ?? uuidv4();
  drawingCache.set(id, strokes);
  const bytes = utf8ToBytes(JSON.stringify(strokes));
  await registerLocalAttachment({
    id,
    noteId,
    blockId,
    kind: 'drawing',
    fileName: `${id}.json`,
    mimeType: 'application/json',
    bytes,
  });
  return id;
}

/** Legge gli stroke di un blocco disegno dall'attachment (cache + file). */
export async function loadDrawingStrokes(attachmentId: string): Promise<Stroke[]> {
  const cached = drawingCache.get(attachmentId);
  if (cached) return cached;
  const bytes = await fsAttachmentStore.load(attachmentId);
  if (!bytes) return [];
  try {
    const strokes = JSON.parse(bytesToUtf8(bytes)) as Stroke[];
    drawingCache.set(attachmentId, strokes);
    return Array.isArray(strokes) ? strokes : [];
  } catch {
    return [];
  }
}

/** URI locale di un allegato (per <Image source={{ uri }} />), null se assente. */
export function getAttachmentUri(attachmentId: string): string | null {
  if (!attachmentId) return null;
  return getAttachmentLocal(attachmentId)?.localPath ?? null;
}

/** Come sopra ma asincrono: se manca localPath ma i byte sono nello store, li riscrive e ritorna il path. */
export async function ensureAttachmentUri(attachmentId: string): Promise<string | null> {
  if (!attachmentId) return null;
  const local = getAttachmentLocal(attachmentId);
  if (local?.localPath) return local.localPath;
  const bytes = await fsAttachmentStore.load(attachmentId);
  if (!bytes) return null;
  const meta: LocalAttachment = local
    ? { ...local, localPath: null, downloaded: local.downloaded, dirty: local.dirty }
    : {
        id: attachmentId,
        noteId: '',
        blockId: '',
        kind: 'image',
        mimeType: 'application/octet-stream',
        size: bytes.length,
        sha256: sha256Hex(bytes),
        url: null,
        createdAt: nowIso(),
        updatedAt: nowIso(),
        localPath: null,
        downloaded: false,
        dirty: true,
      };
  return fsAttachmentStore.save(attachmentId, bytes, meta);
}
