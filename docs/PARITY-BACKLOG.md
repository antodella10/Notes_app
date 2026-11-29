# PARITY BACKLOG — Samsung Notes (2025/2026) vs note-app (Math Notes)

**Progetto:** `C:\Users\antod\.t3\projects\note-app` (Expo RN, monorepo npm workspaces)
**Data analisi:** 29/11/2026
**Scopo:** feature parity con Samsung Notes (One UI 7/8/8.5, Galaxy AI, versione Windows + web samsung.com/notes). Nessun codice app è stato modificato.

**Fonti web consultate:** samsung.com/us/support (ANS10001384, ANS10000941, ANS10004548, ANS10003702, ANS10002888, ANS10003696), play.google.com (com.samsung.android.app.notes), galaxystore.samsung.com, en.wikipedia.org/wiki/Samsung_Notes, SamMobile (Math Solver update 4.4.26.71, One UI 8.5 reshape of Notes, gen 2026), Sammy Fans (One UI 8.5 gen 2026), Android Police (tips & tricks, scanner, voice recorder), Samsung Business Insights (10 tips, mar 2025), news.samsung.com (Solve Math), techjockey (feature list 2026).

---

## 1. Feature già presenti nella nostra app (inventario da codice)

| Area | Dettaglio | File |
|---|---|---|
| Lista note stile Samsung Notes | search bar in alto, sezioni "Fissate"/cartella, card con titolo/preview/data/pin, FAB "+", pull-to-refresh, long-press → pin/elimina | `apps/mobile/app/(tabs)/index.tsx`, `src/components/NoteCard.tsx` |
| Pin | flag `pinned` su `Note`, sezioni dedicate, toggle da lista ed editor, sort pinned-first | `packages/shared/src/types.ts`, `src/store/notes.ts` (`togglePin`, `sortNotes`) |
| Cartelle | create/rename/delete, colore, posizione, conteggio note, drawer laterale + tab "Cartelle", soft-delete con note spostate in "Tutte le note" | `app/(tabs)/folders.tsx`, `src/components/FolderDrawer.tsx`, `src/store/notes.ts` |
| Ricerca | full-text locale su `title` + `plainText` (indice derivato dai blocchi) | `src/store/notes.ts` (`selectVisibleNotes`) |
| Editor a blocchi | `Note.content: NoteBlock[]` con tipi `text` / `checklist` / `image` / `drawing` / `math`; add/update/remove/move up-down | `packages/shared/src/types.ts`, `app/note/[id].tsx` |
| Rich text (parziale) | markdown-lite inline `**grassetto**` / `*corsivo*` via toolbar, render in `RichText` | `src/components/EditorToolbar.tsx`, `src/lib/utils.ts` (`parseInline`), `src/components/RichText.tsx` |
| Checklist | items con checkbox e testo barrato | `app/note/[id].tsx` (BlockEditor checklist) |
| Immagini | pick da galleria (expo-image-picker), attachment locale su file (expo-file-system), upload/download su R2 al sync | `app/note/[id].tsx` (`pickImage`), `src/lib/attachments.ts` |
| Disegno a mano libera | canvas full-screen Skia: penna colori/spessori, gomma, undo, clear; stroke salvati come attachment JSON; preview SVG nel blocco | `app/draw/[id].tsx`, `src/components/DrawCanvas.tsx`, `src/lib/attachments.ts` |
| Math engine (differenziatore) | CAS mathjs + nerdamer (parse LaTeX, evaluate, simplify, derivative, solve, integrate numerica, matrici), plot 2D/3D (react-native-svg), rendering LaTeX custom, blocco math con preview + bottoni Valuta/Semplifica/Derivata/Risolvi + auto-plot y=f(x) | `packages/math-engine/src/{cas,plot,latex}.ts`, `src/components/MathBlock.tsx` |
| HWR formule manoscritte | pipeline server (Workers AI Llama 3.2-11B Vision via `POST /api/hwr`) → on-device ONNX (placeholder) → euristica; dal canvas "→ ƒx" crea blocco math | `packages/math-engine/src/hwr.ts`, `backend/worker/src/routes/hwr.routes.ts`, `app/draw/[id].tsx` (`recognizeFormula`) |
| Sync cloud offline-first | Cloudflare Worker + D1 + R2, JWT auth (PBKDF2), outbox locale, push/pull LWW (updatedAt→revision→deviceId), retry backoff, allegati binari con sha256, 401→logout | `packages/shared/src/{sync,api,db}.ts`, `backend/worker/src/**` |
| Auth | register/login/logout con email+password, token persistito in `meta` | `src/store/settings.ts`, `backend/worker/src/routes/auth.routes.ts` |
| Tema | chiaro/scuro/sistema | `src/theme.ts`, `app/(tabs)/settings.tsx` |
| Versione web/desktop | stessa codebase Expo web (Metro static output) | `apps/mobile/app.json` (`web`), root `package.json` (`npm run web`) |
| Soft-delete | `deleted` flag su note e cartelle (syncato), filtro in lista | `packages/shared/src/types.ts`, `src/store/notes.ts` |

