// Home stile Samsung Notes: search bar in alto, selettore cartella (drawer),
// lista NoteCard con titolo/preview/data/pin, FAB "+" e pull-to-refresh sync.
import { useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, SectionList, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../../src/theme';
import { useNotesStore, selectVisibleNotes, type Note } from '../../src/store/notes';
import { useSettingsStore } from '../../src/store/settings';
import { NoteCard } from '../../src/components/NoteCard';
import { FolderDrawer } from '../../src/components/FolderDrawer';

export default function HomeScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const notes = useNotesStore((s) => s.notes);
  const folders = useNotesStore((s) => s.folders);
  const selectedFolderId = useNotesStore((s) => s.selectedFolderId);
  const searchQuery = useNotesStore((s) => s.searchQuery);
  const setSearch = useNotesStore((s) => s.setSearch);
  const addNote = useNotesStore((s) => s.addNote);
  const togglePin = useNotesStore((s) => s.togglePin);
  const deleteNote = useNotesStore((s) => s.deleteNote);
  const sync = useNotesStore((s) => s.sync);
  const hydrate = useNotesStore((s) => s.hydrate);
  const syncing = useNotesStore((s) => s.syncing);
  const authToken = useSettingsStore((s) => s.authToken);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const folderName = folders.find((f) => f.id === selectedFolderId)?.name ?? 'Tutte le note';

  const sections = useMemo(() => {
    const visible = selectVisibleNotes({ notes, selectedFolderId, searchQuery });
    const sorted = [...visible].sort(
      (a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt)
    );
    const pinned = sorted.filter((n) => n.pinned);
    const rest = sorted.filter((n) => !n.pinned);
    const s: { title: string; data: Note[] }[] = [];
    if (pinned.length) s.push({ title: 'Fissate', data: pinned });
    if (rest.length) s.push({ title: folderName, data: rest });
    return s;
  }, [notes, selectedFolderId, searchQuery, folderName]);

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

  const onLongPressNote = (n: Note) => {
    Alert.alert(
      n.title.trim() || 'Nota senza titolo',
      undefined,
      [
        { text: n.pinned ? 'Rimuovi da Fissate' : 'Fissa in alto', onPress: () => togglePin(n.id) },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: () => deleteNote(n.id),
        },
        { text: 'Annulla', style: 'cancel' },
      ]
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background, paddingTop: insets.top }}>
      {/* header: titolo cartella + sync */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 16,
          paddingTop: 10,
          paddingBottom: 6,
        }}
      >
        <Pressable
          onPress={() => setDrawerOpen(true)}
          style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}
        >
          <Text
            numberOfLines={1}
            style={{ fontSize: 24, fontWeight: '800', color: theme.colors.text, marginRight: 6 }}
          >
            {folderName}
          </Text>
          <Ionicons name="chevron-down" size={18} color={theme.colors.textSecondary} />
        </Pressable>
        <Pressable onPress={() => void onRefresh()} hitSlop={8} style={{ padding: 6 }}>
          <Ionicons
            name={authToken ? (syncing ? 'sync' : 'cloud-done-outline') : 'cloud-offline-outline'}
            size={22}
            color={theme.colors.textSecondary}
          />
        </Pressable>
      </View>

      {/* search bar */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: theme.colors.searchBg,
          borderRadius: 12,
          marginHorizontal: 16,
          marginBottom: 8,
          paddingHorizontal: 12,
          borderWidth: 1,
          borderColor: theme.colors.border,
        }}
      >
        <Ionicons name="search" size={18} color={theme.colors.textSecondary} />
        <TextInput
          value={searchQuery}
          onChangeText={setSearch}
          placeholder="Cerca nelle note"
          placeholderTextColor={theme.colors.textSecondary}
          style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 8, fontSize: 15, color: theme.colors.text }}
        />
        {searchQuery ? (
          <Pressable onPress={() => setSearch('')} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color={theme.colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(n) => n.id}
        contentContainerStyle={{ paddingBottom: 96, flexGrow: 1 }}
        stickySectionHeadersEnabled={false}
        refreshControl={
          <RefreshControl refreshing={refreshing || syncing} onRefresh={onRefresh} tintColor={theme.colors.accent} />
        }
        renderSectionHeader={({ section }) => (
          <Text
            style={{
              marginHorizontal: 18,
              marginTop: 12,
              marginBottom: 2,
              fontSize: 13,
              fontWeight: '700',
              color: theme.colors.textSecondary,
              textTransform: 'uppercase',
            }}
          >
            {section.title}
          </Text>
        )}
        renderItem={({ item }) => (
          <NoteCard
            note={item}
            onPress={() => router.push(`/note/${item.id}`)}
            onLongPress={() => onLongPressNote(item)}
          />
        )}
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

      {/* FAB */}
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

      <FolderDrawer visible={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </View>
  );
}
