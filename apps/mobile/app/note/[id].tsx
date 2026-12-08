// Editor nota: titolo, blocchi di Note.content (text/checklist/image/drawing/
// math/audio/table — payload di @note-app/shared) e toolbar di formattazione in basso.
// Immagini, disegni e audio sono attachment locali (vedi src/lib/attachments.ts);
// promemoria (expo-notifications, src/lib/reminder.ts) e lock PIN/biometria
// (src/lib/lock.ts) sono integrati in testa alla nota.
import { useEffect, useRef, useState } from 'react';

import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { router, useLocalSearchParams } from 'expo-router';

import { Ionicons } from '@expo/vector-icons';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import * as ImagePicker from 'expo-image-picker';

import Svg, { Polyline } from 'react-native-svg';

import { useTheme } from '../../src/theme';

import { useNotesStore } from '../../src/store/notes';

import { EditorToolbar, type ToolbarAction } from '../../src/components/EditorToolbar';

import { MathBlock } from '../../src/components/MathBlock';

import { AudioBlock } from '../../src/components/AudioBlock';
import { TableBlock } from '../../src/components/TableBlock';

import LockScreen from '../lock';

import { PIN_MAX_LENGTH, isLockEnabled, isValidPin, lockNote, setupPin, unlockNote } from '../../src/lib/lock';

import {
  cancelNoteReminderAsync,
  formatDateTimeInput,
  parseDateTimeInput,
  scheduleNoteReminderAsync,
  syncNoteReminderAsync,
} from '../../src/lib/reminder';

import { ensureAttachmentUri, getAttachmentUri, loadDrawingStrokes, registerImageAsset } from '../../src/lib/attachments';

import { MIME, exportImage, exportNoteFile, exportPdf, shareFile } from '../../src/lib/export';

import type { NoteBlock, Stroke } from '../../src/types';

import { formatDate, uid } from '../../src/lib/utils';

type SelRef = React.MutableRefObject<{ start: number; end: number }>;
type InputRef = React.MutableRefObject<TextInput | null>;
interface ActiveBlock {
  blockId: string;
  sel: SelRef;
  input: InputRef;
}

const PREVIEW_W = 320;
const PREVIEW_H = 140;

