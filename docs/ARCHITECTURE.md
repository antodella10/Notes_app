# ARCHITECTURE — note-app: strada verso la feature parity con Samsung Notes

Autore: sub-agent architect (GLM). Scope: **design only**, nessun codice.
Baseline: commit `ee8c274` (HWR end-to-end, APK release firmato).

Legenda effort: **S** ≤ 1 giorno · **M** 1–3 giorni · **L** > 3 giorni.

---

## 1. Architettura corrente

```
apps/mobile (Expo SDK 52, expo-router, zustand, Skia)
 ├─ app/(tabs)/index.tsx        home: search bar, lista NoteCard, FAB, pull-to-sync
 ├─ app/(tabs)/folders.tsx      CRUD cartelle
 ├─ app/(tabs)/settings.tsx     tema, login/register, sync manuale
 ├─ app/note/[id].tsx           editor a blocchi (text/checklist/image/drawing/math) + toolbar
 ├─ app/draw/[id].tsx           disegno full-screen (Skia) + pulsante "→ ƒx" (HWR)
 ├─ src/store/notes.ts          zustand: CRUD → saveLocalNote() (dirty+outbox) → syncNow()
 ├─ src/store/settings.ts       tema, baseUrl worker, JWT in tabella meta
 ├─ src/lib/attachments.ts      allegati su file (expo-file-system) + fsAttachmentStore
 └─ src/components/             NoteCard, RichText (preview markdown-ish), MathBlock,
                                DrawCanvas, EditorToolbar, FolderDrawer

packages/shared (usato da app e test, expo-sqlite)
 ├─ src/types.ts                Note{content: NoteBlock[]}, Folder, AttachmentMeta, Sync*
 ├─ src/db.ts                   SQLite locale: notes, outbox, folders, attachments, meta
 ├─ src/api.ts                  client REST (login, notes, folders, sync, attachments, hwr)
 └─ src/sync.ts                 syncNow(): push outbox → POST /api/sync → pull LWW → allegati

packages/math-engine
 ├─ src/cas.ts                  mathjs + nerdamer: parse LaTeX, simplify, derivative, solve,
 │                              integrazione numerica (Simpson), matrici
 ├─ src/plot.ts                 campionamento 2D/parametrico/implicito, proiezione 3D (painter)
 ├─ src/hwr.ts                  HWR ibrido: ONNX on-device (placeholder!) + fallback euristico
 ├─ src/components/             Latex.tsx, Plot2D.tsx, Plot3D.tsx (SVG)
 └─ src/assets/math_ocr.onnx    PLACEHOLDER — modello non addestrato

backend/worker (Cloudflare Worker, D1 "notes-db", Workers AI)
 ├─ src/index.ts                router minimale, CORS, JWT (src/auth.ts)
 ├─ src/routes/                auth, notes, folders, sync, attachments, hwr
 ├─ migrations/0001_init.sql   users, devices, folders, notes
 └─ migrations/0002_attachments.sql  attachments BLOB su D1 (R2 disabilitato)
```

Sync: LWW deterministico (`updatedAt` → `revision` → `deviceId`) sia su client (`packages/shared/src/sync.ts`, `compareNotesLww`) sia su server (`backend/worker/src/routes/sync.routes.ts`). Offline-first: ogni modifica locale è `dirty=1` + entry in `outbox` con coalescing per nota.

---

## 2. Bug / debito tecnico da sistemare PRIMA delle feature (Fase 0)

Questi sono difetti verificati nel codice attuale; bloccano o corrompono più feature della parity.

