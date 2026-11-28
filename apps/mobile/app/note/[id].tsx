// Editor nota: titolo, blocchi di Note.content (text/checklist/image/drawing/math
// — payload di @note-app/shared) e toolbar di formattazione in basso.
// Immagini e disegni sono attachment locali (vedi src/lib/attachments.ts).
import { useEffect, useRef, useState } from 'react';

import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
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

import { ensureAttachmentUri, getAttachmentUri, loadDrawingStrokes, registerImageAsset } from '../../src/lib/attachments';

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

  if (!note) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.colors.background,
        }}
      >
        <Text style={{ color: theme.colors.textSecondary }}>Nota non trovata.</Text>
        <Pressable onPress={() => router.back()} style={{ marginTop: 12 }}>
          <Text style={{ color: theme.colors.accent }}>Torna indietro</Text>
        </Pressable>
      </View>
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

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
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
        <Pressable onPress={() => togglePin(note.id)} hitSlop={8} style={{ padding: 6 }}>
          <Ionicons
            name={note.pinned ? 'pin' : 'pin-outline'}
            size={20}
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
          <Ionicons name="trash-outline" size={20} color={theme.colors.danger} />
        </Pressable>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 24 }}
        keyboardShouldPersistTaps="handled"
      >
        <TextInput
          value={note.title}
          onChangeText={(t) => updateNote(note.id, { title: t })}
          placeholder="Titolo"
          placeholderTextColor={theme.colors.textSecondary}
          style={{ fontSize: 26, fontWeight: '800', color: theme.colors.text, padding: 0 }}
        />
        <Text style={{ fontSize: 12, color: theme.colors.textSecondary, marginTop: 4, marginBottom: 10 }}>
          {formatDate(note.updatedAt)}
        </Text>

        {note.content.map((b) => (
          <BlockEditor key={b.id} noteId={note.id} block={b} registerActive={registerActive} />
        ))}

        <Pressable onPress={() => addBlock(note.id, 'text', { text: '' })} style={{ paddingVertical: 14 }}>
          <Text style={{ color: theme.colors.textSecondary, fontSize: 15 }}>+ Aggiungi blocco</Text>
        </Pressable>
      </ScrollView>

      {/* toolbar formattazione */}
      <View
        style={{
          borderTopWidth: 1,
          borderTopColor: theme.colors.border,
          backgroundColor: theme.colors.toolbarBg,
          paddingBottom: Math.max(insets.bottom, 8),
        }}
      >
        <EditorToolbar onAction={handleAction} />
      </View>
    </KeyboardAvoidingView>
  );
}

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
  }

  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: theme.colors.border, paddingVertical: 10 }}>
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
      <Image source={{ uri }} style={{ width: '100%', height: 200, borderRadius: 10 }} resizeMode="cover" />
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
          borderRadius: 10,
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
