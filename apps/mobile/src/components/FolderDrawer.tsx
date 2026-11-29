// Drawer laterale con l'elenco delle cartelle (stile Samsung Notes).
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { useNotesStore } from '../store/notes';
import { ensureDb, listNotesLocal } from '../lib/db';

interface Props {
  visible: boolean;
  onClose: () => void;
}

export function FolderDrawer({ visible, onClose }: Props) {
  const theme = useTheme();
  const folders = useNotesStore((s) => s.folders);
  const notes = useNotesStore((s) => s.notes);
  const selectedFolderId = useNotesStore((s) => s.selectedFolderId);
  const setSelectedFolder = useNotesStore((s) => s.setSelectedFolder);

  const countAll = notes.filter((n) => !n.deleted).length;
  const countOf = (fid: string) => notes.filter((n) => !n.deleted && n.folderId === fid).length;

  // Conteggio del cestino dal DB (le note eliminate possono non essere nello store)
  let trashCount = 0;
  try {
    ensureDb();
    trashCount = listNotesLocal({ includeDeleted: true }).filter((n) => n.deleted).length;
  } catch {
    trashCount = 0;
  }

  const pick = (id: string | null) => {
    setSelectedFolder(id);
    onClose();
  };

  const openTrash = () => {
    onClose();
    router.push('/trash');
  };

  const row = (label: string, count: number, selected: boolean, icon: keyof typeof Ionicons.glyphMap, onPress: () => void) => (
    <Pressable
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 13,
        backgroundColor: selected ? theme.colors.chip : 'transparent',
      }}
    >
      <Ionicons name={icon} size={20} color={selected ? theme.colors.accent : theme.colors.textSecondary} />
      <Text style={{ flex: 1, fontSize: 15, color: theme.colors.text }}>{label}</Text>
      <Text style={{ fontSize: 13, color: theme.colors.textSecondary }}>{count}</Text>
    </Pressable>
  );

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, flexDirection: 'row' }}>
        <Pressable style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.35)' }} onPress={onClose} />
        <View
          style={{
            width: 280,
            height: '100%',
            backgroundColor: theme.colors.card,
            paddingTop: 56,
            shadowColor: '#000',
            shadowOpacity: 0.25,
            shadowRadius: 16,
            elevation: 16,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 10 }}>
            <Text style={{ flex: 1, fontSize: 18, fontWeight: '800', color: theme.colors.text }}>Cartelle</Text>
            <Pressable onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={22} color={theme.colors.textSecondary} />
            </Pressable>
          </View>
          <ScrollView>
            {row('Tutte le note', countAll, selectedFolderId === null, 'apps-outline', () => pick(null))}
            {folders.map((f) => {
              const color = f.color ?? theme.colors.accent;
              return (
                <Pressable
                  key={f.id}
                  onPress={() => pick(f.id)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    paddingHorizontal: 16,
                    paddingVertical: 13,
                    backgroundColor: selectedFolderId === f.id ? theme.colors.chip : 'transparent',
                  }}
                >
                  <View style={{ width: 20, height: 20, borderRadius: 6, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="folder" size={12} color="#fff" />
                  </View>
                  <Text style={{ flex: 1, fontSize: 15, color: theme.colors.text }} numberOfLines={1}>{f.name}</Text>
                  <Text style={{ fontSize: 13, color: theme.colors.textSecondary }}>{countOf(f.id)}</Text>
                </Pressable>
              );
            })}
            <View style={{ height: 1, backgroundColor: theme.colors.border, marginHorizontal: 16, marginVertical: 8 }} />
            <Pressable
              onPress={openTrash}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13 }}
            >
              <Ionicons name="trash-outline" size={20} color={theme.colors.textSecondary} />
              <Text style={{ flex: 1, fontSize: 15, color: theme.colors.text }}>Cestino</Text>
              {trashCount > 0 ? (
                <View
                  style={{
                    minWidth: 22,
                    height: 20,
                    paddingHorizontal: 7,
                    borderRadius: 10,
                    backgroundColor: theme.colors.chip,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.accent }}>{trashCount}</Text>
                </View>
              ) : null}
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
