// Conflitti di sync (ARCHITECTURE.md — "UI conflitti", council round 1 #5):
// elenco dei SyncConflict dell'ultimo ciclo di sync con anteprima in sola
// lettura e azioni "mantieni la mia versione" / "mantieni la versione del
// server".
//
// Nota implementativa: syncNow() di @note-app/shared restituisce i conflitti,
// ma il store (src/store/notes.ts) li riduce a un conteggio dentro la stringa
// `lastSyncInfo` e li scarta. Questa schermata esegue quindi il proprio ciclo
// syncNow (stesso api client + fsAttachmentStore del sync del store) per
// catturare gli oggetti SyncConflict completi, e mostra `lastSyncInfo` come
// riga informativa. Le azioni applicano la scelta nel DB locale e poi forzano
// il sync del store:
//   - "Mantieni la mia": touchNote(local) + saveLocalNote → dirty + outbox,
//     con updatedAt/revision bumpati così la versione locale vince l'LWW del
//     server al push forzato.
//   - "Mantieni la del server": clearOutboxForNote + upsertNoteLocal(remote,
//     false) → al sync forzato non c'è niente da pushare per quella nota.
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  SyncError,
  clearOutboxForNote,
  getDeviceId,
  saveLocalNote,
  syncNow,
  touchNote,
  upsertNoteLocal,
} from '@note-app/shared';

import type { SyncConflict } from '@note-app/shared';

import { fsAttachmentStore } from '../src/lib/attachments';
import { ensureDb } from '../src/lib/db';
import { formatDate } from '../src/lib/utils';
import { useTheme } from '../src/theme';
import { useNotesStore } from '../src/store/notes';
import { useSettingsStore } from '../src/store/settings';

