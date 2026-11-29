// Store principale (zustand): lista note e cartelle dal DB locale di
// @note-app/shared (expo-sqlite), CRUD con saveLocalNote (dirty + outbox) e
// sync con il backend Cloudflare tramite syncNow() (push/pull LWW) di
// @note-app/shared. Le note sono Note{ content: NoteBlock[], plainText, ... }.
import { create } from 'zustand';

import {
  createNote as createNoteShared,
  getDeviceId,
  getUserId,
  listFoldersLocal,
  listNotesLocal,
  nowIso,
  saveLocalNote,
  SyncError,
  syncNow,
  touchNote as touchNoteShared,
  upsertFolderLocal,
  uuidv4,
} from '@note-app/shared';

import type { Folder, LocalFolder, LocalNote, Note, NoteBlock, NoteBlockPayload } from '@note-app/shared';

import { fsAttachmentStore } from '../lib/attachments';
import { ensureDb } from '../lib/db';
import { useSettingsStore } from './settings';

export type { Folder, LocalFolder, LocalNote, Note, NoteBlock } from '@note-app/shared';

const FOLDER_COLORS = ['#3b7ded', '#2f9e44', '#f08c00', '#9c36b5', '#e03131', '#f783ac', '#1971c2'];

function sortNotes(ns: Note[]): Note[] {
  return [...ns].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt),
  );
}

// ---------------------------------------------- vista home (parity #4) ----

export type ViewMode = 'list' | 'grid';

/** Ordinamenti selezionabili della home (le note fissate restano comunque in cima). */
export type SortBy = 'updatedAt-desc' | 'updatedAt-asc' | 'createdAt' | 'title';

function noteSortTitle(n: Note): string {
  return (n.title.trim() || 'Nota senza titolo').toLowerCase();
}

/** Confronto tra note per l'ordinamento scelto nella home. */
export function compareNotes(a: Note, b: Note, sortBy: SortBy): number {
  switch (sortBy) {
    case 'updatedAt-asc':
      return a.updatedAt.localeCompare(b.updatedAt);
    case 'createdAt':
      return b.createdAt.localeCompare(a.createdAt);
    case 'title':
      return noteSortTitle(a).localeCompare(noteSortTitle(b));
    case 'updatedAt-desc':
    default:
      return b.updatedAt.localeCompare(a.updatedAt);
  }
}

function localUserId(): string {
  return getUserId() ?? 'local';
}

/** "Tocca" la nota (revision+1, deviceId, updatedAt, plainText) e la salva dirty + outbox. */
function commit(note: Note): LocalNote {
  const touched = touchNoteShared(note, getDeviceId());
  saveLocalNote(touched); // upsert dirty=1 + enqueue nell'outbox (create/update/delete)
  return { ...touched, dirty: true };
}

function defaultPayload(type: NoteBlock['type']): NoteBlockPayload {
  switch (type) {
    case 'text':
      return { text: '' };
    case 'checklist':
      return { items: [{ id: uuidv4(), text: '', checked: false }] };
    case 'image':
      return { attachmentId: '' };
    case 'drawing':
      return { attachmentId: '' };
    case 'math':
      return { latex: '' };
    case 'audio':
      return { attachmentId: '' };
    case 'table':
      return { rows: [['', ''], ['', '']] };
  }
}

export interface NotesState {
  hydrated: boolean;
  notes: LocalNote[];
  folders: LocalFolder[];
  selectedFolderId: string | null;
  searchQuery: string;
  /** Vista home: lista o griglia 2 colonne (parity #4). */
  viewMode: ViewMode;
  /** Ordinamento home selezionabile (parity #4). */
  sortBy: SortBy;
  /** Id delle note selezionate in multi-selezione (parity #32). */
  selection: Set<string>;
  syncing: boolean;
  syncError: string | null;
  lastSyncInfo: string | null;

  hydrate: () => Promise<void>;
  sync: () => Promise<void>;

  addNote: (folderId?: string | null) => string;
  updateNote: (id: string, patch: Partial<Note>) => void;
  deleteNote: (id: string) => void;
  togglePin: (id: string) => void;

  setViewMode: (mode: ViewMode) => void;
  setSortBy: (sort: SortBy) => void;
  startSelection: (id: string) => void;
  toggleSelection: (id: string) => void;
  clearSelection: () => void;
  moveNotesToFolder: (ids: string[], folderId: string | null) => void;
  deleteNotes: (ids: string[]) => void;
  setNotesPinned: (ids: string[], pinned: boolean) => void;

