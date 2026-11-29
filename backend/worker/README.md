# note-app — backend (Cloudflare Worker)

Backend dell'app note: **Cloudflare Worker** con **D1** (database `notes-db`) e **R2** (bucket `attachments`).
Auth email+password (PBKDF2-SHA256 100k iterazioni) con **JWT HMAC-SHA256**; sync multi-dispositivo con risoluzione conflitti **LWW** (last-write-wins su `updated_at`).

## Setup

```bash
# dalla root del monorepo
npm install

cd backend/worker
npx wrangler login                       # una volta sola

# database D1 (restituisce un database_id da copiare in wrangler.toml)
wrangler d1 create notes-db
# applica le migrations (locale e remota)
wrangler d1 migrations apply notes-db --local
wrangler d1 migrations apply notes-db --remote

# bucket R2 per gli allegati
wrangler r2 bucket create attachments

# secret JWT (mai in chiaro nei file)
wrangler secret put JWT_SECRET           # produzione
# locale: copia .dev.vars.example in .dev.vars e imposta JWT_SECRET

# avvio / deploy
npm run dev                              # wrangler dev (locale)
npm run deploy                           # wrangler deploy (produzione)
npm run typecheck                        # tsc --noEmit
```

## Variabili / binding

| Nome | Tipo | Uso |
|---|---|---|
| `DB` | D1 binding `notes-db` | tutte le query (migrations in `migrations/`) |
| `ATTACHMENTS` | R2 binding bucket `attachments` | upload/download allegati |
| `AI` | Workers AI binding (`[ai]` in wrangler.toml) | HWR: `POST /api/hwr`; STT: `POST /api/stt` (Whisper); OCR: `POST /api/ocr` (vision); assist: `POST /api/ai/assist` (LLM) |
| `JWT_SECRET` | secret (`wrangler secret put` / `.dev.vars`) | firma/verifica JWT HMAC-SHA256 |
| `ALLOWED_ORIGIN` | var (default `*`) | origini CORS, separate da virgola |

## Schema API

Tutte le risposte sono JSON. Le route protette richiedono header `Authorization: Bearer <token>`.
I campi delle righe sono in **snake_case** (`updated_at`, `folder_id`, …); in input sono accettati anche gli alias camelCase (`updatedAt`, `folderId`, …).
`updated_at`/`created_at` sono stringhe ISO 8601 UTC. `content` della nota è il JSON (TEXT) dei blocchi dell'editor.

### Pubbliche

| Metodo | Path | Body | Risposta |
|---|---|---|---|
| GET | `/api/health` | — | `{ ok, time }` |
| POST | `/api/auth/register` | `{ email, password (min 8), deviceName? }` | `201 { token, user, deviceId }` |
| POST | `/api/auth/login` | `{ email, password, deviceName? }` | `200 { token, user, deviceId }` |

### Protette (Bearer token)

