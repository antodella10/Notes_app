# Notes_app

App note multi-piattaforma (**Android + Desktop**) in stile Samsung Notes, ma customizzabile
(temi, colore accento, dimensione testo), con **sincronizzazione su Cloudflare** e un primo
**motore matematico** integrato (grafici di funzioni `f(x)` con valutazione in tempo reale).

## Architettura

```
composeApp/   Kotlin Multiplatform + Compose Multiplatform (Android + Desktop JVM)
  commonMain  UI (lista note, editor a blocchi: testo / penna / math), DB SQLDelight, sync Ktor, math engine
  androidMain MainActivity + driver SQLite Android
  desktopMain app desktop (JVM) + driver SQLite JDBC
server/       Cloudflare Worker (TypeScript, zero dipendenze) + D1 (database note)
.github/      CI: build APK + release scaricabile, deploy del Worker
```

- **Sync**: REST `GET /api/sync?since=…` (pull) e `PUT /api/notes/:id`, `PUT /api/folders/:id` (push),
  auth `Bearer <SYNC_TOKEN>`, conflict policy last-write-wins su `updated_at`. Le note sono blocchi JSON
  (testo, tratti di penna, espressioni math) salvati in D1; R2 è predisposto per gli allegati (fase 2).
- **Math (fase 1)**: parser di espressioni (`+ - * / ^`, `sin cos tan ln exp sqrt abs …`, costanti `pi e tau`,
  variabile `x`) con plot live in Compose. L'interfaccia `MathEngine` è il punto di aggancio per la fase 2
  (motore simbolico tipo Symja/MATLAB, rendering LaTeX, OCR simboli manoscritti via endpoint pluggable:
  la chiave API resta solo sul dispositivo).

## Build e test sul telefono

Non serve nulla in locale: ogni push apre una PR/CI che compila l'APK.

1. Vai su **Actions → build-apk → Run workflow**, oppure apri la **release `apk-latest`**
   (si aggiorna a ogni push su `main`) e scarica `app-debug.apk`.
2. Sul telefono: apri il file scaricato → consenti "installa da sorgenti sconosciute" → installa.
3. In alternativa in locale: `./gradlew :composeApp:assembleDebug`
   (richiede JDK 17 + Android SDK) oppure `./gradlew :composeApp:run` per il desktop.

## Setup del backend Cloudflare (una tantum)

```bash
cd server
npm install
npx wrangler login
npm run db:create        # -> incolla il database_id in wrangler.toml
npm run db:schema        # applica schema.sql su D1
npm run secret           # inserisci SYNC_TOKEN (una stringa lunga a caso)
npm run deploy           # -> URL del worker, es. https://notes-app-sync.<account>.workers.dev
```

Poi nell'app: **Impostazioni → URL server** e **Token di sincronizzazione** (lo stesso SYNC_TOKEN).
La stessa config su ogni dispositivo → le note si sincronizzano.

In alternativa al deploy manuale, il workflow `deploy-sync-worker` pubblica il Worker a ogni push su `main`
che tocchi `server/`: basta aggiungere il secret `CLOUDFLARE_API_TOKEN` nelle impostazioni del repo.
Il token non viene mai scritto nel codice né nei log.

## Roadmap

- [x] Fase 1: note a blocchi (testo/penna/math), cartelle, ricerca, temi custom, sync Cloudflare (D1), APK via CI
- [ ] Fase 2: motore simbolico (Symja, tipo MATLAB), rendering LaTeX, allegati su R2, OCR simboli manoscritti (pluggable)
- [ ] Fase 3: multi-utente, condivisione note, versionamento

## Orchestrazione

Il lavoro è organizzato con la skill **`orchestrator`** (registrata in Mistral Studio): sottoagenti
paralleli per UI / sync backend / math engine / CI, con contratti fra moduli (`NotesRepository`,
`SyncEngine`, `MathEngine`) e merge in ordine di dipendenza.