---

## 2. Tabella di parity

Legenda: ✅ presente · 🟡 parziale · ❌ mancante. Le priorità sono P0 (blocca l'uso quotidiano / rischio dati), P1 (parità forte, alto valore), P2 (nice-to-have).

| # | Feature | Samsung Notes 2025/26 | Nostra app | Priorità | Note |
|---|---|---|---|---|---|
| 1 | Lista note con sezioni fissate | ✅ grid thumbnail o lista, sezioni "Fissate" | ✅ lista card con sezione "Fissate" (`(tabs)/index.tsx`) | — | Manca solo la **vista a griglia** (vedi #4) |
| 2 | Pin nota | ✅ | ✅ `togglePin`, `pinned` in `types.ts` | — | Completo |
| 3 | Cartelle + sottocartelle | ✅ cartelle e sub-folders, riordino, colori | 🟡 cartelle piatte con colore/posizione (`folders.tsx`, `store/notes.ts`) | P1 | Mancano **subfolder** e drag-riordino |
| 4 | Vista lista/griglia + ordinamento (data creazione, ultima modifica, titolo) | ✅ | ❌ solo sort pinned + updatedAt (`sortNotes`) | P0 | Aggiungere grid thumbnails e selettore sort in header |
| 5 | Ricerca | ✅ full-text, anche dentro immagini (OCR) e audio (transcript) | 🟡 full-text locale su title+plainText (`selectVisibleNotes`) | P1 | Manca highlight dei match e ricerca in OCR/allegati (#16, #9) |
| 6 | Tag / categorie | ✅ tag per categorizzare senza cartelle | ❌ | P1 | Campo `tags: string[]` su `Note` + filtro in drawer |
| 7 | Checklist / to-do | ✅ | ✅ blocco `checklist` (`types.ts`, `note/[id].tsx`) | — | Completo; manca sync con Samsung Reminders/To Do (#10) |
| 8 | Testo formattato (grassetto, corsivo, underline, barrato, H1-H3, elenchi, colori) | ✅ | 🟡 solo `**bold**`/`*italic*` markdown-lite; liste come testo "• " (`EditorToolbar.tsx`, `utils.ts`) | P1 | Estendere `parseInline` a underline/strikethrough/headings + toolbar |
| 9 | Collegamenti ipertestuali | ✅ inserisci link, anteprima | ❌ | P1 | Rilevamento auto-URL in `parseInline` + `<Text onPress>` |
| 10 | Reminder su nota (data/ora, notifica, sync Reminders/To Do) | ✅ "Add to" → reminder, sync Microsoft To Do | ❌ | P1 | Campo `reminderAt` su `Note` + expo-notifications + endpoint worker |
| 11 | Disegno a mano libera (penna, colori, gomma, undo) | ✅ S Pen con pressione, brush multipli, layer, forme | 🟡 canvas Skia base: colori/spessori/gomma/undo/clear (`draw/[id].tsx`, `DrawCanvas.tsx`) | P1 | Mancano pressione S Pen, forme/shape recognition, straighten, layer, export immagine |
| 12 | Handwriting → testo (S Pen to text, Clean up handwriting) | ✅ conversione scrittura a mano in testo, allineamento | ❌ (solo HWR formule math) | P1 | L'endpoint `/api/hwr` (Workers AI vision) si può riuso per testo; on-device serve modello diverso |
| 13 | Immagini (galleria + foto) | ✅ galleria, fotocamera, annotazione immagine, didascalia | 🟡 solo galleria (`pickImage` in `note/[id].tsx`); didascalia prévue nel payload ma non editabile in UI | P1 | Aggiungere scatto da camera (expo-image-picker `launchCameraAsync`) + editor didascalia |
| 14 | Audio / voice memo con bookmark temporale | ✅ registrazione in nota, playback syncato con la scrittura | ❌ | P0 | Blocco `audio` (attachment kind) + expo-av record/play + timestamp link agli stroke |
| 15 | Trascrizione audio (Transcript Assist: transcript, speaker label, summary, translate) | ✅ Galaxy AI, One UI 6.1+/8 | ❌ | P1 | Workers AI ha già binding `env.AI`: nuovo endpoint `/api/stt` (Whisper) riusa la stessa pipeline di `/api/hwr` |
| 16 | OCR testo da immagine / scansione documento | ✅ OCR su immagine (long-press), scan camera → PDF/Word/PPT/txt | ❌ | P1 | Stesso trucco di #15: vision model su PNG dell'allegato |
| 17 | Lock nota con password / biometria | ✅ "Lock Note", impronta/viso, blocco temporaneo dopo password errata | ❌ (solo login account app) | P0 | `expo-local-authentication` + flag `locked` su `Note` + PIN hash locale; sync cifrato o escluso |
| 18 | Cestino con restore + auto-delete 30 giorni | ✅ Trash, note recuperabili 30 giorni | 🟡 soft-delete `deleted=true` ma **nessuna UI cestino/restore**: la nota sparisce dalla lista (`selectVisibleNotes` filtra) | P0 | Vista "Cestino" con `includeDeleted`, restore, purge dopo 30 gg (campo `deletedAt`) |
| 19 | Archivia nota | ✅ archivia/esci dall'archivio | ❌ | P2 | Flag `archived` su `Note` + sezione drawer |
| 20 | Template pagina (12 template: rigate, griglie, puntinate…) | ✅ | ❌ | P2 | Template come payload di sfondo del blocco drawing/canvas |
| 21 | Note cover personalizzabile (colore, stile, sticker, summary AI) | ✅ "Edit cover" da long-press in home | ❌ | P2 | `cover: {color, style, sticker?}` su `Note`, editore cover |
| 22 | Export / share (PDF, Word, PPT, immagine, .txt, .sdocx, share sheet, link) | ✅ multi-formato + share SNS | ❌ | P0 | `expo-sharing` + `expo-print` (PDF) + export txt/markdown; share sheet nativa |
| 23 | Import PDF + annotazione | ✅ importa PDF, scrive/sottolinea sopra | ❌ | P1 | Blocco `pdf` + viewer (react-native-pdf) + ink layer Skia |
| 24 | Scan documento da fotocamera | ✅ Smart Scan → PDF modificabile | ❌ | P2 | MLKit document scanner o camera + crop |
| 25 | Tabelle nell'editor | ✅ inserisci tabella | ❌ | P1 | Nuovo tipo blocco `table` (righe/colonne editabili) |
| 26 | Math (risoluzione equazioni, HWR formule, grafici) | 🟡 Math Solver dal 2025 (scrivi equazione + "=" → risultato; Galaxy AI su S25/Tab) | ✅ **super ahead**: CAS completo, plot 2D/3D, HWR ibrido server/on-device | — | Nostro differenziatore: Samsung 2025 lo fa solo via Galaxy AI su device selezionati; noi abbiamo CAS locale |
| 27 | Galaxy AI Note Assist (summarize, auto-format headers/bullets/meeting notes, spellcheck, translate) | ✅ One UI 6.1+, S24+/S25/Tab, One UI 8 | ❌ (solo HWR via `/api/hwr`) | P1 | Endpoint `/api/ai/assist` su Workers AI con prompt summarize/format/translate sul `plainText` |
| 28 | Collaborazione realtime (shared notes, fino a 10 persone, link invito) | ✅ beta "Shared notes" | ❌ (sync LWW offline-first, no realtime) | P2 | Richiede WebSocket/ Durable Object o polling; LWW attuale copre il merge |
| 29 | Widget home screen + shortcut nota/cartella + sticky memo | ✅ widget Notes, "Add to home screen", sticky memo | ❌ | P2 | `expo-widget`? Non standard: app Android nativa con AppWidget, oppure shortcut via `expo-linking` |
| 30 | Sync cloud multi-device | ✅ Samsung Cloud (Samsung account), Windows app + web samsung.com/notes (edit dal 2025) | ✅ Cloudflare Worker+D1+R2, web Expo | — | Parità: noi abbiamo anche offline-first LWW; Samsung web è solo client del cloud |
| 31 | Versione desktop/web | ✅ app Windows (Microsoft Store) + web samsung.com/notes | ✅ Expo web dallo stesso codice | — | Completo |
| 32 | Multi-selezione note (seleziona, sposta in cartella, elimina in blocco) | ✅ | ❌ | P0 | Selection mode in home con checkbox + bulk move/delete |
| 33 | Sposta nota in un'altra cartella | ✅ | ❌ (si crea dentro la cartella corrente; `deleteFolder` sposta a null) | P0 | Azione "Sposta in…" nel menu long-press dell'editor/lista |
| 34 | Cronologia versioni nota | ✅ version history | ❌ | P2 | Tabella `note_versions` su D1 o snapshot locale |
| 35 | Action icon nella nota (chiamata, email, sito, risolvi equazione) | ✅ | 🟡 solo "ƒx" HWR nel draw | P2 | Action icons contestuali su selezione testo (tel:, mailto:, https:) |
| 36 | Backup/restore + import da S Note/Memo/OneNote | ✅ Smart Switch, import OneNote | ❌ | P2 | Export/import JSON completo del DB locale |
| 37 | Tema chiaro/scuro/sistema | ✅ | ✅ `theme.ts`, settings | — | Completo |
| 38 | Condivisione file allegati generici (oltre a image/drawing) | ✅ allega file | 🟡 `AttachmentKind = 'image' \| 'drawing'` (`types.ts`) | P2 | Estendere kind a `file`/`audio`/`pdf` |

---

## 3. Top 10 da implementare subito (con motivazione)

1. **Cestino con restore + auto-delete 30 giorni** — P0. Oggi `deleteNote` fa soft-delete ma la nota sparisce senza rete di sicurezza: è il rischio perdita-dati percepito #1. Samsung lo ha da sempre (Trash 30 gg). Costo basso: basta una vista con `listNotesLocal({includeDeleted:true})`, `deletedAt` in `types.ts`, restore e purge.
2. **Sposta nota in cartella + multi-selezione con bulk move/delete** — P0. Operazione base di organizzazione assente: senza, l'utente non può riorganizzare senza cancellare. Selection mode in home + azione "Sposta in…".
3. **Vista a griglia (thumbnail) + ordinamento selezionabile (creazione/modifica/titolo)** — P0. La home Samsung mostra miniature; noi solo lista. Sort oggi è fissato a pinned+updatedAt in `sortNotes`.
4. **Export & share (PDF via `expo-print`, txt/markdown, immagine, share sheet)** — P0. "Esporta come PDF e condividi" è il flusso di condivisione primario di Samsung Notes; senza share sheet l'app resta chiusa nel suo ecosistema.
5. **Lock nota con PIN/biometria (`expo-local-authentication`)** — P0. Privacy: Samsung ha "Lock Note"; noi solo login cloud. Flag `locked` + gate biometrico prima di aprire l'editor, hash PIN in locale.
6. **Voice memo (blocco audio) + registrazione in nota** — P0. Samsung Notes integra audio dal 2020 (Audio Bookmark); è un tipo di contenuto standard. Blocco `audio` come attachment + record/play con expo-av.
7. **Trascrizione audio AI (endpoint `/api/stt` su Workers AI)** — P1. Riusa il binding `env.AI` già configurato per `/api/hwr` (Whisper): transcript con speaker label + summary + translate = Transcript Assist di One UI 8. Alto valore, costo contenuto lato infra.
8. **Tag sulle note + filtro nel drawer** — P1. Samsung usa tag oltre alle cartelle; `tags: string[]` su `Note` + ricerca per tag. Completa l'organizzazione insieme a #2.
9. **OCR testo da immagini + evidenziazione match in ricerca** — P1. OCR è "baked in" su Galaxy (long-press immagine); noi abbiamo già la pipeline vision server: basta un endpoint che restituisca testo da PNG di un attachment image. Collegare a ricerca full-text (#5 tabella).
10. **Editor più ricco: tabelle, link auto-URL, heading/underline/strikethrough** — P1. Parità del blocco testo: nuovo tipo `table`, `parseInline` esteso, `onPress` su URL. Rende l'editor paragonabile a Samsung senza S Pen.

**Fuori top 10 ma strategici:** Note Assist AI (summarize/format/translate, stesso endpoint AI di #7), import+annotazione PDF, subfolder, collaborazione realtime (P2), widget home screen (P2), handwriting→testo generalista (P2, modello on-device da addestrare — il placeholder `math_ocr.onnx` copre solo le formule).

**Differenziatore da difendere:** il math engine (CAS + plot 2D/3D + HWR ibrido) è **oltre** Samsung Notes 2025/26, dove il Math Solver arriva solo con Galaxy AI su device selezionati (S25/Tab, One UI 7/8): noi lo abbiamo offline e su qualsiasi device.