| # | Problema | Evidence | Fix |
|---|---|---|---|
| B1 | **Le cartelle non si sincronizzano mai.** Il client salva le cartelle con `dirty=1` ma `syncNow()` pusha solo l'`outbox` delle note (`SyncChange` non ha entità folder). Il server (`sync.routes.ts`) saprebbe applicarle, ma non le riceve mai. | `packages/shared/src/sync.ts` (outbox = solo note), `apps/mobile/src/store/notes.ts` (`upsertFolderLocal(f, true)` senza outbox) | Estendere `outbox` con colonna `entity` + push/apply folder. **S** |
| B2 | **Contratto allegati rotto lato server.** `attachments.routes.ts` usa `env.ATTACHMENTS` (R2) ma R2 è disabilitato in `wrangler.toml` → runtime error. Inoltre risponde `{key,size,contentType}` mentre il client si aspetta `AttachmentMeta`, e il client chiama `GET /api/attachments/:id` e `/:id/download` che non esistono (c'è solo `GET /api/attachments/*key`). | `backend/worker/src/routes/attachments.routes.ts`, `backend/worker/wrangler.toml`, `packages/shared/src/api.ts` | Riscrivere le route sul contratto `AttachmentMeta` di shared, con BLOB su D1 (migrazione 0002) e R2 opzionale quando abilitato. **M** |
| B3 | **Il pull degli allegati non funziona.** `POST /api/sync` risponde sempre `attachments: []` (nessuna tabella metadati server); `syncNow()` quindi non scarica mai allegati creati da altri device. | `sync.routes.ts` (commento "tabella metadati non ancora presente"), `sync.ts` fase 3 | Migrazione metadati + inclusione nel pull. **M** (insieme a B2) |
| B4 | **REST notes inutilizzabile dal client attuale.** `GET /api/notes` risponde `{ notes: rows }` in snake_case, mentre `api.ts` (`listNotes`) si aspetta `Note[]` camelCase; `getNote()` chiama `GET /api/notes/:id` che il worker non espone. | `backend/worker/src/routes/notes.routes.ts` vs `packages/shared/src/api.ts` | Normalizzare i DTO come fa `sync.routes.ts` (`noteRowToNote`) + aggiungere `GET /api/notes/:id`. **S** |
| B5 | **`folderRowToFolder` inventa i campi.** Il server D1 non ha `revision`, `device_id`, `created_at` su folders e la route li fabbrica (`revision: 1, deviceId: '', createdAt: updatedAt`) → il confronto LWW lato client è inaffidabile. | `sync.routes.ts` | Colonne folders su D1 (migrazione) + revision reale. **S** |

---

## 3. Modello dati target

### 3.1 `packages/shared/src/types.ts`

```ts
// --- blocchi: nuovi tipi ---
export type NoteBlockType = 'text' | 'checklist' | 'image' | 'drawing' | 'math' | 'audio';

export interface AudioBlock extends BlockBase {
  type: 'audio';
  payload: { attachmentId: string; duration: number; label?: string };
}

// --- Note: nuovi campi (tutti opzionali in migrazione, default) ---
export interface Note {
  // ... esistente ...
  archived: boolean;        // archiviata (non più in home, non eliminata)
  tags: string[];           // etichette libere (max ~10)
  color: string | null;     // colore nota (palette Samsung)
  reminderAt: string | null;// ISO 8601, notifica locale
  locked: boolean;          // nota bloccata (vedi §4.2)
  isTemplate: boolean;      // nota modello
  deletedAt: string | null; // quando è finita nel trash (per purge)
}

// --- allegati: nuove kind ---
export type AttachmentKind = 'image' | 'drawing' | 'audio' | 'file';

// --- sync: cambi multi-entità (retrocompatibili) ---
export interface SyncChange {
  op: SyncOp;
  entity?: 'note' | 'folder';          // default 'note'
  noteId?: string; note?: Note | null; // per entity 'note'
  folderId?: string; folder?: Folder | null; // per entity 'folder'
}

// --- sync response: metadati allegati ora reali + applicati folder ---
export interface SyncApplied { noteId: string; ... }  // invariato
export interface SyncResponse { ... attachments: AttachmentMeta[]; } // già previsto, ora popolato

// --- reminder ---
export interface ReminderFired { noteId: string; reminderAt: string; } // per rescheduling
```

Helper da aggiornare di conseguenza: `blocksToPlainText()` (case `'audio'` → `'[audio]'` o label), `createNote()` (default dei nuovi campi), `touchNote()` (invariato).

### 3.2 SQLite locale (`packages/shared/src/db.ts`)

Il DB locale non ha un migration runner: aggiungere `PRAGMA user_version` + `migrate(db)` chiamato in `initDb()` che esegue `ALTER TABLE ... ADD COLUMN` idempotenti. Modifiche:

```sql
-- v2
ALTER TABLE notes ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notes ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
ALTER TABLE notes ADD COLUMN color TEXT;
ALTER TABLE notes ADD COLUMN reminder_at TEXT;
ALTER TABLE notes ADD COLUMN locked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notes ADD COLUMN is_template INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notes ADD COLUMN deleted_at TEXT;
CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(folder_id);
CREATE INDEX IF NOT EXISTS idx_notes_template ON notes(is_template);

ALTER TABLE outbox ADD COLUMN entity TEXT NOT NULL DEFAULT 'note';  -- B1
ALTER TABLE outbox ADD COLUMN folder_id TEXT;

ALTER TABLE attachments ADD COLUMN label TEXT;  -- nome file/etichetta audio
```

Aggiornare `rowToNote`, `upsertNoteLocal`, `saveLocalNote`, `enqueueChange` (con `entity`), `listOutbox`, e `selectVisibleNotes` in `apps/mobile/src/store/notes.ts`.

### 3.3 Migrazioni D1 (`backend/worker/migrations/`)

**`0003_notes_features.sql`**
```sql
ALTER TABLE notes ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notes ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
ALTER TABLE notes ADD COLUMN color TEXT;
ALTER TABLE notes ADD COLUMN reminder_at TEXT;
ALTER TABLE notes ADD COLUMN locked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notes ADD COLUMN is_template INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notes ADD COLUMN deleted_at TEXT;
CREATE INDEX IF NOT EXISTS idx_notes_user_folder ON notes(user_id, folder_id);
```

**`0004_folders_sync.sql`** (fix B5)
```sql
ALTER TABLE folders ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE folders ADD COLUMN device_id TEXT;
ALTER TABLE folders ADD COLUMN created_at TEXT;
```

**`0005_attachments_meta.sql`** (fix B2/B3) — tabella metadati separata dal BLOB:
```sql
CREATE TABLE IF NOT EXISTS attachment_meta (
  id         TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note_id    TEXT,
  block_id   TEXT,
  kind       TEXT NOT NULL DEFAULT 'image',
  mime       TEXT NOT NULL,
  size       INTEGER NOT NULL DEFAULT 0,
  sha256     TEXT,
  r2_key     TEXT,                 -- se R2 abilitato; altrimenti BLOB in attachments.data
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_attmeta_note ON attachment_meta(user_id, note_id);
```

`sync.routes.ts` popolerà `attachments:` nel pull da `attachment_meta` (join per `updated_at > since`).

---

## 4. Feature per feature

### 4.1 Blocks editor (text / checklist / image / drawing / math / voice) — **parziale** · effort totale **M+M**

**Stato.** Tutti i blocchi tranne voice esistono: editor in `apps/mobile/app/note/[id].tsx` (`BlockEditor`), payload in `packages/shared/src/types.ts`, toolbar in `apps/mobile/src/components/EditorToolbar.tsx`. Formattazione inline grezza (`**bold**`/`*italic*` scritti come marker nel testo, `applyInline()`), rendering markdown solo in preview (`src/components/RichText.tsx` usato da `NoteCard.tsx`). Riordino blocchi con frecce up/down (no drag).

**Proposte.**
1. **Rich text reso in editing (M).** Non adottare 10tap/expo-rich-texteditor (licenze/weight): mantenere payload `{ text }` e aggiungere un renderer markdown leggero *dentro* il blocco in edit, riutilizzando la logica di `RichText.tsx` (già scrive `**`→bold). Aggiungere underline (`__`) e `~` (strikethrough) in `applyInline` + `EditorToolbar`. Evidenziare la selezione con `setNativeProps` già usato.
2. **Voice block (M).**
   - Registrazione: `expo-audio` (SDK 52) in un nuovo componente `src/components/AudioRecorderSheet.tsx`; output `.m4a` → `registerLocalAttachment()` in `src/lib/attachments.ts` con `kind: 'audio'` → blocco `AudioBlock` (`duration`, `label`).
   - Playback: `src/components/AudioBlockView.tsx` (play/pausa, progress bar semplice — niente waveform in MVP).
   - Sync: nessun lavoro extra oltre a B2/B3 (è un attachment).
   - PlainText: `[audio]`.
3. **Micro-migliorie (S, incluse)**: drag&drop riordino con `react-native-draggable-flatlist` (già gesture-handler nell'app), colore nota via `color`, font size per blocco (`TextBlock.payload.fontSize?` — opzionale).

**Rischi.** Input multilinea RN + marker inline è fragile con IME/autocorrezione; `expo-audio` su Android richiede permesso `RECORD_AUDIO` (app.json). La resa "live" del markdown durante la digitazione va dietro un toggle (edit/preview per blocco) per evitare fight con la tastiera.

### 4.2 Note lock (biometrico/PIN) — **missing** · effort **M**

**Stato.** Non esiste nulla. In app: nessun SecureStore, nessun `expo-local-authentication`.

**Proposta.**
- `Note.locked` (flag sincronizzato — tutti i device vedono che la nota è bloccata).
- **Gate locale, non E2E** in MVP: PIN scelto dall'utente → PBKDF2/sha256 (riutilizzando `src/lib/binary.ts`) salvato in `expo-secure-store`; biometrico via `expo-local-authentication` con fallback PIN.
- UI: overlay `src/components/LockGate.tsx` dentro `app/note/[id].tsx` quando `note.locked` (titolo visibile "Nota bloccata"); impostazione PIN in `(tabs)/settings.tsx`; azione "Blocca nota" nel menu editor.
- Struttura dati: **nessuna colonna D1 extra** oltre a `locked` (0003).

**Rischi (dichiarati).** Il contenuto resta in chiaro nel DB locale e su D1: il lock è un gate UI, non sicurezza reale. La crittografia E2E per-note (AES-GCM, chiave derivata dal PIN in SecureStore) è fattibile (**L**) ma rompe `plainText`/ricerca e richiede lo sblocco su ogni device — decisione da rimandare a Fase 3, dopo un confronto con il PM.

### 4.3 Reminders — **missing** · effort **M**

**Stato.** Nessun campo reminder, nessuna notifica.

**Proposta.**
- `Note.reminderAt` (ISO) — colonna 0003 + `rowToNote`/store.
- UI: azione "Promemoria" nel menu dell'editor → `src/components/ReminderSheet.tsx` (data/ora, quick picks "stasera 18:00", "domani 9:00").
- Runtime: `expo-notifications` — scheduler locale; modulo `src/lib/reminders.ts` con API `scheduleReminder(note)`, `cancelReminder(noteId)` richiamato da: azione utente, sync pull (per reminder creati su altri device), `hydrate()`.
- Le notifiche sono **locali su ogni device** (nessun push server in MVP): ogni device che sincronizza la nota con `reminderAt` futura se le programma.

**Rischi.** Android cancella le notifiche schedulate al reboot: mitigazione = rescheduling a `hydrate()` + al tocco dell'app (accettabile MVP); iOS limita a 64 notifiche pendenti per app. Se servirà push server-side (reminder che suonano anche senza app aperta dopo reinstall), serve un endpoint dedicato → fuori MVP.

### 4.4 Templates — **missing** · effort **S**

**Stato.** Nulla.

**Proposta.** `Note.isTemplate` (colonna 0003). Azione "Salva come modello" nel menu editor; sezione "Modelli" nel `FolderDrawer.tsx` o bottom sheet alla pressione del FAB (`TemplateSheet.tsx`): crea una nuova nota clonando `title`/`content`/`color`/`tags` del template (`cloneNoteFrom()` in store). I template si escludono da home/trash (`is_template = 0` in `listNotesLocal` default). Sync trasparente (le note-template viaggiano come note normali).

**Rischi.** Nessuno particolare; decidere se i template contano nel limite di note della trash — no, sono note vive.

### 4.5 Folders & tags — folders **exists**, tags **missing** · effort **S/M**

**Stato.** Cartelle complete lato client (`store/notes.ts`, `(tabs)/folders.tsx`, `FolderDrawer.tsx`), soft-delete, colori; **ma non si sincronizzano** (bug B1) e il server non ha revision/device_id/created_at (B5).

**Proposta.**
- Fix B1+B5 (outbox entity folder, migrazione 0004, `folderRowToFolder` onesta).
- **Tags**: `Note.tags: string[]`; UI: chip sotto il titolo nell'editor + filtro nella search bar della home (segment "Tag" con autocompletamento da `SELECT DISTINCT` sugli array JSON — client-side va bene). Nessuna tabella dedicata: meno migrazione, coerente con LWW per-nota.

**Rischi.** Tag come JSON nella colonna rende le query per tag O(nome note) — accettabile fino a migliaia di note; se serve scala, tabella `tags`+`note_tags` in futuro.

### 4.6 Search — **parziale** · effort **S**

**Stato.** Ricerca client-side in memoria su `title + plainText` (`selectVisibleNotes` in `apps/mobile/src/store/notes.ts`); `plainText` derivato da `blocksToPlainText()` e già indicizzato per ricerca; include LaTeX dei math block. Funziona ma carica tutte le note in memoria e niente evidenziazione.

**Proposta.** Portare la query in SQL in `db.ts` (`searchNotesLocal(q, folderId)` con `WHERE deleted=0 AND archived=0 AND (title LIKE ? OR plain_text LIKE ?) ESCAPE '\'`), sfruttando che lo store tiene già tutto in SQLite; evidenziazione dei match in `NoteCard.tsx` (match del primo snippet). Ricerca server opzionale (`GET /api/notes?q=`) solo se arriveranno use-case multi-device "trova remoto" — non necessaria con sync completo.

**Rischi.** Nessun FTS5 in MVP: con note molto grandi (>100KB plainText) LIKE scandisce; valutare `notes_fts` (FTS5) in Fase 3.

### 4.7 Pin — **exists** · effort **0**

`Note.pinned`, toggle in home e editor, sezione "Fissate" nella home (`app/(tabs)/index.tsx`), ordinamento in `sortNotes()`. Completamente funzionante e sincronizzato (via LWW della nota intera). Nessun lavoro.

### 4.8 Archive & trash — **parziale** · effort **M**

**Stato.** Soft-delete esiste (`deleted: true` → outbox 'delete' → sync tombstone), ma **non c'è né UI del trash né restore né archive**: le note eliminate spariscono e restano tombebelli per sempre (nessuna purge né lato client né lato server).

**Proposta.**
- `archived: boolean` + `deletedAt: string | null` (colonne 0003).
- UI: sezione "Archivio" e "Cestino" nel `FolderDrawer.tsx`; schermata `app/(tabs)/trash.tsx` (o `app/trash.tsx`): lista dei `deleted=1` con Restore (annulla tombstone, riapre il blocco `deleted=0` con touch) e "Elimina per sempre" (`purgeNoteLocal` + outbox 'purge' — server: `DELETE FROM notes`).
- Purge automatica 30 giorni: sweep client in `hydrate()` (dove `deleted_at < now-30d` → purge) **e** Cron Trigger sul worker (`[triggers] crons = ["0 3 * * *"]` in `wrangler.toml` + `scheduled()` in `src/index.ts` con DELETE). Il purge server invia la nota tomba anche sugli altri device al prossimo pull (già coperto: la nota sparisce dal pull, il client la rimuove — aggiungere `purgeRemoteGone()` in `sync.ts`).
- Archivio: azione "Archivia" nel menu editor/home; gli archiviate escluse da home e ricerca (`archived=0`).

**Rischi.** Contratto sync: 'purge' è un'operazione distruttiva fuori LWW — farla idempotente e solo se `deleted_at` conferma >30gg; attenzione al caso "eliminata oggi, purge client di un altro device con orologio sbagliato" (usare `deleted_at` salvata dal server, non clock locale).

### 4.9 Export (PDF / testo / markdown) — **missing** · effort **M (PDF) + S (md/txt)**

**Proposta.** Nuovo modulo `apps/mobile/src/lib/export/`:
- `markdown.ts` (S): `noteToMarkdown(note)` — title → `# `, text → testo, checklist → `- [x]`, image → `![caption](file)` (embed base64), drawing → immagine PNG (Skia `makeImageSnapshot` esiste già per il canvas), math → `$latex$`, audio → link.
- `plaintext.ts` (S): riusa `blocksToPlainText` + titolo.
- `pdf.ts` (M): `expo-print` `Print.printToFileAsync()` con template HTML unico per nota (stili Samsung-like, immagini/drawing in data URI, **math via KaTeX CSS+JS inline offline** — il renderer HTML di expo-print non esegue JS, quindi KaTeX va pre-renderizzato: usare `katex.renderToString` via WebView `injectJavaScript` + `onMessage`, oppure rendere il LaTeX come SVG con il componente `Latex` già presente e includerlo come immagine. Approccio consigliato: SVG→PNG degli elementi math con Skia).
- Menu "Esporta" nell'editor → sheet con le tre opzioni; i file finiscono in `FileSystem.cacheDirectory` e vengono condivisi (§4.10).

**Rischi.** Math in PDF è la parte costosa; se il PM accetta "PDF senza resa matematica tipografica" (LaTeX monospace) il costo scende a S. `expo-print` su Android richiede la vista nativa print (funziona anche per `printToFileAsync`).

### 4.10 Share — **missing** · effort **S**

**Proposta.** `expo-sharing.shareAsync(uri)` sui file esportati (§4.9) e `ReactNative.Share.share({ message })` per il testo semplice. Voce "Condividi" nello stesso sheet dell'export. Nessuna modifica a dati/sync.

**Rischi.** Nessuno; verificare i permessi `FileProvider` su Android (expo-sharing li gestisce).

### 4.11 Widgets — **missing** · effort **L** (solo Android MVP)

**Stato.** Nessun widget; build già dev-client/release firmata, quindi plugin nativi possibili.

**Proposta.** MVP Android con `react-native-android-widget` + config plugin Expo:
- Widget "Nota veloce" (tap → apre `app/note/new` pre-compilata) e widget "Note fissate" (titoli delle pin, tap → apre nota).
- Dati: snapshot JSON (`title`, `id`, `updatedAt` delle pinned) scritto dallo store in `FileSystem.documentDirectory` e letto dall' HomeWidget; update su `sync()` completata.
- File: `apps/mobile/widgets/` (JSX del widget), `apps/mobile/plugin/widget.js` (config plugin), store hook in `src/store/notes.ts` (`writeWidgetSnapshot()`).
- iOS (WidgetKit): fuori MVP, sforzo **L** separato.

**Rischi.** Libreria community da mantenere con aggiornamenti Expo; refresh del widget non è real-time (solo su update esplicito/sync); su Android 14+ i widget exponevano problemi di refresh. Valutare se il PM vuole solo "Quick note" (S) come primo passo.

### 4.12 Attachments — **parziale** · effort **M** (in gran parte = fix B2/B3)

**Stato.** Client completo (immagini via `expo-image-picker`, disegni JSON degli stroke, upload/download dirty-based in `sync.ts`, storage file in `src/lib/attachments.ts`). Server rotto/incompleto (B2, B3): R2 disabilitato, route fuori contratto, niente metadati nel pull, niente DELETE.

**Proposta.**
- Riscrivere `attachments.routes.ts` sul contratto di `packages/shared/src/api.ts`: `POST /api/attachments` (multipart, risponde `AttachmentMeta` 201, scrive `attachment_meta` + BLOB: R2 se binding presente, altrimenti `attachments.data` D1), `GET /api/attachments/:id` (meta), `GET /api/attachments/:id/download` (stream, owner-check `user_id`), `DELETE /api/attachments/:id`.
- `sync.routes.ts`: popolare `attachments` nel pull (`updated_at > since` su `attachment_meta`).
- Estendere `AttachmentKind` a `audio`/`file` (§3.1) per voice block e allegati generici (PDF/doc) di Fase 2.
- GC: quando una nota viene purgata (§4.8), eliminare `attachment_meta`/BLOB (o Cron Trigger con orfani).

**Rischi.** BLOB su D1: limite ~1MB per riga D1 in pratica e costi per riga grande — ok per disegni JSON (KB), rischioso per foto/audio (MB). Piano: supportare foto fino a ~1MB con compressione (`quality: 0.8` già usato in `pickImage`, aggiungere resize max 1600px), e abilitare R2 appena possibile (route già pronte per entrambi).

### 4.13 Offline sync robustness — **parziale** · effort **M/L**

**Stato.** Nucleo solido: outbox con coalescing, retry/backoff esponenziale (`withRetry`), LWW deterministico bidirezionale, `SyncError('OFFLINE')`, flag dirty per note/allegati. Gap: B1 (folders mai pushate), conflitti registrati (`SyncConflict[]`) ma **senza UI** (il dato si perde in `lastSyncInfo`), nessuna purge tombebelli, nessun sync automatico su cambio rete/app resume (solo pull-to-refresh e avvio), push non chunked.

**Proposta.**
1. Fix B1/B3 (§3.3) — prerequisito.
2. **UI conflitti (M)**: `sync.ts` espone già `conflicts[]`; salvarli in una tabella `conflicts` (o in-memory nel store) → schermata `app/conflicts.tsx`: per ogni conflitto, scelta Local/Remote + anteprima. Con LWW intero-nota è il solo riparo alla perdita di dati in edit concorrente.
3. **Sync reattiva (S)**: listener `AppState` attivo→`sync()`; `NetInfo`/`expo-network` on connectivity change → debounce 3s → `sync()`. Hook in `apps/mobile/app/_layout.tsx`.
4. **Chunked push (S)**: max 50 changes per richiesta (loop finché outbox vuoto) — oggi una nota gigante per requisizione è ok, ma 500 note dirty in un payload unico può superare il limite body del Worker (100MB, ma anche CPU time).
5. **Purge & tombstone GC** (§4.8).

**Rischi.** LWW a grana nota: due device che editano **blocchi diversi** della stessa nota producono comunque un vincitore unico (perdita silenziosa sul perdente) — la UI conflitti mitiga ma non risolve; CRDT per-blocco è fuori scope (**L+**, se il PM lo chiede). Clock skew fra device: mitigato dal tie-break `revision`/`deviceId` ma non perfetto.

### 4.14 Math (CAS, plot 2D/3D, HWR) — **parziale** · effort **M**

**Stato.**
- CAS **exists**: `packages/math-engine/src/cas.ts` — parse LaTeX, evaluate, simplify, derivative (mathjs), solve (nerdamer), integrazione numerica Simpson, matrici; API `*Safe` con errori localizzati.
- Plot **exists**: `plot.ts` (sampling function/parametric/implicit, marching squares, proiezione 3D painter's) + `components/Plot2D.tsx` e `Plot3D.tsx` (SVG). `MathBlock.tsx` però usa **solo Plot2D** (detectType 'function').
- HWR **end-to-end**: `/api/hwr` (Workers AI llama-3.2-11b-vision, `hwr.routes.ts`) + ibrido on-device (`hwr.ts`: ONNX **placeholder** con fallback euristico; `hwrSource: 'server'|'device'|'heuristic'` già nel payload MathBlock).

**Proposta.**
1. **Toolbar CAS nel MathBlock (S/M)**: pulsanti `=`, `simplify`, `d/dx`, `solve`, `∫dx` che chiamano le API `*Safe` esistenti e scrivono in `payload.result`; resa del risultato con `Latex.tsx`. Nessun motore nuovo.
2. **Plot3D wiring (S)**: in `MathBlock.tsx`, detect `z = f(x,y)` (`detectType` + tentativo compile) → render `Plot3D` con pinch-zoom (già gesture-handler).
3. **HWR (M, continuo)**: mantenere l'ibrido; aggiungere sheet di conferma con editing del LaTeX riconosciuto (già editabile nel MathBlock) + soglia di confidenza sotto la quale proporre subito la correzione. Il modello ONNX reale resta il lavoro grosso (**L**, training CROHME, fuori dalla parity).

**Rischi.** Costi Workers AI per chiamata vision (limite free tier 10k neurnos/giorno — monitorare); latenza vision ~2-5s (già gestita ibrido); accuratezza euristica locale bassa su formule complesse (comunicato: `hwrSource` rende trasparente la provenienza).

---

## 5. Roadmap proposta

| Fase | Contenuto | Effort stimato |
|---|---|---|
| **0 — Fondamenta sync** (bloccante) | B1 outbox folders · B2/B3 metadati allegati + route conformi al contratto · B4 DTO notes REST · B5 folders D1 · migrazioni 0003–0005 + migration runner locale · SyncChange multi-entità | **M** |
| **1 — Parity core** | Archive/trash + purge · tags · search SQL · templates · export md/txt + share · voice block | **M–L** |
| **2 — Parity avanzata** | Export PDF (con math) · note lock (gate biometrico/PIN) · reminders · toolbar CAS + Plot3D + UI conflitti sync | **L** |
| **3 — Oltre la parity** | Widgets Android · R2 (foto/audio grandi) · crittografia note lock · FTS5 · valutazione CRDT | **L+** |

Ordine razionale: la Fase 0 è prerequisito per quasi tutto (folders sync per trash/template organizzati, attachment meta per voice/audio e per il PDF con immagini), la Fase 1 porta il grosso della parity utente percepibile.

## 6. Riepilogo effort

| Feature | Stato | Effort | Rischio principale |
|---|---|---|---|
| Blocks editor (rich text) | parziale | M | IME vs renderer live |
| Voice block | missing | M | permessi, formato audio |
| Note lock | missing | M | gate UI ≠ sicurezza (no E2E) |
| Reminders | missing | M | reboot Android, niente push server |
| Templates | missing | S | — |
| Folders sync | **rotto (B1/B5)** | S | dati cartelle inconsistenti |
| Tags | missing | S | query O(n) su JSON |
| Search | parziale | S | niente FTS fino a Fase 3 |
| Pin | exists | 0 | — |
| Archive/Trash | parziale | M | purge distruttiva fuori LWW |
| Export PDF | missing | M | resa math tipografica |
| Export md/txt | missing | S | — |
| Share | missing | S | — |
| Widgets (Android) | missing | L | libreria community, refresh |
| Attachments server | **rotto (B2/B3)** | M | BLOB D1 ~1MB, serve R2 presto |
| Sync robustness | parziale | M/L | LWW per-nota perde edit concorrenti |
| Math: CAS UI | exists engine | S/M | — |
| Math: Plot3D wiring | exists engine | S | performance SVG |
| Math: HWR | end-to-end | M (ibrido ok) | modello ONNX reale = L, costi Workers AI |

---

## 7. Decisioni aperte per il PM

1. **Lock**: accettare gate UI non-E2E in Fase 2 (proposta) o pretendere crittografia reale (slitta a Fase 3, **L**)?
2. **PDF**: resa matematica tipografica (costo M) o LaTeX monospace accettabile (costo S)?
3. **Widgets**: solo "Quick note" (S) o anche pinned notes (L)?
4. **R2**: quando si può riattivare il bucket? Condiziona foto/audio grandi in Fase 1–2.
5. **CRDT**: confermare che la UI conflitti LWW è sufficiente per la parity (sì, secondo questo design) e che il per-block CRDT resta out of scope.
