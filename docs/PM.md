# PM — note-app (Samsung Notes parity)

PM agent: main session (Mistral Large 4). Team: subagenti nativi + delegate_task con modelli:

- **GLM 5.3** (`zai-glm-5-3`) — hard implementation, architettura, code review difficile
- **DeepSeek V4.1 Flash** (`deepseek-v4-1-flash-1017`) — task mundani: install, setup, emulator, docs, config
- **Mistral Large 4** (`mistral-large-4-0`, nativo) — PM, research, design, council
- **Council** (per decisioni): GLM 5.3 + Mistral Large 4 + DeepSeek V4.1 in parallelo via `delegate_task`, poi sintesi del PM

## Obiettivo
1. Feature parity con Samsung Notes (vedi `docs/PARITY-BACKLOG.md`)
2. Poi le feature "previous": HWR reale, math engine completo, sync Cloudflare deployata

## Stato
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