export default function ConflictsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const authToken = useSettingsStore((s) => s.authToken);
  const lastSyncInfo = useNotesStore((s) => s.lastSyncInfo);

  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [scanning, setScanning] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Esegue un ciclo sync diretto (senza passare dal sync() del store, che
  // scarta i conflitti) e cattura i SyncConflict. Dopo il ciclo rinfresca il
  // store con hydrate(): le liste del DB sono cambiate e hydrate rilancia un
  // sync best-effort quasi no-op (outbox vuoto, lastSync fresco).
  const rescan = useCallback(async () => {
    if (!useSettingsStore.getState().authToken) return;
    ensureDb();
    setScanning(true);
    setError(null);
    try {
      const api = useSettingsStore.getState().getApi();
      const result = await syncNow({ api, attachmentStore: fsAttachmentStore });
      setConflicts(result.conflicts);
      await useNotesStore.getState().hydrate();
    } catch (e) {
      if (e instanceof SyncError && e.code === 'OFFLINE') {
        setError('Sei offline: impossibile cercare i conflitti.');
      } else {
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    void rescan();
  }, [rescan]);

  // Applica la scelta nel DB locale e forza il sync del store (push della
  // versione scelta + refresh di note/cartelle/lastSyncInfo).
  const resolve = useCallback(
    async (conflict: SyncConflict, keep: 'local' | 'remote') => {
      ensureDb();
      setActingId(conflict.noteId);
      setError(null);
      try {
        if (keep === 'local') {
          saveLocalNote(touchNote(conflict.local, getDeviceId()));
        } else {
          clearOutboxForNote(conflict.noteId);
          upsertNoteLocal(conflict.remote, false);
        }
        setConflicts((cs) => cs.filter((c) => c.noteId !== conflict.noteId));
        await useNotesStore.getState().sync();
      } catch (e) {
        if (e instanceof SyncError && e.code === 'OFFLINE') {
          setError('Sei offline: la scelta verrà sincronizzata al prossimo sync.');
        } else {
          setError(e instanceof Error ? e.message : String(e));
        }
      } finally {
        setActingId(null);
      }
    },
    [],
  );

  const card = {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 14,
  } as const;

  const renderPreview = (label: string, iso: string, plainText: string, isWinner: boolean) => (
    <View
      style={{
        backgroundColor: theme.colors.inputBg,
        borderWidth: 1,
        borderColor: isWinner ? theme.colors.accent : theme.colors.border,
        borderRadius: 10,
        padding: 10,
        marginBottom: 8,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
        {isWinner ? (
          <Ionicons name="trophy-outline" size={13} color={theme.colors.accent} />
        ) : null}
        <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary }}>
          {label} · {formatDate(iso)}
        </Text>
      </View>
      <Text numberOfLines={4} style={{ fontSize: 14, color: theme.colors.text }}>
        {plainText.trim() || 'Nota senza titolo'}
      </Text>
    </View>
  );

  const actionBtn = (
    label: string,
    onPress: () => void,
    opts: { primary?: boolean; disabled?: boolean },
  ) => (
    <Pressable
      onPress={onPress}
      disabled={opts.disabled}
      style={{
        flex: 1,
        paddingVertical: 10,
        borderRadius: theme.radius.button,
        alignItems: 'center',
        backgroundColor: opts.primary ? theme.colors.accent : 'transparent',
        borderWidth: 1,
        borderColor: opts.primary ? theme.colors.accent : theme.colors.border,
        opacity: opts.disabled ? 0.6 : 1,
      }}
    >
      <Text
        style={{
          fontSize: 14,
          fontWeight: '600',
          color: opts.primary ? theme.colors.fabText : theme.colors.text,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      {/* Header */}
      <View
        style={{
          paddingTop: insets.top + 10,
          paddingHorizontal: 16,
          paddingBottom: 10,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <Pressable onPress={() => router.back()} hitSlop={12} style={{ padding: 4 }}>
          <Ionicons name="arrow-back" size={24} color={theme.colors.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 20, fontWeight: '800', color: theme.colors.text }}>
            Conflitti di sincronizzazione
          </Text>
          {lastSyncInfo ? (
            <Text style={{ fontSize: 12, color: theme.colors.textSecondary, marginTop: 2 }}>
              Ultimo sync: {lastSyncInfo}
            </Text>
          ) : null}
        </View>
        <Pressable onPress={() => void rescan()} hitSlop={8} style={{ padding: 6 }}>
          {scanning ? (
            <ActivityIndicator color={theme.colors.accent} />
          ) : (
            <Ionicons name="refresh" size={22} color={theme.colors.accent} />
          )}
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 24, paddingTop: 4 }}
      >
        {error ? (
          <Text
            style={{ color: theme.colors.danger, fontSize: 13, marginHorizontal: 18, marginBottom: 8 }}
          >
            {error}
          </Text>
        ) : null}

        {!authToken ? (
          <View style={[card, { alignItems: 'center', paddingVertical: 24 }]}>
            <Ionicons name="cloud-offline-outline" size={34} color={theme.colors.textSecondary} />
            <Text
              style={{
                fontSize: 14,
                color: theme.colors.textSecondary,
                marginTop: 10,
                textAlign: 'center',
              }}
            >
              Effettua il login in Impostazioni per sincronizzare e vedere i conflitti.
            </Text>
          </View>
        ) : scanning && conflicts.length === 0 ? (
          <View style={[card, { alignItems: 'center', paddingVertical: 24 }]}>
            <ActivityIndicator color={theme.colors.accent} />
            <Text style={{ fontSize: 14, color: theme.colors.textSecondary, marginTop: 10 }}>
              Ricerca conflitti…
            </Text>
          </View>
        ) : conflicts.length === 0 ? (
          <View style={[card, { alignItems: 'center', paddingVertical: 24 }]}>
            <Ionicons name="checkmark-circle-outline" size={34} color={theme.colors.accent} />
            <Text style={{ fontSize: 15, fontWeight: '700', color: theme.colors.text, marginTop: 10 }}>
              Nessun conflitto
            </Text>
            <Text
              style={{
                fontSize: 13,
                color: theme.colors.textSecondary,
                marginTop: 4,
                textAlign: 'center',
              }}
            >
              Tutte le note sono allineate tra dispositivo e server.
            </Text>
          </View>
        ) : (
          conflicts.map((c) => {
            const busy = actingId === c.noteId;
            const title = c.local.title.trim() || c.remote.title.trim() || 'Nota senza titolo';
            return (
              <View key={c.noteId} style={card}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <Ionicons name="alert-circle-outline" size={18} color={theme.colors.danger} />
                  <Text style={{ fontSize: 15, fontWeight: '700', color: theme.colors.text, flex: 1 }} numberOfLines={1}>
                    {title}
                  </Text>
                </View>
                {renderPreview(
                  'Questo dispositivo',
                  c.local.updatedAt,
                  c.local.plainText,
                  c.winner === 'local',
                )}
                {renderPreview(
                  'Server',
                  c.remote.updatedAt,
                  c.remote.plainText,
                  c.winner === 'remote',
                )}
                {busy ? (
                  <View style={{ paddingVertical: 10, alignItems: 'center' }}>
                    <ActivityIndicator color={theme.colors.accent} />
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    {actionBtn(
                      'Mantieni la mia',
                      () => void resolve(c, 'local'),
                      { primary: true, disabled: actingId !== null },
                    )}
                    {actionBtn(
                      'Mantieni la del server',
                      () => void resolve(c, 'remote'),
                      { disabled: actingId !== null },
                    )}
                  </View>
                )}
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}