export default function NoteEditorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const note = useNotesStore((s) => s.notes.find((n) => n.id === id));
  const updateNote = useNotesStore((s) => s.updateNote);
  const deleteNote = useNotesStore((s) => s.deleteNote);
  const togglePin = useNotesStore((s) => s.togglePin);
  const addBlock = useNotesStore((s) => s.addBlock);
  const activeRef = useRef<ActiveBlock | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  // lock di sessione (#17): true dopo il primo sblocco PIN/biometria
  const [unlocked, setUnlocked] = useState(false);
  // promemoria (#10): modal con input data-ora
  const [reminderOpen, setReminderOpen] = useState(false);
  const [reminderInput, setReminderInput] = useState('');
  const [reminderError, setReminderError] = useState<string | null>(null);
  // setup PIN al primo "Blocca nota" (#17)
  const [pinSetupOpen, setPinSetupOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [unlockConfirmOpen, setUnlockConfirmOpen] = useState(false);

  // Rialinea la notifica pianificata a note.reminderAt (idempotente).
  useEffect(() => {
    if (!note?.id) return;
    const current = useNotesStore.getState().notes.find((n) => n.id === note.id);
    void syncNoteReminderAsync(note.id, current?.title ?? '', note.reminderAt ?? null);
  }, [note?.id, note?.reminderAt]);

  if (!note) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.colors.surface,
        }}
      >
        <Text style={{ color: theme.colors.textSecondary }}>Nota non trovata.</Text>
        <Pressable onPress={() => router.back()} style={{ marginTop: 12 }}>
          <Text style={{ color: theme.colors.accent }}>Torna indietro</Text>
        </Pressable>
      </View>
    );
  }

  // Nota bloccata e non ancora sbloccata in questa sessione: gate PIN/biometria
  // (LockScreen di app/lock.tsx) prima di rivelare il contenuto.
  if (note.locked && !unlocked) {
    return (
      <LockScreen
        noteId={note.id}
        noteTitle={note.title}
        onSuccess={() => setUnlocked(true)}
        onCancel={() => router.back()}
      />
    );
  }

  const registerActive = (a: ActiveBlock) => {
    activeRef.current = a;
  };

  /** Avvolge la selezione del blocco di testo attivo con ** oppure *. */
  const applyInline = (marker: '**' | '*') => {
    const active = activeRef.current;
    const block = active ? note.content.find((b) => b.id === active.blockId) : undefined;
    if (!active || !block || block.type !== 'text') {
      addBlock(note.id, 'text', { text: `${marker}${marker}` });
      return;
    }
    const text = block.payload.text;
    const { start, end } = active.sel.current;
    const inner = text.slice(start, end) || 'testo';
    const next = text.slice(0, start) + marker + inner + marker + text.slice(end);
    useNotesStore.getState().updateBlock(note.id, block.id, { text: next });
    const selStart = start + marker.length;
    requestAnimationFrame(() => {
      active.input.current?.focus();
      active.input.current?.setNativeProps({
        selection: { start: selStart, end: selStart + inner.length },
      });
    });
  };

  const pickImage = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permesso negato', "Serve l'accesso alla galleria per allegare immagini.");
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.8,
    });
    if (res.canceled || !res.assets?.length) return;
    const asset = res.assets[0]!;
    // blocco image con attachmentId vuoto, poi allegato locale (dirty → upload al sync)
    const blockId = addBlock(note.id, 'image', { attachmentId: '' });
    try {
      const attachmentId = await registerImageAsset(note.id, blockId, {
        uri: asset.uri,
        fileName: asset.fileName,
        mimeType: asset.mimeType,
        width: asset.width,
        height: asset.height,
      });
      useNotesStore.getState().updateBlock(note.id, blockId, {
        attachmentId,
        width: asset.width,
        height: asset.height,
      });
    } catch (e) {
      Alert.alert('Allegato non riuscito', e instanceof Error ? e.message : String(e));
    }
  };

  const handleAction = (a: ToolbarAction) => {
    switch (a) {
      case 'bold':
        applyInline('**');
        break;
      case 'italic':
        applyInline('*');
        break;
      case 'list':
        addBlock(note.id, 'text', { text: '• ' });
        break;
      case 'checklist':
        addBlock(note.id, 'checklist');
        break;
      case 'math':
        addBlock(note.id, 'math');
        break;
      case 'audio':
        addBlock(note.id, 'audio', { attachmentId: '' });
        break;
      case 'image':
        void pickImage();
        break;
      case 'draw': {
        const blockId = addBlock(note.id, 'drawing', { attachmentId: '' });
        router.push(`/draw/${note.id}?blockId=${blockId}`);
        break;
      }
    }
  };

  // -------------------------------------------------------------- reminder ---

  /** Apre il modal promemoria precompilato (data salvata o tra 1 ora). */
  const openReminderModal = () => {
    setReminderError(null);
    const saved = note.reminderAt ? new Date(note.reminderAt) : null;
    const base = saved && !isNaN(saved.getTime()) ? saved : new Date(Date.now() + 3600_000);
    setReminderInput(formatDateTimeInput(base));
    setReminderOpen(true);
  };

  const saveReminder = () => {
    const d = parseDateTimeInput(reminderInput);
    if (!d) {
      setReminderError('Formato non valido: usa gg/mm/aaaa HH:mm');
      return;
    }
    if (d.getTime() <= Date.now()) {
      setReminderError('La data è nel passato.');
      return;
    }
    const iso = d.toISOString();
    updateNote(note.id, { reminderAt: iso });
    setReminderOpen(false);
    void scheduleNoteReminderAsync(note.id, note.title, iso).then((ok) => {
      if (!ok) {
        Alert.alert('Promemoria non attivo', 'Le notifiche sono state negate: abilitale nelle impostazioni di sistema.');
      }
    });
  };

  const clearReminder = () => {
    updateNote(note.id, { reminderAt: null });
    void cancelNoteReminderAsync(note.id);
    setReminderOpen(false);
  };

  // ------------------------------------------------------------------ lock ---

  /** "Blocca/Sblocca nota" dal menu ⋮: usa src/lib/lock.ts (PIN hash + biometria). */
  const toggleLock = () => {
    setMenuOpen(false);
    if (note.locked) {
      // rimozione del blocco: conferma con PIN
      setUnlockConfirmOpen(true);
      return;
    }
    if (!isLockEnabled()) {
      // nessun PIN configurato: primo setup prima di bloccare
      setPinInput('');
      setPinSetupOpen(true);
      return;
    }
    lockNote(note.id);
    updateNote(note.id, { locked: true });
    Alert.alert('Nota bloccata', 'Alla prossima apertura verrà richiesto il PIN o la biometria.');
  };

  const confirmPinSetup = () => {
    if (!isValidPin(pinInput)) return;
    try {
      setupPin(pinInput);
    } catch (e) {
      Alert.alert('PIN non valido', e instanceof Error ? e.message : String(e));
      return;
    }
    lockNote(note.id);
    updateNote(note.id, { locked: true });
    setPinSetupOpen(false);
    Alert.alert('Nota bloccata', 'Alla prossima apertura verrà richiesto il PIN o la biometria.');
  };

  /** Avvolge le azioni di export/share: cattura gli errori in un Alert. */
  const guardExport = (run: Promise<void>) => {
    run.catch((e) => Alert.alert('Export non riuscito', e instanceof Error ? e.message : String(e)));
  };

  /** Genera il file (PDF/.txt/.md) e mostra il path, con azione "Condividi ora". */
  const exportAs = (format: 'pdf' | 'txt' | 'md') => {
    setMenuOpen(false);
    guardExport(
      (async () => {
        const uri =
          format === 'pdf' ? await exportPdf(note) : await exportNoteFile(note, format);
        const label = format === 'pdf' ? 'PDF' : format === 'txt' ? 'Testo (.txt)' : 'Markdown (.md)';
        Alert.alert('Export completato', `${label} salvato in:\n${uri}`, [
          { text: 'OK', style: 'cancel' },
          {
            text: 'Condividi ora',
            onPress: () => guardExport(shareFile(uri, MIME[format], note.title || 'Nota')),
          },
        ]);
      })(),
    );
  };

  /** Genera il file e apre direttamente la share sheet nativa. */
  const shareAs = (format: 'pdf' | 'txt' | 'md' | 'svg') => {
    setMenuOpen(false);
    guardExport(
      (async () => {
        let uri: string | null;
        if (format === 'svg') {
          uri = await exportImage(note);
          if (!uri) {
            Alert.alert('Nessun disegno', 'La nota non contiene blocchi disegno.');
            return;
          }
        } else {
          uri =
            format === 'pdf' ? await exportPdf(note) : await exportNoteFile(note, format);
        }
        await shareFile(uri, MIME[format], note.title || 'Nota');
      })(),
    );
  };

  const reminderDate = note.reminderAt ? new Date(note.reminderAt) : null;
  const hasReminder = !!reminderDate && !isNaN(reminderDate.getTime());

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.colors.surface }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* header */}
      <View
        style={{
          paddingTop: insets.top + 4,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 8,
          paddingBottom: 6,
        }}
      >
        <Pressable onPress={() => router.back()} hitSlop={8} style={{ padding: 6 }}>
          <Ionicons name="arrow-back" size={24} color={theme.colors.text} />
        </Pressable>
        <View style={{ flex: 1 }} />
        {/* promemoria (#10): campanella per pianificare/vedere il reminder */}
        <Pressable onPress={openReminderModal} hitSlop={8} style={{ padding: 6 }}>
          <Ionicons
            name="notifications-outline"
            size={22}
            color={hasReminder ? theme.colors.accent : theme.colors.textSecondary}
          />
        </Pressable>
        <Pressable onPress={() => togglePin(note.id)} hitSlop={8} style={{ padding: 6 }}>
          <Ionicons
            name={note.pinned ? 'pin' : 'pin-outline'}
            size={22}
            color={note.pinned ? theme.colors.accent : theme.colors.textSecondary}
          />
        </Pressable>
        <Pressable
          onPress={() =>
            Alert.alert('Elimina nota', 'La nota verrà eliminata e sincronizzata su tutti i dispositivi.', [
              { text: 'Annulla', style: 'cancel' },
              {
                text: 'Elimina',
                style: 'destructive',
                onPress: () => {
                  deleteNote(note.id);
                  router.back();
                },
              },
            ])
          }
          hitSlop={8}
          style={{ padding: 6 }}
        >
          <Ionicons name="trash-outline" size={22} color={theme.colors.danger} />
        </Pressable>
        <Pressable onPress={() => setMenuOpen((v) => !v)} hitSlop={8} style={{ padding: 6 }}>
          <Ionicons name="ellipsis-vertical" size={22} color={theme.colors.text} />
        </Pressable>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}
        keyboardShouldPersistTaps="handled"
      >
        <TextInput
          value={note.title}
          onChangeText={(t) => updateNote(note.id, { title: t })}
          placeholder="Titolo"
          placeholderTextColor={theme.colors.textSecondary}
          style={{ fontSize: 26, fontWeight: '800', color: theme.colors.text, padding: 0, marginTop: 6 }}
        />
        <Text style={{ fontSize: 12, color: theme.colors.textSecondary, marginTop: 4, marginBottom: 12 }}>
          {formatDate(note.updatedAt)}
        </Text>

        {/* promemoria attivo: chip con data/ora, tap per modificarlo */}
        {hasReminder && reminderDate ? (
          <Pressable
            onPress={openReminderModal}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 }}
          >
            <Ionicons name="alarm-outline" size={14} color={theme.colors.accent} />
            <Text style={{ color: theme.colors.accent, fontSize: 13 }}>
              Promemoria: {formatDateTimeInput(reminderDate)}
            </Text>
          </Pressable>
        ) : null}

        {note.content.map((b) => (
          <BlockEditor key={b.id} noteId={note.id} block={b} registerActive={registerActive} />
        ))}

        <Pressable onPress={() => addBlock(note.id, 'text', { text: '' })} style={{ paddingVertical: 14 }}>
          <Text style={{ color: theme.colors.textSecondary, fontSize: 15 }}>+ Aggiungi blocco</Text>
        </Pressable>
      </ScrollView>

      {/* toolbar formattazione: bg card + hairline top vivent dentro EditorToolbar,
          qui solo il safe-area bottom */}
      <View style={{ paddingBottom: Math.max(insets.bottom, 8) }}>
        <EditorToolbar onAction={handleAction} />
      </View>

      {/* menu ⋮ export/share — backdrop trasparente chiude al tap fuori */}
      {menuOpen ? (
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenuOpen(false)}>
          <View
            style={{
              position: 'absolute',
              top: insets.top + 52,
              right: 8,
              minWidth: 230,
              backgroundColor: theme.colors.card,
              borderRadius: theme.radius.card,
              paddingVertical: 8,
              elevation: 8,
              overflow: 'hidden',
            }}
            onStartShouldSetResponder={() => true}
          >
            <Text style={[menuStyles.section, { color: theme.colors.textSecondary }]}>NOTA</Text>
            <MenuRow
              icon="grid-outline"
              label="Inserisci tabella"
              theme={theme}
              onPress={() => {
                setMenuOpen(false);
                addBlock(note.id, 'table', { rows: [['', ''], ['', '']] });
              }}
            />
            <MenuRow
              icon={note.locked ? 'lock-open-outline' : 'lock-closed-outline'}
              label={note.locked ? 'Sblocca nota' : 'Blocca nota'}
              theme={theme}
              onPress={toggleLock}
            />
            <View style={{ height: 1, backgroundColor: theme.colors.border, marginVertical: 6 }} />
            <Text style={[menuStyles.section, { color: theme.colors.textSecondary }]}>ESPORTA</Text>
            <MenuRow icon="document-text-outline" label="Esporta PDF" theme={theme} onPress={() => exportAs('pdf')} />
            <MenuRow icon="document-outline" label="Esporta .txt" theme={theme} onPress={() => exportAs('txt')} />
            <MenuRow icon="logo-markdown" label="Esporta .md" theme={theme} onPress={() => exportAs('md')} />
            <View style={{ height: 1, backgroundColor: theme.colors.border, marginVertical: 6 }} />
            <Text style={[menuStyles.section, { color: theme.colors.textSecondary }]}>CONDIVIDI</Text>
            <MenuRow icon="share-social-outline" label="Condividi PDF" theme={theme} onPress={() => shareAs('pdf')} />
            <MenuRow icon="share-social-outline" label="Condividi .txt" theme={theme} onPress={() => shareAs('txt')} />
            <MenuRow icon="share-social-outline" label="Condividi .md" theme={theme} onPress={() => shareAs('md')} />
            <MenuRow
              icon="brush-outline"
              label="Condividi disegno (.svg)"
              theme={theme}
              onPress={() => shareAs('svg')}
            />
          </View>
        </Pressable>
      ) : null}

      {/* modal promemoria (#10): input data-ora + salva/rimuovi */}
      <Modal visible={reminderOpen} transparent animationType="fade" onRequestClose={() => setReminderOpen(false)}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }]}
          onPress={() => setReminderOpen(false)}
        >
          <View
            onStartShouldSetResponder={() => true}
            style={{
              width: '88%',
              backgroundColor: theme.colors.card,
              borderRadius: theme.radius.card,
              borderWidth: 1,
              borderColor: theme.colors.border,
              padding: 16,
            }}
          >
            <Text style={{ fontSize: 17, fontWeight: '700', color: theme.colors.text }}>Promemoria</Text>
            <Text style={{ marginTop: 4, fontSize: 13, color: theme.colors.textSecondary }}>
              Notifica locale alla data/ora scelta (formato gg/mm/aaaa HH:mm).
            </Text>
            <TextInput
              value={reminderInput}
              onChangeText={setReminderInput}
              placeholder="gg/mm/aaaa HH:mm"
              placeholderTextColor={theme.colors.textSecondary}
              style={{
                marginTop: 12,
                borderWidth: 1,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.button,
                paddingHorizontal: 12,
                paddingVertical: 8,
                fontSize: 15,
                color: theme.colors.text,
                backgroundColor: theme.colors.inputBg,
              }}
            />
            <View style={{ flexDirection: 'row', gap: 16, marginTop: 8 }}>
              <Pressable onPress={() => setReminderInput(formatDateTimeInput(new Date(Date.now() + 3600_000)))}>
                <Text style={{ color: theme.colors.accent, fontSize: 13 }}>Tra 1 ora</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  const d = new Date();
                  d.setDate(d.getDate() + 1);
                  d.setHours(9, 0, 0, 0);
                  setReminderInput(formatDateTimeInput(d));
                }}
              >
                <Text style={{ color: theme.colors.accent, fontSize: 13 }}>Domani 9:00</Text>
              </Pressable>
            </View>
            {reminderError ? (
              <Text style={{ color: theme.colors.danger, fontSize: 13, marginTop: 8 }}>{reminderError}</Text>
            ) : null}
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 18, marginTop: 14 }}>
              {note.reminderAt ? (
                <Pressable onPress={clearReminder} hitSlop={8}>
                  <Text style={{ color: theme.colors.danger, fontSize: 15, fontWeight: '600' }}>Rimuovi</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={() => setReminderOpen(false)} hitSlop={8}>
                <Text style={{ color: theme.colors.textSecondary, fontSize: 15 }}>Annulla</Text>
              </Pressable>
              <Pressable onPress={saveReminder} hitSlop={8}>
                <Text style={{ color: theme.colors.accent, fontSize: 15, fontWeight: '600' }}>Salva</Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Modal>

      {/* setup PIN al primo "Blocca nota" (#17) */}
      <Modal visible={pinSetupOpen} transparent animationType="fade" onRequestClose={() => setPinSetupOpen(false)}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }]}
          onPress={() => setPinSetupOpen(false)}
        >
          <View
            onStartShouldSetResponder={() => true}
            style={{
              width: '88%',
              backgroundColor: theme.colors.card,
              borderRadius: theme.radius.card,
              borderWidth: 1,
              borderColor: theme.colors.border,
              padding: 16,
            }}
          >
            <Text style={{ fontSize: 17, fontWeight: '700', color: theme.colors.text }}>Imposta PIN di blocco</Text>
            <Text style={{ marginTop: 4, fontSize: 13, color: theme.colors.textSecondary }}>
              PIN di {PIN_MAX_LENGTH} cifre al massimo, usato per sbloccare le note bloccate.
            </Text>
            <TextInput
              value={pinInput}
              onChangeText={setPinInput}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={PIN_MAX_LENGTH}
              placeholder="PIN"
              placeholderTextColor={theme.colors.textSecondary}
              style={{
                marginTop: 12,
                borderWidth: 1,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.button,
                paddingHorizontal: 12,
                paddingVertical: 8,
                fontSize: 18,
                letterSpacing: 4,
                color: theme.colors.text,
                backgroundColor: theme.colors.inputBg,
              }}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 18, marginTop: 14 }}>
              <Pressable onPress={() => setPinSetupOpen(false)} hitSlop={8}>
                <Text style={{ color: theme.colors.textSecondary, fontSize: 15 }}>Annulla</Text>
              </Pressable>
              <Pressable onPress={confirmPinSetup} disabled={!isValidPin(pinInput)} hitSlop={8}>
                <Text
                  style={{
                    color: isValidPin(pinInput) ? theme.colors.accent : theme.colors.textSecondary,
                    fontSize: 15,
                    fontWeight: '600',
                  }}
                >
                  Blocca la nota
                </Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Modal>

      {/* conferma PIN per rimuovere il blocco (#17) */}
      <Modal visible={unlockConfirmOpen} animationType="fade" onRequestClose={() => setUnlockConfirmOpen(false)}>
        <LockScreen
          noteId={note.id}
          noteTitle={note.title}
          cancellable
          autoBiometric={false}
          onSuccess={() => {
            unlockNote(note.id);
            updateNote(note.id, { locked: false });
            setUnlockConfirmOpen(false);
          }}
          onCancel={() => setUnlockConfirmOpen(false)}
        />
      </Modal>
    </KeyboardAvoidingView>
  );
}

