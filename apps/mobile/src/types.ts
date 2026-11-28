// I tipi di dominio (Note, NoteBlock, Folder, ChecklistItem, User, AttachmentMeta...)
// arrivano dal pacchetto workspace @note-app/shared e sono gli stessi usati dal
// backend Cloudflare Worker: niente duplicati qui, solo re-export + tipi locali
// dell'UI (gli stroke del disegno a mano libera).
import type { Folder, Note, NoteBlock } from '@note-app/shared';

export type {
  AttachmentMeta,
  AuthResponse,
  ChecklistItem,
  Folder,
  LocalAttachment,
  LocalFolder,
  LocalNote,
  Note,
  NoteBlock,
  SyncConflict,
  User,
} from '@note-app/shared';

export type BlockType = NoteBlock['type'];

/** Payload dei singoli tipi di blocco (comodi per l'editor). */
export type TextPayload = Extract<NoteBlock, { type: 'text' }>['payload'];
export type ChecklistPayload = Extract<NoteBlock, { type: 'checklist' }>['payload'];
export type ImagePayload = Extract<NoteBlock, { type: 'image' }>['payload'];
export type DrawingPayload = Extract<NoteBlock, { type: 'drawing' }>['payload'];
export type MathPayload = Extract<NoteBlock, { type: 'math' }>['payload'];
export type BlockPayload = NoteBlock['payload'];

// ------------------------------------------------------------- disegno ----
// Gli stroke non viventano nel payload del blocco: il blocco `drawing` punta a
// un attachment (payload.attachmentId) il cui contenuto JSON è l'elenco stroke.

export interface StrokePoint {
  x: number;
  y: number;
}

export interface Stroke {
  id: string;
  color: string;
  width: number;
  eraser?: boolean;
  points: StrokePoint[];
}
