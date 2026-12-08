# PM — note-app (Samsung Notes parity)

PM agent: main session (Mistral Large 4). Team: subagenti nativi + delegate_task con modelli:

- **GLM 5.3** (`zai-glm-5-3`) — hard implementation, architettura, code review difficile
- **DeepSeek V4.1 Flash** (`deepseek-v4-1-flash-1017`) — task mundani: install, setup, emulator, docs, config
- **Mistral Large 4** (`mistral-large-4-0`, nativo) — PM, research, design, council
- **Council** (per decisioni): GLM 5.3 + Mistral Large 4 + DeepSeek V4.1 in parallelo via `delegate_task`, poi sintesi del PM

## Obiettivo
1. Feature parity con Samsung Notes (vedi `docs/PARITY-BACKLOG.md`)
2. Poi le feature "previous": HWR reale, math engine completo, sync Cloudflare deployata

## Council — decisioni prese (round 1, membri: GLM 5.3 / Mistral Large 4 / DeepSeek 4.1)
1. **Lock**: UI gate (PIN/biometria) in Fase 2; E2E per-nota (AES-GCM) rimandata a Fase 3. (consenso unanime)
2. **PDF export**: LaTeX monospace accettabile ora (S); typeset matematico in Fase 3.
3. **Widget**: solo "Quick note" (S); pinned-notes widget in Fase 3.
4. **R2**: D1 BLOB con cap ~5MB come interim; riabilitare R2 da dashboard quando serve.
5. **Sync**: LWW + conflict UI sufficiente per la parity; per-block CRDT out of scope.

## Stato
- **UI parity round (One UI 7 Samsung Notes)**: DONE. `docs/DESIGN-SPEC.md` v1 (token + layout binding); theme.ts riscritto con token One UI (light bg #F7F7F7, surface #FFF, search pill #EFEFF1, accent #3B7DED, radius 16/pill); restyle visivo di home (lista flat con hairline / griglia card 16), editor, toolbar, drawer, cartelle, cestino, settings, lock, conflicts, draw. Typecheck green (mobile+shared+math-engine). Verificato su emulator-5554 (x86_64 debug APK da C:\na): screenshot + uiautomator + pixel-sampling in dist/ (after-home/grid/editor/list.png). Script di verifica in scripts/ (png.js, pngscan.js, rawmap.js, uilist.js, sample-raw.js).
- Commit locale 2d603f2; push via connector_github_app.push_files (git push bloccato da GCM).
- Repo: github.com/antodella10/Notes_app (main), push via API connector (git push bloccato da GCM)
- App: Expo SDK 52 in `apps/mobile` (non più workspaces root: deps `file:../../packages/*`); build in `C:\na` (path corti)
- Emulator: **ONLINE** `emulator-5554` (x86_64, android-35); app installata e avviata senza crash (screenshot in `dist/screenshot-home.png`)
- APK release: `dist/note-app-release.apk` (arm64-v8a 51MB per telefono; x86_64 per emulator), servita in HTTP su `http://100.95.144.29:8000/note-app-release.apk`
- Batch 1+2 hechos: schema parity (trash/lock/tags/reminder/audio/table), worker AI endpoints (/api/stt /api/ocr /api/ai/assist), export/share, lock PIN/biometria, home grid/sort/multi-select, cestino, audio+table blocks, reminders
- Cloudflare: D1 `notes-db` (id `8e31a147-ce1c-4e31-a0c0-c31b34601c4e`) con schema; R2 off (403 → allegati su D1 BLOB); worker NON deployato (serve OAuth wrangler: pagina aperta nel browser, in attesa "Allow")

## Team
| Ruolo | Agente | Modellio |
|---|---|---|
| PM | main | Mistral Large 4 |
| Research/parity | parity-researcher | Mistral Large 4 |
| Architect | delegate `arch` | GLM 5.3 |
| Emulator/setup | delegate `emu` | DeepSeek 4.1 |
| Engineers | spawn/delegate on demand | GLM 5.3 (code), DeepSeek 4.1 (mundane) |
| Council | 3x delegate_task | GLM 5.3 + Mistral Large 4 + DeepSeek 4.1 |

## Regole di lavoro
- Ogni agente lavora in `C:\Users\antod\.t3\projects\note-app`; build Android in `C:\na` (copia speculare, path corti)
- Push su GitHub via `connector_github_app.push_files` (chunk ≤12 file, verifica hash con git fetch)
- Test su emulator: `adb install dist/note-app-release.apk` + screenshot via `adb exec-out screencap`
- typecheck: `npx tsc --noEmit` in ogni package (node_modules ora in apps/mobile)
