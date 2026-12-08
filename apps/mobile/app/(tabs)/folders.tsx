// Gestione cartelle: elenco con conteggio note, creazione, rinomina, eliminazione.
import { useState } from 'react';
import { Alert, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../../src/theme';
import { useNotesStore, type Folder } from '../../src/store/notes';

export default function FoldersScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const folders = useNotesStore((s) => s.folders);
  const notes = useNotesStore((s) => s.notes);
  const addFolder = useNotesStore((s) => s.addFolder);
  const renameFolder = useNotesStore((s) => s.renameFolder);
  const deleteFolder = useNotesStore((s) => s.deleteFolder);
  const setSelectedFolder = useNotesStore((s) => s.setSelectedFolder);
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const countOf = (fid: string) => notes.filter((n) => !n.deleted && n.folderId === fid).length;

  const confirmDelete = (f: Folder) => {
    Alert.alert(
      'Elimina cartella',
      `"${f.name}" verrà eliminata. Le note resteranno disponibili in "Tutte le note".`,
      [
        { text: 'Annulla', style: 'cancel' },
        { text: 'Elimina', style: 'destructive', onPress: () => deleteFolder(f.id) },
      ]
    );
  };

  const openFolder = (f: Folder) => {
    setSelectedFolder(f.id);
    router.push('/');
  };

  const submitNew = () => {
    if (!newName.trim()) return;
    addFolder(newName);
    setNewName('');
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background, paddingTop: insets.top }}>
      <Text style={{ fontSize: 26, fontWeight: '800', color: theme.colors.text, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10 }}>
        Cartelle
      </Text>

      <FlatList
        data={folders}
        keyExtractor={(f) => f.id}
        contentContainerStyle={{ paddingBottom: 24 }}
        ListHeaderComponent={
          <Pressable
            onPress={() => {
              setSelectedFolder(null);
              router.push('/');
            }}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              paddingHorizontal: 16,
              paddingVertical: 12,
              borderBottomWidth: 1,
              borderBottomColor: theme.colors.border,
            }}
          >
            <Ionicons name="apps-outline" size={20} color={theme.colors.textSecondary} />
            <Text style={{ flex: 1, fontSize: 16, color: theme.colors.text }}>Tutte le note</Text>
            <Text style={{ fontSize: 13, color: theme.colors.textSecondary }}>
              {notes.filter((n) => !n.deleted).length}
            </Text>
          </Pressable>
        }
        renderItem={({ item }) => {
          const color = item.color ?? theme.colors.accent;
          const renaming = renamingId === item.id;
          return (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 16,
                paddingVertical: 12,
                borderBottomWidth: 1,
                borderBottomColor: theme.colors.border,
              }}
            >
              <Pressable onPress={() => openFolder(item)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                <View style={{ width: 22, height: 22, borderRadius: 6, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="folder" size={13} color="#fff" />
                </View>
                {renaming ? (
                  <TextInput
                    autoFocus
                    value={renameValue}
                    onChangeText={setRenameValue}
                    onSubmitEditing={() => {
                      renameFolder(item.id, renameValue);
                      setRenamingId(null);
                    }}
                    style={{
                      flex: 1,
                      fontSize: 16,
                      color: theme.colors.text,
                      borderBottomWidth: 1,
                      borderBottomColor: theme.colors.accent,
                      paddingVertical: 2,
                    }}
                  />
                ) : (
                  <Text style={{ flex: 1, fontSize: 16, color: theme.colors.text }} numberOfLines={1}>
                    {item.name}
                  </Text>
                )}
                <Text style={{ fontSize: 13, color: theme.colors.textSecondary }}>{countOf(item.id)}</Text>
              </Pressable>
              {renaming ? (
                <Pressable
                  onPress={() => {
                    renameFolder(item.id, renameValue);
                    setRenamingId(null);
                  }}
                  hitSlop={8}
                >
                  <Ionicons name="checkmark" size={20} color={theme.colors.accent} />
                </Pressable>
              ) : (
                <Pressable
                  onPress={() => {
                    setRenamingId(item.id);
                    setRenameValue(item.name);
                  }}
                  hitSlop={8}
                >
                  <Ionicons name="pencil" size={17} color={theme.colors.textSecondary} />
                </Pressable>
              )}
              <Pressable onPress={() => confirmDelete(item)} hitSlop={8}>
                <Ionicons name="trash-outline" size={18} color={theme.colors.danger} />
              </Pressable>
            </View>
          );
        }}
      />

      {/* nuova cartella */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          marginHorizontal: 16,
          marginBottom: insets.bottom + 12,
          paddingHorizontal: 16,
          backgroundColor: theme.colors.searchBg,
          borderRadius: theme.radius.pill,
        }}
      >
        <Ionicons name="folder-open-outline" size={18} color={theme.colors.textSecondary} />
        <TextInput
          value={newName}
          onChangeText={setNewName}
          onSubmitEditing={submitNew}
          placeholder="Nuova cartella"
          placeholderTextColor={theme.colors.textSecondary}
          style={{ flex: 1, paddingVertical: 12, fontSize: 16, color: theme.colors.text }}
        />
        <Pressable onPress={submitNew} hitSlop={8}>
          <Ionicons name="add-circle" size={24} color={theme.colors.accent} />
        </Pressable>
      </View>
    </View>
  );
}
