# @note-app/shared

Tipi condivisi, client API REST e **sync engine offline-first** per note-app.
Condiviso tra l'app Expo (`apps/mobile`) e il backend Cloudflare Worker (`backend/worker`).

- Nessun build: `main` punta direttamente a `src/index.ts` (Metro/tsc lo risolvono).
- `expo-sqlite` è **peer dependency** (lo fornisce l'app); `expo-network` è peer opzionale (solo per `isOnline()` su native).
- Typecheck: `npm run typecheck` (tsc strict, vedi `tsconfig.json`).

## Struttura

```
packages/shared/
├── package.json
├── tsconfig.json          # strict
├── README.md
└── src/
    ├── index.ts           # re-export di tutto
    ├── types.ts           # User, Folder, NoteBlock, Note, SyncRequest/Response, AttachmentMeta
    ├── util.ts            # uuidv4, nowIso, sleep
    ├── api.ts             # createApiClient(baseUrl?) — REST client
    ├── db.ts              # initDb() + CRUD locale (expo-sqlite)
    ├── sync.ts            # syncNow() — push/pull LWW + allegati + retry
    └── env.d.ts
```

## Flusso di sync (`syncNow`)

```
┌────────────┐   1) POST /api/sync { deviceId, since: lastSync, changes: outbox }   ┌─────────┐
│  outbox    │ ───────────────────────────────────────────────────────────────────▶ │ Worker  │
│  (locale)  │ ◀─────────────────────────────────────────────────────────────────── │   D1    │
└────────────┘   applied[] / rejected[] / notes[] / folders[] / attachments[]      └─────────┘
                                                                                          │ 2) LWW locale
                                                                                          ▼
                                              ┌────────────┐   3) upload/download   ┌────────────┐
                                              │  DB locale │ ◀────────────────────── │  allegati  │
                                              │ (expo-sqlite)│                        │  (R2)      │
                                              └────────────┘                        └────────────┘
                                                       │
                                                       ▼ 4) meta.lastSync = serverTime
```

1. **Push**: l'outbox locale (`create|update|delete` per nota, con coalescing — una sola entry per nota) viene inviata in un'unica `POST /api/sync` insieme a `since = lastSync`. Il server risponde con `applied` / `rejected` e, nella stessa risposta, con il **pull** di tutto ciò che è cambiato dall'ultimo sync (`notes`, `folders`, `attachments`).
2. **Pull + LWW**: ogni nota remota viene confrontata con la locale (`compareNotesLww`):
   1. `updatedAt` più recente vince;
   2. a parità, `revision` più alto vince;
   3. a parità, `deviceId` lessicograficamente maggiore vince (tie-break deterministico).
   Se la nota locale era `dirty` e vince il remoto (o viceversa) il caso viene Collezionato in `conflicts[]` (`winner: 'local' | 'remote'`). Le note applicate vengono salvate con `dirty = 0`.
3. **Allegati**: upload degli allegati locali `dirty = 1` (`POST /api/attachments`, multipart) e download di quelli nuovi (`GET /api/attachments/:id/download`) tramite uno `AttachmentStore` (di default in-memory; su native l'app passa uno store su `expo-file-system`).
4. **lastSync**: `meta.lastSync = response.serverTime`.

Ritorno: `{ pushed, pulled, conflicts, serverTime, lastSync }`.

**Retry**: backoff esponenziale `baseDelayMs * 2^attempt + jitter(0–250 ms)` (default: 4 retry da 500 ms) su errori di rete, 408, 429 e 5xx. Gli altri 4xx non vengono ritentati. Gli errori 401 scatenano `onUnauthorized` (→ logout) e non vengono ritentati.

**Offline**: `syncNow()` chiama `isOnline()` (web: `navigator.onLine`; native: `expo-network`, peer opzionale) e lancia `SyncError('OFFLINE')` se il dispositivo è offline.

## Uso rapido

```ts
import {
  createApiClient, initDb, syncNow, saveLocalNote, createNote, touchNote,
  getDeviceId, listNotesLocal,
} from '@note-app/shared';

initDb();                                   // crea/apre note-app.db + deviceId uuid
const api = createApiClient();              // baseUrl: EXPO_PUBLIC_API_URL ?? default workers.dev
api.onUnauthorized(() => { /* logout */ });
await api.login('a@b.c', 'password');      // setToken automatico

const deviceId = getDeviceId();
const note = touchNote(createNote({ userId: api.getToken() ? 'me' : '', deviceId }), deviceId);
saveLocalNote(note);                        // dirty=1 + outbox

const result = await syncNow({ api });      // { pushed, pulled, conflicts, ... }
listNotesLocal();                           // note dal DB locale
```

## Client API (`createApiClient`)

`baseUrl` risolto da: parametro > env `EXPO_PUBLIC_API_URL` > `https://note-app-worker.<account>.workers.dev`.

| Metodo | Endpoint |
| --- | --- |
| `login(email, password)` / `register(email, password, displayName)` | `POST /api/auth/login` · `POST /api/auth/register` → `{ user, token }` (setToken automatico) |
| `logout()` · `me()` | `POST /api/auth/logout` · `GET /api/auth/me` |
| `listNotes({since, folderId, includeDeleted})` · `getNote(id)` | `GET /api/notes` · `GET /api/notes/:id` |
| `createNote(note)` · `updateNote(id, note)` · `deleteNote(id)` | `POST /api/notes` · `PUT /api/notes/:id` · `DELETE /api/notes/:id` (soft) |
| `listFolders()` · `createFolder(f)` · `updateFolder(id, f)` · `deleteFolder(id)` | `/api/folders`, `/api/folders/:id` |
| `sync(SyncRequest)` | `POST /api/sync` |
| `uploadAttachment({noteId, blockId, kind, fileName, mimeType, uri\|blob\|data})` | `POST /api/attachments` (multipart) |
| `getAttachment(id)` · `downloadAttachment(id)` · `deleteAttachment(id)` | `GET /api/attachments/:id` · `GET /api/attachments/:id/download` · `DELETE /api/attachments/:id` |

Ogni risposta **401** invoca `api.onUnauthorized(cb)` (usato dall'app per il logout) e lancia `ApiError{status:401, code:'UNAUTHORIZED'}`. Gli altri errori lanciano `ApiError{status, code, message, details}` (`status: 0` = errore di rete).

## Schema DB locale (expo-sqlite, `note-app.db`)

```sql
notes(id PK, user_id, folder_id, title, content JSON, plain_text,
      pinned, deleted, revision, device_id, dirty,        -- dirty=1 → da pushare
      created_at, updated_at)
outbox(id PK autoincrement, op CHECK IN ('create','update','delete'),
       note_id, payload JSON|null, revision, device_id, updated_at, created_at)
folders(id PK, user_id, name, color, position, deleted, revision, device_id, dirty,
        created_at, updated_at)
attachments(id PK, note_id, block_id, kind, mime_type, size, sha256, url,
            local_path, downloaded, dirty,               -- dirty=1 → da uploadare
            created_at, updated_at)
meta(key PK, value)   -- chiavi: lastSync, deviceId (uuid persistente), userId
```

API DB esportate: `initDb/getDb/closeDb`, `getDeviceId/getLastSync/setLastSync/getUserId/setUserId`,
`saveLocalNote/upsertNoteLocal/getNoteLocal/listNotesLocal/setNoteDirty/purgeNoteLocal`,
`enqueueChange/listOutbox/removeOutboxEntries/clearOutboxForNote`,
`upsertFolderLocal/getFolderLocal/listFoldersLocal`,
`upsertAttachmentLocal/getAttachmentLocal/listAttachmentsLocal/listPendingUploadAttachments/listPendingDownloadAttachments/markAttachmentDirty/setAttachmentUploaded/setAttachmentDownloaded`.
