# DESIGN SPEC — Samsung Notes (One UI 7/8) visual parity

**Status:** v1 — binding for all UI work. PM: main session.
**Scope:** make the app *look and feel* like Samsung Notes on One UI 7/8 (2025/2026).
Feature parity continues afterwards per `docs/PARITY-BACKLOG.md`.
**Rule:** every screen must consume tokens from `apps/mobile/src/theme.ts`. No hardcoded
hex values outside `theme.ts` (except pure black/white `#000`/`#fff` for icons on accent).

---

## 1. Design tokens (theme.ts — PM-owned, do not hand-edit per screen)

### Light
| Token | Value | Use |
|---|---|---|
| background | `#F7F7F7` | app background (home grid, folders, settings) |
| surface (list bg) | `#FFFFFF` | home **list** view background, editor page, draw page |
| card | `#FFFFFF` | cards (grid thumbnails), sheets, modal, tab bar, toolbar |
| text | `#000000` | primary text |
| textSecondary | `rgba(0,0,0,0.55)` (~`#8B8B8F`) | previews, dates, captions, inactive icons |
| accent | `#3B7DED` | Samsung blue: FAB, active tab, pins, links, primary buttons |
| searchBg | `#EFEFF1` (≈ rgba(120,120,128,0.12)) | pill search bar, text inputs |
| border / divider | `rgba(0,0,0,0.08)` | hairlines (1px, NOT 1dp borders everywhere) |
| danger | `#E03131` | destructive actions |
| chip | `#EFEFF1` | tags, thumbnails fallback |

### Dark
| Token | Value |
|---|---|
| background | `#000000` |
| surface | `#000000` |
| card | `#1C1C1E` |
| text | `#FFFFFF` |
| textSecondary | `rgba(255,255,255,0.55)` |
| accent | `#5B8DEF` |
| searchBg | `#1C1C1E` |
| border | `rgba(255,255,255,0.12)` |
| danger | `#FF6B6B` |
| chip | `#1C1C1E` |

### Shape & type
- Radii: card/sheet **16** (One UI 7), grid thumbnail **16**, buttons & inputs **pill (999)** for search; FAB **circle 56×56**; small chips **10**.
- No drop shadows on list items or cards (One UI is flat). Shadow ONLY on FAB (elevation 6) and floating menus (elevation 8).
- Type scale (system font, SamsungOne ≈ weight 700/800):
  - Screen header title: **26–28, weight 800**
  - Editor note title: **26, weight 800**
  - List item title: **16, weight 700**
  - Body: **16, weight 400** (editor), list preview **14, weight 400, secondary**
  - Date/meta: **12, secondary**
  - Section header ("Pinned", folder name): **13, weight 600, secondary, title-case (NOT uppercase)**
  - Tab bar label: **11–12, weight 600**
- Spacing: screen horizontal padding **16**; list item padding **16 h / 12 v**; header top padding = safe-area + 8.

---

## 2. Home / All notes — `app/(tabs)/index.tsx` + `NoteCard.tsx`

Layout top→bottom (list mode):
1. **Header row**: left = current folder name as **big title (26, 800)** with chevron-down (opens folder drawer);
   right icons (24px, secondary; 8px padding): sync/cloud status, trash, sort (`arrow-up-down` / filter),
   view toggle (`grid` ↔ `list`). In selection mode: X + "N selected" (17, 700).
2. **Search pill**: full-width (mx 16), height 44, radius 999, bg `searchBg`, magnifier 18 left,
   placeholder "Search notes" 15; NO border, NO white bg.
3. **List**: background `surface` (#FFF light). Items are **rows, not cards**: hairline divider bottom
   (`border`), padding 16/12. Row = title (16,700, 1 line) + pin icon right when pinned; preview 2 lines
   (14, secondary); date (12, secondary). Long-press → selection mode (checkbox circle 22 top-left of row).
   Section headers: "Pinned" / folder name — 13, 600, secondary, title-case, padding 16/8, sticky off.
4. **Grid mode**: background `background` (#F7F7F7); 2 columns, gap 12, padding 16. Card = white, radius 16,
   overflow hidden: thumbnail (aspect 4/3, image cover / drawing preview / colored initial) + text block
   padding 10: title (14,700, 2 lines) + date (11, secondary). Selection: accent border 2 + checkbox top-left.
5. **FAB**: absolute right 20 bottom 24, 56 circle, `accent`, white `add` 30, shadow only here.
6. **Bulk bar** (selection): bottom sheet bar bg `card`, hairline top, 3 actions (Sposta/Fissa/Elimina)
   icon 22 + label 12.
7. Empty state: centered icon 48 secondary + "No notes" text.

## 3. Bottom tab bar — `app/(tabs)/_layout.tsx`
One UI style: bg `card`, hairline top border, active = `accent`, inactive = `textSecondary`,
icon 24 + label 11/600. Tabs: Note / Cartelle / Impostazioni.

## 4. Folder drawer — `src/components/FolderDrawer.tsx`
Left slide-in sheet, width ~300, bg `card`: header "Cartelle" (20,800) + "+" ; rows: folder icon in
colored rounded square (20, radius 6) + name (16) + count (13, secondary, right); "Tutte le note" row with
`apps` icon; bottom: Cestino, Impostazioni, Conflitti. Hairline dividers, no shadows.

## 5. Editor — `app/note/[id].tsx` + `EditorToolbar.tsx`
1. **Top bar** (bg `surface`): back arrow 24 left; right icons: reminder bell, pin, trash, ⋮ (20–24px).
   NO title in the bar (title lives in the page, Samsung style).
2. **Page** (bg `surface`, px 20): title input **26, 800**; date 12 secondary below (mb 12);
   reminder chip (accent text 13 + alarm icon); blocks separated by hairline dividers, py 12;
   block controls (up/down/delete) small 15px secondary, right-aligned, subtle.
3. **Bottom toolbar** (text mode): bg `card`, hairline top, horizontal scroll row of icon buttons
   (28px icons, secondary, active accent): pen(draw) · T(bold) · italic · checklist · list · image ·
   audio · table · math · ⋮. Height ~52 + safe area.
4. **⋮ menu**: top-right floating sheet bg `card` radius 16, elevation 8, rows: icon 18 + label 15,
   section headers 11/700 secondary letterspaced; hairline dividers.
5. Modals (reminder, PIN): centered card bg `card` radius 16, width 88%, title 17/700, buttons right-aligned
   (Annulla secondary / Salva accent 600).

## 6. Aux screens (folders / trash / settings / lock / conflicts / draw)
- All use `background` bg, `card` rows/sheets, hairline dividers, 16px padding, header = big title 26/800
  + back arrow. Settings = grouped list rows (icon in 28 rounded-8 chip + label 16 + value/trailing).
- Lock screen: centered column on `background`: lock icon 40 accent, title 20/700, PIN dots / biometric button.
- Draw page: full-bleed canvas on `surface`; top bar overlay with back + undo/clear + "ƒx" + done.

## 7. Motion & feel
- Press opacity 0.6–0.85 on rows/buttons (already present, keep).
- Modals: fade + slight scale; menus: fade. No springy overshoot.
- Pull-to-refresh tint = accent.

## 8. Verification loop (PM-owned)
- `npx tsc --noEmit` in `apps/mobile`, `packages/shared`, `packages/math-engine` must pass.
- Emulator `emulator-5554` (android-35 x86_64): `expo run:android` for fast JS iteration;
  screenshot via `adb exec-out screencap -p`; compare against this spec; iterate.