/** Riga del menu ⋮ export/share. */
function MenuRow({
  icon,
  label,
  theme,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  theme: ReturnType<typeof useTheme>;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 14,
        paddingVertical: 9,
        backgroundColor: pressed ? theme.colors.chip : 'transparent',
      })}
    >
      <Ionicons name={icon} size={18} color={theme.colors.textSecondary} />
      <Text style={{ color: theme.colors.text, fontSize: 15 }}>{label}</Text>
    </Pressable>
  );
}

const menuStyles = StyleSheet.create({
  section: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 2,
  },
});

// ---------------------------------------------------------------------------

function BlockEditor({
  noteId,
  block,
  registerActive,
}: {
  noteId: string;
  block: NoteBlock;
  registerActive: (a: ActiveBlock) => void;
}) {
  const theme = useTheme();
  const updateBlock = useNotesStore((s) => s.updateBlock);
  const removeBlock = useNotesStore((s) => s.removeBlock);
  const moveBlock = useNotesStore((s) => s.moveBlock);
  const inputRef = useRef<TextInput | null>(null);
  const sel = useRef({ start: 0, end: 0 });

  const controls = (
    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 16, marginTop: 2 }}>
      <Pressable onPress={() => moveBlock(noteId, block.id, 'up')} hitSlop={8}>
        <Ionicons name="arrow-up" size={15} color={theme.colors.textSecondary} />
      </Pressable>
      <Pressable onPress={() => moveBlock(noteId, block.id, 'down')} hitSlop={8}>
        <Ionicons name="arrow-down" size={15} color={theme.colors.textSecondary} />
      </Pressable>
      <Pressable onPress={() => removeBlock(noteId, block.id)} hitSlop={8}>
        <Ionicons name="trash-outline" size={15} color={theme.colors.danger} />
      </Pressable>
    </View>
  );

  let body: React.ReactNode = null;

  if (block.type === 'text') {
    body = (
      <TextInput
        ref={inputRef}
        multiline
        value={block.payload.text}
        placeholder="Scrivi…"
        placeholderTextColor={theme.colors.textSecondary}
        onChangeText={(t) => updateBlock(noteId, block.id, { text: t })}
        onFocus={() => registerActive({ blockId: block.id, sel, input: inputRef })}
        onSelectionChange={(e) => {
          sel.current = e.nativeEvent.selection;
        }}
        style={{
          color: theme.colors.text,
          fontSize: 16,
          padding: 0,
          minHeight: 40,
        }}
      />
    );
  } else if (block.type === 'checklist') {
    const items = block.payload.items;
    body = (
      <View>
        {items.map((item) => (
          <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 }}>
            <Pressable
              onPress={() =>
                updateBlock(
                  noteId,
                  block.id,
                  { items: items.map((i) => (i.id === item.id ? { ...i, checked: !i.checked } : i)) },
                )
              }
            >
              <Ionicons
                name={item.checked ? 'checkbox' : 'square-outline'}
                size={20}
                color={item.checked ? theme.colors.accent : theme.colors.textSecondary}
              />
            </Pressable>
            <TextInput
              style={{
                flex: 1,
                fontSize: 16,
                color: theme.colors.text,
                textDecorationLine: item.checked ? 'line-through' : 'none',
                padding: 0,
              }}
              value={item.text}
              placeholder="Elemento"
              placeholderTextColor={theme.colors.textSecondary}
              onChangeText={(t) =>
                updateBlock(
                  noteId,
                  block.id,
                  { items: items.map((i) => (i.id === item.id ? { ...i, text: t } : i)) },
                )
              }
            />
          </View>
        ))}
        <Pressable
          onPress={() => updateBlock(noteId, block.id, { items: [...items, { id: uid(), text: '', checked: false }] })}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}
        >
          <Ionicons name="add" size={16} color={theme.colors.accent} />
          <Text style={{ color: theme.colors.accent, fontSize: 14 }}>Aggiungi elemento</Text>
        </Pressable>
      </View>
    );
  } else if (block.type === 'image') {
    body = <ImageBlockView attachmentId={block.payload.attachmentId} caption={block.payload.caption} />;
  } else if (block.type === 'drawing') {
    body = <DrawingBlockView noteId={noteId} blockId={block.id} attachmentId={block.payload.attachmentId} />;
  } else if (block.type === 'math') {
    body = (
      <MathBlock
        value={block.payload}
        onChange={(v) => updateBlock(noteId, block.id, v)}
      />
    );
  } else if (block.type === 'audio') {
    body = (
      <AudioBlock
        noteId={noteId}
        blockId={block.id}
        attachmentId={block.payload.attachmentId}
        durationMs={block.payload.durationMs}
        onChange={(p) => updateBlock(noteId, block.id, p)}
      />
    );
  } else if (block.type === 'table') {
    body = (
      <TableBlock
        rows={block.payload.rows}
        onChange={(rows) => updateBlock(noteId, block.id, { rows })}
      />
    );
  }

  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: theme.colors.border, paddingVertical: 12 }}>
      {body}
      {controls}
    </View>
  );
}

