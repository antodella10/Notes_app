// DB locale: implementazione reale in @note-app/shared (expo-sqlite, API sincrona
// openDatabaseSync — schema notes/outbox/folders/attachments/meta).
// Questo modulo wrappa solo l'init "una volta sola" e riesporta le API del DB.
import { getDb, initDb } from '@note-app/shared';

export {
  clearOutboxForNote,
  closeDb,
  enqueueChange,
  getAttachmentLocal,
  getDb,
  getDeviceId,
  getFolderLocal,
  getLastSync,
  getMeta,
  getNoteLocal,
  getUserId,
  initDb,
  listAttachmentsLocal,
  listFoldersLocal,
  listNotesLocal,
  listOutbox,
  purgeNoteLocal,
  removeOutboxEntries,
  saveLocalNote,
  setAttachmentDownloaded,
  setAttachmentUploaded,
  setLastSync,
  setMeta,
  setNoteDirty,
  setUserId,
  upsertAttachmentLocal,
  upsertFolderLocal,
  upsertNoteLocal,
} from '@note-app/shared';

export type { LocalAttachment, LocalFolder, LocalNote } from '@note-app/shared';

let initialized = false;

/** Apre (o crea) note-app.db ed esegue lo schema; idempotente. Da chiamare prima di usare il DB. */
export function ensureDb() {
  if (!initialized) {
    initDb();
    initialized = true;
  }
  return getDb();
}