| Metodo | Path | Body / Query | Risposta |
|---|---|---|---|
| GET | `/api/me` | — | `{ user, devices[] }` |
| GET | `/api/notes` | query `?since=<iso>&folderId=<id>` | `{ notes[] }` (include soft-deleted, `updated_at > since`) |
| POST | `/api/notes` | `{ id?, folderId?, title?, content?, plainText?, pinned?, deviceId? }` | `201 { note }` |
| PUT | `/api/notes/:id` | campi nota + `updatedAt` (LWW) | `{ note }` oppure `{ note, conflict: true }` se il server è più recente |
| DELETE | `/api/notes/:id` | body opzionale `{ updatedAt? }` | `{ ok, note }` — **soft delete** (`deleted=1`) |
| GET | `/api/folders` | query `?since=<iso>` | `{ folders[] }` |
| POST | `/api/folders` | `{ id?, name, color?, sort? }` | `201 { folder }` |
| PUT | `/api/folders/:id` | `{ name?, color?, sort?, deleted?, updatedAt? }` (LWW) | `{ folder }` |
| DELETE | `/api/folders/:id` | — | `{ ok: true }` — soft delete |
| POST | `/api/sync` | vedi sotto | `{ notes[], folders[], serverTime }` |
| POST | `/api/attachments` | multipart campo `file` **oppure** JSON `{ filename, contentType?, dataBase64 }` | `201 { key, size, contentType }` |
| GET | `/api/attachments/*key` | — | stream binario (solo se `key` inizia con `<userId>/`) |
| POST | `/api/hwr` | `{ image: "data:image/png;base64,...." }` | `{ latex }` — LaTeX della formula manoscritta (Workers AI vision; al primo uso invia automaticamente il prompt `agree` per accettare i termini del modello) |
| POST | `/api/stt` | `{ audio: "data:audio/mpeg;base64,...." }` **oppure** `{ audio: "<userId>/<uuid>.<ext>" }` (chiave allegato R2 del proprio utente, max ~25 MB) | `{ text }` — trascrizione speech-to-text (Workers AI `@cf/openai/whisper`) |
| POST | `/api/ocr` | `{ image: "data:image/png;base64,...." }` (max ~8 MB) | `{ text }` — testo leggibile estratto dall'immagine (Workers AI vision; stesso flusso `agree` di `/api/hwr`) |
| POST | `/api/ai/assist` | `{ text, op: "summarize" \| "format" \| "translate", targetLang? }` — `targetLang` usato solo da `translate` (default English); max 50k caratteri | `{ result }` — risultato del LLM (`@cf/meta/llama-3.1-8b-instruct`) |

### Sync — `POST /api/sync`

```json
{
  "deviceId": "uuid-dispositivo",
  "since": "2026-01-01T00:00:00.000Z",
  "changes": [
    { "entity": "note", "id": "...", "title": "...", "content": "[...]", "updated_at": "..." },
    { "entity": "note", "op": "delete", "id": "...", "updated_at": "..." },
    { "entity": "folder", "id": "...", "name": "...", "updated_at": "..." }
  ]
}
```

`changes` può anche essere `{ "notes": [...], "folders": [...] }`.
Ogni change viene applicato solo se il suo `updated_at` è **maggiore** di quello salvato (LWW); `revision` viene incrementato a ogni modifica lato server. Risposta: tutte le note e cartelle con `updated_at > since` più `serverTime`.

## Errori

Formato uniforme: `{ "error": { "status": 400, "code": "bad_request", "message": "..." } }`.
Codici principali: `bad_request`, `bad_json`, `unauthorized`, `forbidden`, `not_found`, `invalid_email`, `weak_password`, `email_taken`, `invalid_credentials`, `duplicate_id`, `payload_too_large`, `ai_error`, `internal`.

## Struttura

```
backend/worker/
├── wrangler.toml            # binding D1 (notes-db) + R2 (attachments) + AI (Workers AI), vars
├── package.json             # worker: dev/deploy/migrate/typecheck
├── tsconfig.json            # strict
├── .dev.vars.example        # JWT_SECRET per sviluppo locale
├── migrations/
│   ├── 0001_init.sql        # users, devices, folders, notes
│   └── 0002_attachments.sql # attachments (metadati + BLOB su D1)
└── src/
    ├── index.ts             # worker: router, CORS, helper JSON
    ├── auth.ts              # PBKDF2 + JWT HMAC-SHA256 + middleware
    ├── types.ts             # Env e righe DB
    └── routes/
        ├── auth.routes.ts       # register / login / me
        ├── notes.routes.ts      # CRUD note (soft delete, LWW)
        ├── folders.routes.ts    # CRUD cartelle
        ├── sync.routes.ts       # POST /api/sync (LWW)
        ├── attachments.routes.ts # upload/download R2 con ownership
        ├── hwr.routes.ts         # POST /api/hwr — HWR via Workers AI (Llama 3.2 11B Vision)
        └── ai.routes.ts          # POST /api/stt (Whisper), /api/ocr (vision), /api/ai/assist (Llama 3.1 8B)
```
