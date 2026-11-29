/**
 * Tipi condivisi di note-app.
 *
 * Gli stessi tipi sono usados dall'app (Expo) e dal backend (Cloudflare Worker):
 * mantenerli allineati quando si modifica lo schema.
 */
import { nowIso, uuidv4 } from './util';

// ---------------------------------------------------------------- auth ----

export interface User {
  id: string;
  email: string;
  displayName: string;
  /** ISO 8601 */
  createdAt: string;
}

export interface AuthResponse {
  user: User;
  /** JWT di accesso, da mandare come `Authorization: Bearer <token>` */
  token: string;
}

// ------------------------------------------------------------- folders ----

export interface Folder {
  id: string;
  userId: string;
  name: string;
  color: string | null;
  position: number;
  /** soft-delete */
  deleted: boolean;
  revision: number;
  deviceId: string;
  /** ISO 8601 */
  createdAt: string;
  updatedAt: string;
}

// --------------------------------------------------------------- blocks ---

export type NoteBlockType =
  | 'text'
  | 'checklist'
  | 'image'
  | 'drawing'
  | 'math'
  | 'audio'
  | 'table';

interface BlockBase {
  id: string;
}

export interface TextBlock extends BlockBase {
  type: 'text';
  payload: { text: string };
}

export interface ChecklistItem {
  id: string;
  text: string;
  checked: boolean;
}

export interface ChecklistBlock extends BlockBase {
  type: 'checklist';
  payload: { items: ChecklistItem[] };
}

export interface ImageBlock extends BlockBase {
  type: 'image';
  payload: { attachmentId: string; caption?: string; width?: number; height?: number };
}

export interface DrawingBlock extends BlockBase {
  type: 'drawing';
  payload: { attachmentId: string; width?: number; height?: number };
}

export interface MathBlock extends BlockBase {
  type: 'math';
  /** hwrSource: origine del latex quando è stato riconosciuto da HWR (server = Workers AI, device = ONNX on-device, heuristic = fallback locale). */
  payload: { latex: string; result?: string; hwrSource?: 'server' | 'device' | 'heuristic' };
}

export interface AudioBlock extends BlockBase {
  type: 'audio';
  /** durationMs: durata della registrazione; transcript: trascrizione (opzionale, es. Whisper). */
  payload: { attachmentId: string; durationMs?: number; transcript?: string };
}

export interface TableBlock extends BlockBase {
  type: 'table';
  /** rows: celle per riga (prima riga = intestazione). */
  payload: { rows: string[][] };
}

export type NoteBlock =
  | TextBlock
  | ChecklistBlock
  | ImageBlock
  | DrawingBlock
  | MathBlock
  | AudioBlock
  | TableBlock;

export type NoteBlockPayload = NoteBlock['payload'];

// ---------------------------------------------------------------- notes ---

export interface NoteCover {
  color?: string;
  style?: string;
}

export interface Note {
  id: string;
  userId: string;
  folderId: string | null;
  title: string;
  content: NoteBlock[];
  /** Testo piano derivato da `content`, indicizzato per la ricerca. */
  plainText: string;
  pinned: boolean;
  /** soft-delete */
  deleted: boolean;
  /** Quando la nota è finita nel cestino (ISO 8601), per restore/purge 30 giorni. */
  deletedAt?: string | null;
  /** Nota bloccata (gate PIN/biometria locale; il contenuto resta in chiaro su DB). */
  locked?: boolean;
  /** Tag libere per categorizzare senza cartelle. */
  tags?: string[];
  /** Promemoria (ISO 8601) o null. */
  reminderAt?: string | null;
  /** Archiviata: fuori dalla home ma non eliminata. */
  archived?: boolean;
  /** Cover personalizzata (colore/stile) o null. */
  cover?: NoteCover | null;
  /** Contatore monotono per device — tie-break LWW. */
  revision: number;
  /** Device autore dell'ultima modifica — tie-break LWW. */
  deviceId: string;
  /** ISO 8601 */
  createdAt: string;
  /** ISO 8601 — base del confronto last-write-wins. */
  updatedAt: string;
}

// ----------------------------------------------------------- attachments ---

