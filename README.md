<img src="apps/mobile/assets/icon.png" width="64" height="64" alt="">

# NOTE app — Math Notes

App per note stile **Samsung Notes** con **motore matematico integrato**:
calcolo simbolico (CAS via mathjs + nerdamer), grafici 2D/3D, valutazione espressioni,
blocchi math con preview LaTeX e riconoscimento di simboli matematici scritti a mano
(HWR, modello ONNX — placeholder in `packages/math-engine/src/assets/math_ocr.onnx`).

Sincronizzazione offline-first su **Cloudflare** (Worker + D1 + R2) con conflitto
last-write-wins. App **Android** + versione **web/desktop** dallo stesso codice (Expo SDK 52).

## Struttura (monorepo npm workspaces)

```
apps/mobile/          App Expo (Android + web) — UI stile Samsung Notes
                      usa le API reali di @note-app/shared (Note{content: NoteBlock[]}, createApiClient,
                      initDb/saveLocalNote/listNotesLocal, syncNow) e di @note-app/math-engine
                      (parseLatex, evaluateSafe/simplifySafe/derivativeSafe/solveSafe, detectType,
                      sampleFunction, <Latex>, <Plot2D>, <Plot3D>)
packages/shared/      Tipi condivisi + client API REST + DB locale (expo-sqlite) + sync engine LWW
packages/math-engine/ CAS, plot 2D/3D (react-native-svg), rendering LaTeX, HWR (ONNX)
backend/worker/       Cloudflare Worker (REST API, auth JWT, sync, allegati su R2, DB D1)
scripts/              generate-icons.mjs — rigenera le icone PNG di apps/mobile/assets/
```

I 4 pezzi parlano le stesse interfacce: i tipi `Note`/`NoteBlock`/`Folder`/`Sync*` sono
definiti una sola volta in `packages/shared/src/types.ts` e usati da app e worker.

## Setup

```bash
npm install                 # installa tutte le workspace (root)
npm run dev                 # Expo dev server — web su http://localhost:8081 (tasto "w")
npm run android             # run su emulatore/device Android (Android SDK + JDK 17)
npm run web                 # solo web
npm run build:apk           # expo prebuild -p android + gradlew assembleRelease
                              # APK in apps/mobile/android/app/build/outputs/apk/release/
npm run typecheck           # tsc --noEmit in tutte le workspace
npm run icons               # rigenera icon.png / adaptive-icon.png / splash.png / favicon.png
```

Configurazione API: `EXPO_PUBLIC_API_URL` (env) oppure `expo.extra.apiBaseUrl` in
`apps/mobile/app.json` (default `https://note-app-worker.workers.dev`); l'URL si può
anche cambiare a runtime in Impostazioni → Sync Cloudflare.

## Backend Cloudflare

```bash
cd backend/worker
cp .dev.vars.example .dev.vars   # JWT_SECRET=... (e altri secret)
npm install
npm run dev                     # wrangler dev (locale, D1/R2 locali)
npm run deploy                  # deploy su Cloudflare (dopo `npx wrangler login`)
```

Vedi `backend/worker/README.md` per schema DB (D1) e API. Migrazioni: `migrations/0001_init.sql`.

## Sync (offline-first)

L'app salva in locale con `saveLocalNote()` (nota dirty + outbox) e sincronizza con
`syncNow({ api, attachmentStore })` di `@note-app/shared`: push dell'outbox via
`POST /api/sync`, pull e merge LWW (`updatedAt` → `revision` → `deviceId`), upload/download
allegati, `meta.lastSync = serverTime`. Token JWT persistito in `meta` del DB locale;
al 401 `api.onUnauthorized` → logout automatico.

## Note

- Le icone PNG in `apps/mobile/assets/` sono generate da `scripts/generate-icons.mjs`
  (sfondo `#3b7ded` + "N" bianca pixel-per-pixel, senza librerie esterne).
- Il modello HWR `packages/math-engine/src/assets/math_ocr.onnx` è un **placeholder**:
  sostituiscilo con un modello addestrato (CoMER/TrOCR → ONNX, vedi doc in `hwr.ts`);
  finché manca, `recognize()` usa il fallback euristico.

## APK pronto per il test sul telefono

Build debug già generata in locale (Gradle, SDK 35, JDK 17):

```
C:\Users\antod\Downloads\note-app\note-app-debug.apk
```

Installazione sul telefono Android:

```bash
# via ADB (telefono collegato in debug USB):
adb install C:\Users\antod\Downloads\note-app\note-app-debug.apk
# oppure copia il file sul telefono e installalo a mano
# (Impostazioni → Sicurezza → Installa app sconosciute)
```

Per rigenerare l'APK dopo modifiche: `npm run build:apk` (oppure `assembleDebug` in
`apps/mobile/android`); l'output è in `apps/mobile/android/app/build/outputs/apk/`.

## Deploy Cloudflare (passo-passo)

```bash
cd backend/worker
npx wrangler login                      # apre il browser, una volta sola
npx wrangler d1 create notes-db         # copia il database_id in wrangler.toml
npx wrangler d1 migrations apply notes-db --remote
npx wrangler r2 bucket create attachments
npx wrangler secret put JWT_SECRET      # stringa casuale lunga
npm run deploy                          # → URL tipo https://note-app-worker.<account>.workers.dev
```

Poi nell'app: Impostazioni → Sync Cloudflare → incolla l'URL del worker → Registrati → Sincronizza ora.

Creato in [T3 Code](https://t3.codes).
