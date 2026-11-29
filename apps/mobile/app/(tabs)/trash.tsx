// Cestino (backlog #18): lista delle note con deleted=true, restore,
// eliminazione definitiva e purge automatica delle note nel cestino
// da più di 30 giorni (da deletedAt, fallback updatedAt per le note
// cestinate prima dell'introduzione del campo).
import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  clearOutboxForNote,
  getDeviceId,
  getNoteLocal,
  listNotesLocal,
  purgeNoteLocal,
  saveLocalNote,
  touchNote,
} from '@note-app/shared';
import type { LocalNote } from '@note-app/shared';

import { useTheme } from '../../src/theme';
import { useNotesStore } from '../../src/store/notes';
import { ensureDb } from '../../src/lib/db';
import { formatDate, previewOf } from '../../src/lib/utils';

const RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Data di eliminazione effettiva (fallback: updatedAt per note senza deletedAt). */
function deletedAtOf(note: LocalNote): string {
  return note.deletedAt ?? note.updatedAt;
}

/** Giorni rimanenti prima della purge automatica (0 = ultima giornata). */
function daysRemaining(note: LocalNote): number {
  const t = new Date(deletedAtOf(note)).getTime();
  if (isNaN(t)) return RETENTION_DAYS;
  return Math.max(0, RETENTION_DAYS - Math.floor((Date.now() - t) / DAY_MS));
}

export default function TrashScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [notes, setNotes] = useState<LocalNote[]>([]);
  const [purgedNow, setPurgedNow] = useState(0);

  /** Purga le note scadute da oltre 30 giorni e ricarica il cestino. */
  const refresh = useCallback(() => {
    ensureDb();
    const cutoff = Date.now() - RETENTION_DAYS * DAY_MS;
    const trashed = listNotesLocal({ includeDeleted: true }).filter((n) => n.deleted);
    let purged = 0;
    for (const n of trashed) {
      const t = new Date(deletedAtOf(n)).getTime();
      if (!isNaN(t) && t < cutoff) {
        clearOutboxForNote(n.id);
        purgeNoteLocal(n.id);
        purged += 1;
      }
    }
    if (purged > 0) void useNotesStore.getState().hydrate();
    setPurgedNow(purged);
    setNotes(
      listNotesLocal({ includeDeleted: true })
        .filter((n) => n.deleted)
        .sort((a, b) => deletedAtOf(b).localeCompare(deletedAtOf(a))),
    );
  }, []);

  useFocusEffect(refresh);

  /** Rimette la nota nella lista (deleted=false, deletedAt=null) e la synca. */
  const restore = (note: LocalNote) => {
    const fresh = getNoteLocal(note.id);
    if (!fresh) {
      refresh();
      return;
    }
    saveLocalNote(touchNote({ ...fresh, deleted: false, deletedAt: null }, getDeviceId()));
    void useNotesStore.getState().hydrate();
    refresh();
  };

  /** Hard delete locale (senza possibilità di recupero). */
  const deleteForever = (note: LocalNote) => {
    Alert.alert(
      'Eliminare per sempre?',
      `"${note.title.trim() || 'Nota senza titolo'}" verrà eliminata definitivamente e non potrà più essere recuperata.`,
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina per sempre',
          style: 'destructive',
          onPress: () => {
            clearOutboxForNote(note.id);
            purgeNoteLocal(note.id);
            void useNotesStore.getState().hydrate();
            refresh();
          },
        },
      ],
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background, paddingTop: insets.top }}>
      {/* header */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 12,
          paddingTop: 10,
          paddingBottom: 6,
        }}
      >
        <Pressable onPress={() => router.back()} hitSlop={8} style={{ padding: 6 }}>
          <Ionicons name="arrow-back" size={24} color={theme.colors.text} />
        </Pressable>
        <Text style={{ fontSize: 24, fontWeight: '800', color: theme.colors.text, marginLeft: 4 }}>
          Cestino
        </Text>
      </View>
      <Text style={{ marginHorizontal: 16, marginBottom: 4, fontSize: 13, color: theme.colors.textSecondary }}>
        Le note eliminate vengono cancellate definitivamente dopo {RETENTION_DAYS} giorni.
      </Text>
      {purgedNow > 0 ? (
        <Text style={{ marginHorizontal: 16, marginBottom: 4, fontSize: 13, color: theme.colors.danger }}>
          Eliminate definitivamente {purgedNow} note scadute.
        </Text>
      ) : null}

      <FlatList
        data={notes}
        keyExtractor={(n) => n.id}
        contentContainerStyle={{ paddingBottom: 96, flexGrow: 1 }}
        renderItem={({ item }) => {
          const days = daysRemaining(item);
          const preview = previewOf(item);
          return (
            <View
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radius.card,
                padding: 14,
                marginHorizontal: 16,
                marginVertical: 6,
                shadowColor: '#000',
                shadowOpacity: theme.dark ? 0 : 0.06,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 2 },
                elevation: theme.dark ? 0 : 2,
              }}
            >
              <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: '700', color: theme.colors.text }}>
                {item.title.trim() || 'Nota senza titolo'}
              </Text>
              {preview ? (
                <Text numberOfLines={2} style={{ marginTop: 4, fontSize: 13, color: theme.colors.textSecondary }}>
                  {preview}
                </Text>
              ) : null}
              <Text style={{ marginTop: 8, fontSize: 12, color: theme.colors.textSecondary }}>
                Eliminata: {formatDate(deletedAtOf(item))} ·{' '}
                {days <= 0
                  ? 'eliminazione definitiva oggi'
                  : `${days} giorn${days === 1 ? 'o rimanente' : 'i rimanenti'}`}
              </Text>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                <Pressable
                  onPress={() => restore(item)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    backgroundColor: theme.colors.chip,
                    borderRadius: theme.radius.button,
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                  }}
                >
                  <Ionicons name="refresh" size={15} color={theme.colors.accent} />
                  <Text style={{ fontSize: 14, fontWeight: '600', color: theme.colors.accent }}>Ripristina</Text>
                </Pressable>
                <Pressable
                  onPress={() => deleteForever(item)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    backgroundColor: theme.colors.chip,
                    borderRadius: theme.radius.button,
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                  }}
                >
                  <Ionicons name="trash-outline" size={15} color={theme.colors.danger} />
                  <Text style={{ fontSize: 14, fontWeight: '600', color: theme.colors.danger }}>
                    Elimina per sempre
                  </Text>
                </Pressable>
              </View>
            </View>
          );
        }}
        ListEmptyComponent={
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 120 }}>
            <Ionicons name="trash-outline" size={48} color={theme.colors.textSecondary} />
            <Text style={{ marginTop: 12, fontSize: 15, color: theme.colors.textSecondary }}>
              Il cestino è vuoto.
            </Text>
          </View>
        }
      />
    </View>
  );
}