export type AttachmentKind = 'image' | 'drawing';

export interface AttachmentMeta {
  id: string;
  noteId: string;
  blockId: string;
  kind: AttachmentKind;
  mimeType: string;
  /** byte */
  size: number;
  /** checksum esadecimale per verifica di integrità */
  sha256: string;
  /** URL (signed) di download, popolato dal server; null se non ancora caricato. */
  url: string | null;
  /** ISO 8601 */
  createdAt: string;
  updatedAt: string;
}

// ----------------------------------------------------------------- sync ---

export type SyncOp = 'create' | 'update' | 'delete';

export interface SyncChange {
  op: SyncOp;
  noteId: string;
  /** Nota completa per create/update; null per delete. */
  note: Note | null;
}

export interface SyncRequest {
  deviceId: string;
  /** Ultimo lastSync locale (ISO 8601). null = prima sync / full sync. */
  since: string | null;
  /** Outbox locale da pushare (può essere vuoto: solo pull). */
  changes: SyncChange[];
}

export interface SyncApplied {
  noteId: string;
  revision: number;
  updatedAt: string;
}

export interface SyncRejected {
  noteId: string;
  reason: string;
}

export interface SyncResponse {
  /** ISO 8601 — da salvare come nuovo lastSync locale. */
  serverTime: string;
  /** Push accettati dal server. */
  applied: SyncApplied[];
  /** Push rifiutati (es. versione locale più vecchia del server). */
  rejected: SyncRejected[];
  /** Pull: note modificate sul server da `since` (incluse quelle con deleted=true). */
  notes: Note[];
  /** Pull: cartelle modificate sul server da `since`. */
  folders: Folder[];
  /** Pull: metadati allegati nuovi/aggiornati (con `url` popolato). */
  attachments: AttachmentMeta[];
}

// ------------------------------------------------------------- conflicts ---

export interface SyncConflict {
  noteId: string;
  local: Note;
  remote: Note;
  /** quale versione ha vinto dopo il confronto LWW */
  winner: 'local' | 'remote';
}

// --------------------------------------------------------------- helper ---

/** Converte i blocchi in testo piano (per ricerca / anteprima). */
export function blocksToPlainText(content: NoteBlock[]): string {
  const parts: string[] = [];
  for (const b of content) {
    switch (b.type) {
      case 'text':
        parts.push(b.payload.text);
        break;
      case 'checklist':
        parts.push(
          b.payload.items.map((i) => `${i.checked ? '[x]' : '[ ]'} ${i.text}`).join('\n'),
        );
        break;
      case 'image':
        parts.push(b.payload.caption ?? '[immagine]');
        break;
      case 'drawing':
        parts.push('[disegno]');
        break;
      case 'math':
        parts.push(b.payload.latex);
        break;
      case 'audio':
        parts.push(b.payload.transcript ?? '[audio]');
        break;
      case 'table':
        parts.push(b.payload.rows.map((r) => r.join(' ')).join('\n'));
        break;
    }
  }
  return parts.join('\n\n').trim();
}

export interface CreateNoteInput {
  userId: string;
  deviceId: string;
  id?: string;
  folderId?: string | null;
  title?: string;
  content?: NoteBlock[];
  pinned?: boolean;
}

/** Crea una nuova nota locale (revision=1, timestamp ora). */
export function createNote(input: CreateNoteInput): Note {
  const now = nowIso();
  const content = input.content ?? [];
  return {
    id: input.id ?? uuidv4(),
    userId: input.userId,
    folderId: input.folderId ?? null,
    title: input.title ?? '',
    content,
    plainText: blocksToPlainText(content),
    pinned: input.pinned ?? false,
    deleted: false,
    revision: 1,
    deviceId: input.deviceId,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * "Tocca" una nota dopo una modifica locale: incrementa revision, aggiorna
 * deviceId/updatedAt e ricalcola plainText. Da salvare con saveLocalNote().
 */
export function touchNote(note: Note, deviceId: string): Note {
  return {
    ...note,
    revision: note.revision + 1,
    deviceId,
    updatedAt: nowIso(),
    plainText: blocksToPlainText(note.content),
  };
}