/** Immagine del blocco: risolve l'uri locale dall'attachment (payload.attachmentId). */
function ImageBlockView({ attachmentId, caption }: { attachmentId: string; caption?: string }) {
  const theme = useTheme();
  const [uri, setUri] = useState<string | null>(() => getAttachmentUri(attachmentId));

  useEffect(() => {
    let alive = true;
    if (!attachmentId) {
      setUri(null);
      return;
    }
    setUri(getAttachmentUri(attachmentId));
    void ensureAttachmentUri(attachmentId).then((u) => {
      if (alive && u) setUri(u);
    });
    return () => {
      alive = false;
    };
  }, [attachmentId]);

  if (!attachmentId) {
    return <Text style={{ color: theme.colors.textSecondary, fontSize: 13 }}>Immagine in preparazione…</Text>;
  }
  if (!uri) {
    return <Text style={{ color: theme.colors.textSecondary, fontSize: 13 }}>Immagine non ancora disponibile in locale.</Text>;
  }
  return (
    <View>
      <Image source={{ uri }} style={{ width: '100%', height: 200, borderRadius: theme.radius.button }} resizeMode="cover" />
      {caption ? (
        <Text style={{ marginTop: 4, fontSize: 13, color: theme.colors.textSecondary }}>{caption}</Text>
      ) : null}
    </View>
  );
}