  addBlock: (noteId: string, type: NoteBlock['type'], payload?: NoteBlockPayload) => string;
  updateBlock: (noteId: string, blockId: string, payload: NoteBlockPayload) => void;
  removeBlock: (noteId: string, blockId: string) => void;
  moveBlock: (noteId: string, blockId: string, dir: 'up' | 'down') => void;

  addFolder: (name: string) => string;
  renameFolder: (id: string, name: string) => void;
  deleteFolder: (id: string) => void;
  setSelectedFolder: (id: string | null) => void;
  setSearch: (q: string) => void;
}

export const useNotesStore = create<NotesState>((set, get) => ({
  hydrated: false,
  notes: [],
  folders: [],
  selectedFolderId: null,
  searchQuery: '',
  viewMode: 'list',
  sortBy: 'updatedAt-desc',
  selection: new Set<string>(),
  syncing: false,
  syncError: null,
  lastSyncInfo: null,

  hydrate: async () => {
    try {
      ensureDb();
      // impostazioni (tema, apiBaseUrl, token, user, lastSync) da meta
      useSettingsStore.getState().loadFromDb();
      const notes = sortNotes(listNotesLocal()) as LocalNote[];
      const folders = listFoldersLocal().sort(
        (a, b) => a.position - b.position || a.name.localeCompare(b.name),
      );
      set({ notes, folders, hydrated: true });
      // se c'è una sessione attiva, prova subito un sync (best effort)
      if (useSettingsStore.getState().authToken) void get().sync();
    } catch (e) {
      set({ hydrated: true, syncError: e instanceof Error ? e.message : String(e) });
    }
  },

  sync: async () => {
    const st = useSettingsStore.getState();
    if (!st.authToken) {
      set({ syncError: 'Effettua il login in Impostazioni per sincronizzare.' });
      return;
    }
    set({ syncing: true, syncError: null });
    try {
      const api = st.getApi();
      const result = await syncNow({ api, attachmentStore: fsAttachmentStore });
      const notes = sortNotes(listNotesLocal()) as LocalNote[];
      const folders = listFoldersLocal().sort(
        (a, b) => a.position - b.position || a.name.localeCompare(b.name),
      );
      const conflicts = result.conflicts.length ? ` · ${result.conflicts.length} conflitti` : '';
      set({
        notes,
        folders,
        lastSyncInfo: `push ${result.pushed} · pull ${result.pulled}${conflicts}`,
      });
      st.setLastSyncAt(result.lastSync);
    } catch (e) {
      if (e instanceof SyncError && e.code === 'OFFLINE') {
        set({ syncError: 'Sei offline: sincronizzazione rimandata.' });
      } else {
        set({ syncError: e instanceof Error ? e.message : String(e) });
      }
    } finally {
      set({ syncing: false });
    }
  },

  addNote: (folderId = null) => {
    const note = createNoteShared({
      userId: localUserId(),
      deviceId: getDeviceId(),
      folderId,
      content: [{ id: uuidv4(), type: 'text', payload: { text: '' } } as NoteBlock],
    });
    saveLocalNote(note); // dirty + outbox 'create'
    set((s) => ({ notes: [{ ...note, dirty: true }, ...s.notes] }));
    return note.id;
  },

  updateNote: (id, patch) =>
    set((s) => ({
      notes: s.notes.map((n) => (n.id === id ? commit({ ...n, ...patch, id: n.id }) : n)),
    })),

  deleteNote: (id) =>
    set((s) => ({
      // soft-delete: la nota va nel cestino (deletedAt per il purge a 30 giorni)
      notes: s.notes.map((n) =>
        n.id === id ? commit({ ...n, deleted: true, deletedAt: nowIso() }) : n,
      ),
    })),

  togglePin: (id) =>
    set((s) => ({
      notes: s.notes.map((n) => (n.id === id ? commit({ ...n, pinned: !n.pinned }) : n)),
    })),

  setViewMode: (mode) => set({ viewMode: mode }),
  setSortBy: (sort) => set({ sortBy: sort }),

  startSelection: (id) => set({ selection: new Set([id]) }),

  toggleSelection: (id) =>
    set((s) => {
      const next = new Set(s.selection);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { selection: next };
    }),

  clearSelection: () => set({ selection: new Set<string>() }),

  moveNotesToFolder: (ids, folderId) =>
    set((s) => ({
      notes: s.notes.map((n) => (ids.includes(n.id) ? commit({ ...n, folderId }) : n)),
    })),

  deleteNotes: (ids) =>
    set((s) => ({
      notes: s.notes.map((n) =>
        ids.includes(n.id) ? commit({ ...n, deleted: true, deletedAt: nowIso() }) : n,
      ),
    })),

  setNotesPinned: (ids, pinned) =>
    set((s) => ({
      notes: s.notes.map((n) => (ids.includes(n.id) ? commit({ ...n, pinned }) : n)),
    })),

  addBlock: (noteId, type, payload) => {
    const blockId = uuidv4();
    const block = { id: blockId, type, payload: payload ?? defaultPayload(type) } as NoteBlock;
    set((s) => ({
      notes: s.notes.map((n) =>
        n.id === noteId ? commit({ ...n, content: [...n.content, block] }) : n,
      ),
    }));
    return blockId;
  },

  updateBlock: (noteId, blockId, payload) =>
    set((s) => ({
      notes: s.notes.map((n) =>
        n.id === noteId
          ? commit({
              ...n,
              content: n.content.map((b) => (b.id === blockId ? ({ ...b, payload } as NoteBlock) : b)),
            })
          : n,
      ),
    })),

  removeBlock: (noteId, blockId) =>
    set((s) => ({
      notes: s.notes.map((n) =>
        n.id === noteId
          ? commit({ ...n, content: n.content.filter((b) => b.id !== blockId) })
          : n,
      ),
    })),

  moveBlock: (noteId, blockId, dir) =>
    set((s) => ({
      notes: s.notes.map((n) => {
        if (n.id !== noteId) return n;
        const i = n.content.findIndex((b) => b.id === blockId);
        if (i < 0) return n;
        const j = dir === 'up' ? i - 1 : i + 1;
        if (j < 0 || j >= n.content.length) return n;
        const content = [...n.content];
        [content[i], content[j]] = [content[j]!, content[i]!];
        return commit({ ...n, content });
      }),
    })),

  addFolder: (name) => {
    const now = nowIso();
    const folder: Folder = {
      id: uuidv4(),
      userId: localUserId(),
      name: name.trim() || 'Nuova cartella',
      color: FOLDER_COLORS[Math.floor(Math.random() * FOLDER_COLORS.length)] ?? null,
      position: get().folders.length,
      deleted: false,
      revision: 1,
      deviceId: getDeviceId(),
      createdAt: now,
      updatedAt: now,
    };
    upsertFolderLocal(folder, true);
    set((s) => ({
      folders: [...s.folders, { ...folder, dirty: true }].sort(
        (a, b) => a.position - b.position || a.name.localeCompare(b.name),
      ),
    }));
    return folder.id;
  },

  renameFolder: (id, name) =>
    set((s) => ({
      folders: s.folders.map((f) => {
        if (f.id !== id) return f;
        const nf: LocalFolder = {
          ...f,
          name: name.trim() || f.name,
          revision: f.revision + 1,
          deviceId: getDeviceId(),
          updatedAt: nowIso(),
          dirty: true,
        };
        upsertFolderLocal(nf, true);
        return nf;
      }),
    })),

  deleteFolder: (id) => {
    // soft-delete della cartella nel DB + note spostate in "Tutte le note"
    const all = listFoldersLocal({ includeDeleted: true });
    const f = all.find((x) => x.id === id);
    if (f) {
      upsertFolderLocal(
        { ...f, deleted: true, revision: f.revision + 1, deviceId: getDeviceId(), updatedAt: nowIso() },
        true,
      );
    }
    set((s) => ({
      folders: s.folders.filter((x) => x.id !== id),
      selectedFolderId: s.selectedFolderId === id ? null : s.selectedFolderId,
      notes: s.notes.map((n) => (n.folderId === id ? commit({ ...n, folderId: null }) : n)),
    }));
  },

  setSelectedFolder: (id) => set({ selectedFolderId: id }),
  setSearch: (q) => set({ searchQuery: q }),
}));

/** Vista filtrata usada dalla home (cartella selezionata + ricerca su titolo/plainText). */
export function selectVisibleNotes(s: {
  notes: Note[];
  selectedFolderId: string | null;
  searchQuery: string;
}): Note[] {
  const q = s.searchQuery.trim().toLowerCase();
  return s.notes.filter((n) => {
    if (n.deleted) return false;
    if (n.archived) return false; // le note archiviate restano fuori dalla home
    if (s.selectedFolderId && n.folderId !== s.selectedFolderId) return false;
    if (!q) return true;
    const hay = `${n.title} ${n.plainText}`.toLowerCase();
    return hay.includes(q);
  });
}
