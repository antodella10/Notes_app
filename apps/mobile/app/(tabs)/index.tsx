// Home stile Samsung Notes: search bar in alto, selettore cartella (drawer),
// lista/griglia NoteCard, ordinamento selezionabile, multi-selezione con azioni
// in blocco (sposta/elimina/fissa), cestino, FAB "+" e pull-to-refresh sync.
import { useMemo, useState } from 'react';
import { Alert, Modal, Pressable, RefreshControl, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../../src/theme';
import { useNotesStore, selectVisibleNotes, compareNotes, type Note, type SortBy } from '../../src/store/notes';
import { useSettingsStore } from '../../src/store/settings';
import { NoteCard } from '../../src/components/NoteCard';
import { FolderDrawer } from '../../src/components/FolderDrawer';

const SORT_OPTIONS: { value: SortBy; label: string }[] = [
  { value: 'updatedAt-desc', label: 'Ultima modifica (più recenti)' },
  { value: 'updatedAt-asc', label: 'Ultima modifica (meno recenti)' },
  { value: 'createdAt', label: 'Data di creazione' },
  { value: 'title', label: 'Titolo (A-Z)' },
];

/** Divide le note in righe da `size` per la vista griglia (SectionList non ha numColumns). */
function chunkRows(ns: Note[], size: number): Note[][] {
  const rows: Note[][] = [];
  for (let i = 0; i < ns.length; i += size) rows.push(ns.slice(i, i + size));
  return rows;
}

export default function HomeScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const notes = useNotesStore((s) => s.notes);
  const folders = useNotesStore((s) => s.folders);
  const selectedFolderId = useNotesStore((s) => s.selectedFolderId);
  const searchQuery = useNotesStore((s) => s.searchQuery);
  const setSearch = useNotesStore((s) => s.setSearch);
  const viewMode = useNotesStore((s) => s.viewMode);
  const setViewMode = useNotesStore((s) => s.setViewMode);
  const sortBy = useNotesStore((s) => s.sortBy);
  const setSortBy = useNotesStore((s) => s.setSortBy);
  const selection = useNotesStore((s) => s.selection);
  const startSelection = useNotesStore((s) => s.startSelection);
  const toggleSelection = useNotesStore((s) => s.toggleSelection);
  const clearSelection = useNotesStore((s) => s.clearSelection);
  const moveNotesToFolder = useNotesStore((s) => s.moveNotesToFolder);
  const deleteNotes = useNotesStore((s) => s.deleteNotes);
  const setNotesPinned = useNotesStore((s) => s.setNotesPinned);
  const addNote = useNotesStore((s) => s.addNote);
  const sync = useNotesStore((s) => s.sync);
  const hydrate = useNotesStore((s) => s.hydrate);
  const syncing = useNotesStore((s) => s.syncing);
  const authToken = useSettingsStore((s) => s.authToken);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [movePickerOpen, setMovePickerOpen] = useState(false);

  const selecting = selection.size > 0;
  const selectedIds = useMemo(() => [...selection], [selection]);
  const selectedCount = selection.size;
  const folderName = folders.find((f) => f.id === selectedFolderId)?.name ?? 'Tutte le note';

  const sections = useMemo(() => {
    const visible = selectVisibleNotes({ notes, selectedFolderId, searchQuery });
    const sorted = [...visible].sort(
      (a, b) => Number(b.pinned) - Number(a.pinned) || compareNotes(a, b, sortBy)
    );
    const pinned = sorted.filter((n) => n.pinned);
    const rest = sorted.filter((n) => !n.pinned);
    // in griglia le note sono raggruppate in righe da 2
    const mk = (title: string, data: Note[]): { title: string; data: Note[] | Note[][] } =>
      viewMode === 'grid' ? { title, data: chunkRows(data, 2) } : { title, data };
    const s: { title: string; data: Note[] | Note[][] }[] = [];
    if (pinned.length) s.push(mk('Fissate', pinned));
    if (rest.length) s.push(mk(folderName, rest));
    return s;
  }, [notes, selectedFolderId, searchQuery, sortBy, folderName, viewMode]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      if (authToken) await sync();
      else await hydrate();
    } finally {
      setRefreshing(false);
    }
  };

  const newNote = () => {
    const id = addNote(selectedFolderId);
    router.push(`/note/${id}`);
  };

  // ------------------------------------------------------ selezione -------

  const onPressNote = (n: Note) => {
    if (selecting) toggleSelection(n.id);
    else router.push(`/note/${n.id}`);
  };

  const onLongPressNote = (n: Note) => {
    // long-press = entra in modalità selezione (parity Samsung Notes)
    if (selecting) toggleSelection(n.id);
    else startSelection(n.id);
  };

  const onBulkPin = () => {
    const allPinned = selectedIds.every((id) => notes.find((n) => n.id === id)?.pinned);
    setNotesPinned(selectedIds, !allPinned);
    clearSelection();
  };

  const onBulkDelete = () => {
    Alert.alert(
      'Elimina note',
      `Spostare ${selectedCount} ${selectedCount === 1 ? 'nota' : 'note'} nel cestino?`,
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: () => {
            deleteNotes(selectedIds);
            clearSelection();
          },
        },
      ]
    );
  };

  const onPickFolder = (fid: string | null) => {
    moveNotesToFolder(selectedIds, fid);
    clearSelection();
    setMovePickerOpen(false);
  };

  const renderNote = ({ item }: { item: Note | Note[] }) =>
    Array.isArray(item) ? (
      <View style={{ flexDirection: 'row', paddingHorizontal: 16, gap: 12 }}>
        {item.map((n) => (
          <View key={n.id} style={{ flex: 1 }}>
            <NoteCard
              note={n}
              view="grid"
              selected={selection.has(n.id)}
              selecting={selecting}
              onPress={() => onPressNote(n)}
              onLongPress={() => onLongPressNote(n)}
            />
          </View>
        ))}
        {item.length === 1 ? <View style={{ flex: 1 }} /> : null}
      </View>
    ) : (
      <NoteCard
        note={item}
        selected={selection.has(item.id)}
        selecting={selecting}
        onPress={() => onPressNote(item)}
        onLongPress={() => onLongPressNote(item)}
      />
    );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background, paddingTop: insets.top }}>
      {/* header: titolo cartella + azioni (oppure barra selezione) */}
      {selecting ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 8,
            paddingTop: 10,
            paddingBottom: 6,
          }}
        >
          <Pressable onPress={clearSelection} hitSlop={8} style={{ padding: 8 }}>
            <Ionicons name="close" size={24} color={theme.colors.text} />
          </Pressable>
          <Text style={{ flex: 1, fontSize: 17, fontWeight: '700', color: theme.colors.text }}>
            {selectedCount} {selectedCount === 1 ? 'selezionata' : 'selezionate'}
          </Text>
        </View>
      ) : (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 16,
            paddingTop: 8,
            paddingBottom: 6,
          }}
        >
          <Pressable
            onPress={() => setDrawerOpen(true)}
            style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}
          >
            <Text
              numberOfLines={1}
              style={{ fontSize: 26, fontWeight: '800', color: theme.colors.text, marginRight: 6 }}
            >
              {folderName}
            </Text>
            <Ionicons name="chevron-down" size={20} color={theme.colors.textSecondary} />
          </Pressable>
          <Pressable onPress={() => void onRefresh()} hitSlop={8} style={{ padding: 8 }}>
            <Ionicons
              name={authToken ? (syncing ? 'sync' : 'cloud-done-outline') : 'cloud-offline-outline'}
              size={24}
              color={theme.colors.textSecondary}
            />
          </Pressable>
          <Pressable onPress={() => router.push('/(tabs)/trash')} hitSlop={8} style={{ padding: 8 }}>
            <Ionicons name="trash-outline" size={24} color={theme.colors.textSecondary} />
          </Pressable>
          <Pressable onPress={() => setSortMenuOpen(true)} hitSlop={8} style={{ padding: 8 }}>
            <Ionicons name="swap-vertical" size={24} color={theme.colors.textSecondary} />
          </Pressable>
          <Pressable
            onPress={() => setViewMode(viewMode === 'list' ? 'grid' : 'list')}
            hitSlop={8}
            style={{ padding: 8 }}
          >
            <Ionicons
              name={viewMode === 'list' ? 'grid' : 'list'}
              size={24}
              color={theme.colors.textSecondary}
            />
          </Pressable>
        </View>
      )}

      {/* search bar (nascosta in selezione) */}
      {!selecting ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: theme.colors.searchBg,
            borderRadius: theme.radius.pill,
            height: 44,
            marginHorizontal: 16,
            marginBottom: 8,
            paddingHorizontal: 12,
          }}
        >
          <Ionicons name="search" size={18} color={theme.colors.textSecondary} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearch}
            placeholder="Cerca nelle note"
            placeholderTextColor={theme.colors.textSecondary}
            style={{ flex: 1, paddingHorizontal: 8, fontSize: 15, color: theme.colors.text }}
          />
          {searchQuery ? (
            <Pressable onPress={() => setSearch('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={theme.colors.textSecondary} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <SectionList
        key={viewMode}
        style={{ flex: 1, backgroundColor: viewMode === 'list' ? theme.colors.surface : theme.colors.background }}
        sections={sections}
        keyExtractor={(item) => (Array.isArray(item) ? item.map((n) => n.id).join('|') : item.id)}
        contentContainerStyle={{ paddingBottom: selecting ? 132 : 96, flexGrow: 1 }}
        stickySectionHeadersEnabled={false}
        refreshControl={
          <RefreshControl refreshing={refreshing || syncing} onRefresh={onRefresh} tintColor={theme.colors.accent} />
        }
        renderSectionHeader={({ section }) => (
          <Text
            style={{
              marginHorizontal: 16,
              marginTop: 8,
              marginBottom: 8,
              fontSize: 13,
              fontWeight: '600',
              color: theme.colors.textSecondary,
            }}
          >
            {section.title}
          </Text>
        )}
        renderItem={renderNote}
        ListEmptyComponent={
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 120 }}>
            <Ionicons name="document-text-outline" size={48} color={theme.colors.textSecondary} />
            <Text style={{ marginTop: 12, fontSize: 15, color: theme.colors.textSecondary }}>
              Nessuna nota qui.
            </Text>
            <Text style={{ marginTop: 4, fontSize: 13, color: theme.colors.textSecondary }}>
              Tocca + per crearne una.
            </Text>
          </View>
        }
      />

      {/* FAB (nascosto in selezione) */}
      {!selecting ? (
        <Pressable
          onPress={newNote}
          style={{
            position: 'absolute',
            right: 20,
            bottom: 24,
            width: 56,
            height: 56,
            borderRadius: 28,
            backgroundColor: theme.colors.accent,
            alignItems: 'center',
            justifyContent: 'center',
            shadowColor: '#000',
            shadowOpacity: 0.25,
            shadowRadius: 10,
            shadowOffset: { width: 0, height: 4 },
            elevation: 6,
          }}
        >
          <Ionicons name="add" size={30} color={theme.colors.fabText} />
        </Pressable>
      ) : null}

      {/* barra azioni in blocco (multi-selezione) */}
      {selecting ? (
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            paddingBottom: Math.max(insets.bottom, 12),
            backgroundColor: theme.colors.card,
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
            flexDirection: 'row',
            alignItems: 'center',
          }}
        >
          <BulkAction
            icon="folder-open-outline"
            label="Sposta"
            color={theme.colors.accent}
            onPress={() => setMovePickerOpen(true)}
          />
          <BulkAction
            icon={selectedIds.every((id) => notes.find((n) => n.id === id)?.pinned) ? 'pin' : 'pin-outline'}
            label={selectedIds.every((id) => notes.find((n) => n.id === id)?.pinned) ? 'Sblocca' : 'Fissa'}
            color={theme.colors.accent}
            onPress={onBulkPin}
          />
          <BulkAction icon="trash-outline" label="Elimina" color={theme.colors.danger} onPress={onBulkDelete} />
        </View>
      ) : null}

      {/* menu ordinamento */}
      <Modal transparent visible={sortMenuOpen} animationType="fade" onRequestClose={() => setSortMenuOpen(false)}>
        <Pressable
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' }}
          onPress={() => setSortMenuOpen(false)}
        >
          <View
            style={{
              width: 300,
              backgroundColor: theme.colors.card,
              borderRadius: theme.radius.card,
              paddingVertical: 6,
              shadowColor: '#000',
              shadowOpacity: 0.25,
              shadowRadius: 16,
              shadowOffset: { width: 0, height: 4 },
              elevation: 8,
            }}
          >
            <Text
              style={{
                paddingHorizontal: 16,
                paddingVertical: 8,
                fontSize: 13,
                fontWeight: '600',
                color: theme.colors.textSecondary,
              }}
            >
              Ordina per
            </Text>
            {SORT_OPTIONS.map((opt, i) => (
              <Pressable
                key={opt.value}
                onPress={() => {
                  setSortBy(opt.value);
                  setSortMenuOpen(false);
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingHorizontal: 16,
                  paddingVertical: 12,
                  borderTopWidth: i > 0 ? StyleSheet.hairlineWidth : 0,
                  borderTopColor: theme.colors.border,
                }}
              >
                <Text style={{ flex: 1, fontSize: 15, color: theme.colors.text }}>{opt.label}</Text>
                {sortBy === opt.value ? (
                  <Ionicons name="checkmark" size={18} color={theme.colors.accent} />
                ) : null}
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>

      {/* picker cartella per "Sposta in..." */}
      <Modal transparent visible={movePickerOpen} animationType="fade" onRequestClose={() => setMovePickerOpen(false)}>
        <Pressable
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' }}
          onPress={() => setMovePickerOpen(false)}
        >
          <View
            style={{
              width: 320,
              maxHeight: 420,
              backgroundColor: theme.colors.card,
              borderRadius: theme.radius.card,
              paddingVertical: 6,
            }}
          >
            <Text
              style={{
                paddingHorizontal: 16,
                paddingVertical: 8,
                fontSize: 13,
                fontWeight: '600',
                color: theme.colors.textSecondary,
              }}
            >
              Sposta in
            </Text>
            <Pressable
              onPress={() => onPickFolder(null)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 }}
            >
              <Ionicons name="apps-outline" size={20} color={theme.colors.textSecondary} />
              <Text style={{ flex: 1, fontSize: 15, color: theme.colors.text }}>Tutte le note</Text>
            </Pressable>
            {folders.map((f) => (
              <Pressable
                key={f.id}
                onPress={() => onPickFolder(f.id)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 }}
              >
                <View
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 6,
                    backgroundColor: f.color ?? theme.colors.accent,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons name="folder" size={12} color="#fff" />
                </View>
                <Text style={{ flex: 1, fontSize: 15, color: theme.colors.text }} numberOfLines={1}>
                  {f.name}
                </Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>

      <FolderDrawer visible={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </View>
  );
}

function BulkAction({
  icon,
  label,
  color,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  color: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Ionicons name={icon} size={22} color={color} />
      <Text style={{ marginTop: 4, fontSize: 12, fontWeight: '600', color: theme.colors.text }}>{label}</Text>
    </Pressable>
  );
}