/** Anteprima del disegno (stroke dall'attachment) + pulsante per aprirlo full-screen. */
function DrawingBlockView({
  noteId,
  blockId,
  attachmentId,
}: {
  noteId: string;
  blockId: string;
  attachmentId: string;
}) {
  const theme = useTheme();
  const [strokes, setStrokes] = useState<Stroke[]>([]);

  useEffect(() => {
    let alive = true;
    if (!attachmentId) {
      setStrokes([]);
      return;
    }
    void loadDrawingStrokes(attachmentId).then((s) => {
      if (alive) setStrokes(s);
    });
    return () => {
      alive = false;
    };
  }, [attachmentId]);

  return (
    <View>
      <DrawingPreview strokes={strokes} theme={theme} />
      <Pressable
        onPress={() => router.push(`/draw/${noteId}?blockId=${blockId}`)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}
      >
        <Ionicons name="brush-outline" size={16} color={theme.colors.accent} />
        <Text style={{ color: theme.colors.accent, fontSize: 14 }}>Apri disegno</Text>
      </Pressable>
    </View>
  );
}

function DrawingPreview({ strokes, theme }: { strokes: Stroke[]; theme: ReturnType<typeof useTheme> }) {
  const all = strokes.flatMap((s) => s.points);
  if (!all.length) {
    return (
      <View
        style={{
          height: 80,
          borderRadius: theme.radius.button,
          borderWidth: 1,
          borderStyle: 'dashed',
          borderColor: theme.colors.border,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ color: theme.colors.textSecondary, fontSize: 13 }}>Nessun tratto — apri il disegno</Text>
      </View>
    );
  }
  const xs = all.map((p) => p.x);
  const ys = all.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = 8;
  const w = Math.max(maxX - minX, 1);
  const h = Math.max(maxY - minY, 1);
  const scale = Math.min((PREVIEW_W - pad * 2) / w, (PREVIEW_H - pad * 2) / h);
  const px = (x: number) => pad + (x - minX) * scale + ((PREVIEW_W - pad * 2) - w * scale) / 2;
  const py = (y: number) => pad + (y - minY) * scale + ((PREVIEW_H - pad * 2) - h * scale) / 2;
  return (
    <Svg width="100%" height={PREVIEW_H} viewBox={`0 0 ${PREVIEW_W} ${PREVIEW_H}`}>
      {strokes.map((s) => (
        <Polyline
          key={s.id}
          points={s.points.map((p) => `${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`).join(' ')}
          fill="none"
          stroke={s.eraser ? theme.colors.card : s.color}
          strokeWidth={s.width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </Svg>
  );
}
