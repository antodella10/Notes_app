// Schermata disegno full-screen: canvas Skia con penna (colori/spessore),
// gomma, undo e clear. id = noteId, blockId = blocco "drawing" (query param).
// Gli stroke vengono salvati come attachment JSON (payload.attachmentId del
// blocco) tramite src/lib/attachments.ts → upload al prossimo syncNow.
import { useEffect, useState } from 'react';

import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';

import { router, useLocalSearchParams } from 'expo-router';

import { Ionicons } from '@expo/vector-icons';

import { ImageFormat, Skia, useCanvasRef } from '@shopify/react-native-skia';

import { DEFAULT_GAP_MS, recognizeHybrid, type StrokePoint as HwrPoint } from '@note-app/math-engine';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../../src/theme';

import { useNotesStore } from '../../src/store/notes';

import { useSettingsStore } from '../../src/store/settings';

import { DrawCanvas } from '../../src/components/DrawCanvas';

import { loadDrawingStrokes, saveDrawingStrokes } from '../../src/lib/attachments';

import type { Stroke } from '../../src/types';

const COLORS = ['#1c1c1e', '#e03131', '#f08c00', '#2f9e44', '#1971c2', '#3b7ded', '#9c36b5', '#f783ac'];
const WIDTHS = [2, 4, 8, 14];

export default function DrawScreen() {
  const params = useLocalSearchParams<{ id: string; blockId?: string }>();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const note = useNotesStore((s) => s.notes.find((n) => n.id === params.id));
  const block = note?.content.find((b) => b.id === params.blockId);
  const updateBlock = useNotesStore((s) => s.updateBlock);
  const [color, setColor] = useState(COLORS[0]!);
  const [width, setWidth] = useState(4);
  const [eraser, setEraser] = useState(false);
  const [strokes, setStrokesState] = useState<Stroke[]>([]);
  const [busy, setBusy] = useState(false);
  // ref al canvas Skia: serve per rasterizzare gli stroke in PNG (makeImageSnapshot)
  const canvasRef = useCanvasRef();

  const attachmentId = block?.type === 'drawing' ? block.payload.attachmentId : '';

  // carica gli stroke esistenti dall'attachment del blocco
  useEffect(() => {
    let alive = true;
    if (!attachmentId) {
      setStrokesState([]);
      return;
    }
    void loadDrawingStrokes(attachmentId).then((s) => {
      if (alive) setStrokesState(s);
    });
    return () => {
      alive = false;
    };
  }, [attachmentId]);

  if (!note || !block || block.type !== 'drawing') {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.colors.surface,
        }}
      >
        <Text style={{ color: theme.colors.textSecondary }}>Blocco disegno non trovato.</Text>
        <Pressable onPress={() => router.back()} style={{ marginTop: 12 }}>
          <Text style={{ color: theme.colors.accent }}>Torna indietro</Text>
        </Pressable>
      </View>
    );
  }

  // salva gli stroke nell'attachment (e aggiorna payload.attachmentId la prima volta)
  const setStrokes = (s: Stroke[]) => {
    setStrokesState(s);
    const currentAttId = block.type === 'drawing' ? block.payload.attachmentId : null;
    void saveDrawingStrokes(note.id, block.id, currentAttId || null, s).then((attId) => {
      if (attId && attId !== currentAttId) {
        updateBlock(note.id, block.id, { attachmentId: attId });
      }
    });
  };

  /** Converte gli stroke del canvas in punti {x,y,t} per l'HWR (t sintetico: 16ms dentro lo stroke, salto > gapMs tra stroke). */
  const strokesToHwrPoints = (ss: Stroke[]): HwrPoint[] => {
    const pts: HwrPoint[] = [];
    let t = 0;
    for (const s of ss) {
      if (s.eraser) continue; // la gomma non è inchiostro
      if (pts.length > 0) t += DEFAULT_GAP_MS + 1; // penna alzata tra uno stroke e l'altro
      for (const p of s.points) {
        pts.push({ x: p.x, y: p.y, t });
        t += 16;
      }
    }
    return pts;
  };

  /** Rasterizza il canvas Skia in PNG base64 data URI (sfondo bianco, per il modello vision). */
  const snapshotPngDataUri = (): string | null => {
    try {
      const snap = canvasRef.current?.makeImageSnapshot();
      if (!snap) return null;
      const surface = Skia.Surface.MakeOffscreen(snap.width(), snap.height());
      if (surface) {
        const c = surface.getCanvas();
        c.clear(Skia.Color('#ffffff'));
        c.drawImage(snap, 0, 0);
        const img = surface.makeImageSnapshot();
        const b64 = img.encodeToBase64(ImageFormat.PNG, 92);
        return b64 ? `data:image/png;base64,${b64}` : null;
      }
      const b64 = snap.encodeToBase64(ImageFormat.PNG, 92);
      return b64 ? `data:image/png;base64,${b64}` : null;
    } catch {
      return null;
    }
  };

  /** Riconosce la formula disegnata (server → on-device → euristica) e crea un blocco math nella nota. */
  const recognizeFormula = async () => {
    if (!strokes.length) {
      Alert.alert('Nessun tratto', 'Disegna una formula prima di riconoscere.');
      return;
    }
    setBusy(true);
    try {
      const imagePngBase64 = snapshotPngDataUri() ?? undefined;
      const api = useSettingsStore.getState().getApi();
      const res = await recognizeHybrid(strokesToHwrPoints(strokes), { api, imagePngBase64 });
      if (!res.latex.trim()) {
        Alert.alert('Nessuna formula', 'Non sono riuscito a riconoscere una formula nei tratti disegnati.');
        return;
      }
      const sourceLabel =
        res.source === 'server' ? 'Workers AI (server)' : res.source === 'device' ? 'modello on-device' : 'euristica locale';
      // inserisce un nuovo blocco math nella nota con il LaTeX riconosciuto
      useNotesStore.getState().addBlock(note.id, 'math', { latex: res.latex, hwrSource: res.source });
      Alert.alert('Formula riconosciuta', `${res.latex}\n\nFonte: ${sourceLabel}`, [
        { text: 'Vai alla nota', onPress: () => router.back() },
        { text: 'Resta qui', style: 'cancel' },
      ]);
    } catch (e) {
      Alert.alert('Riconoscimento non riuscito', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const undo = () => setStrokes(strokes.slice(0, -1));
  const clear = () =>
    Alert.alert('Cancella tutto', 'Tutti i tratti verranno rimossi.', [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Cancella', style: 'destructive', onPress: () => setStrokes([]) },
    ]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.surface }}>
      {/* canvas full-bleed */}
      <View style={{ flex: 1, backgroundColor: theme.colors.surface }}>
        <DrawCanvas
          strokes={strokes}
          onChange={setStrokes}
          color={color}
          strokeWidth={width}
          eraser={eraser}
          canvasRef={canvasRef}
        />
      </View>

      {/* overlay top bar */}
      <View
        style={{
          position: 'absolute',
          top: insets.top,
          left: 0,
          right: 0,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 8,
          paddingVertical: 6,
          backgroundColor: theme.colors.surface,
        }}
      >
        <Pressable onPress={() => router.back()} hitSlop={8} style={{ padding: 6 }}>
          <Ionicons name="arrow-back" size={24} color={theme.colors.text} />
        </Pressable>
        <View style={{ flex: 1 }} />
        <Pressable onPress={undo} disabled={!strokes.length} hitSlop={8} style={{ padding: 6 }}>
          <Ionicons
            name="arrow-undo-outline"
            size={22}
            color={strokes.length ? theme.colors.text : theme.colors.border}
          />
        </Pressable>
        <Pressable onPress={clear} disabled={!strokes.length} hitSlop={8} style={{ padding: 6 }}>
          <Ionicons
            name="trash-outline"
            size={20}
            color={strokes.length ? theme.colors.danger : theme.colors.border}
          />
        </Pressable>
        <Pressable
          onPress={() => void recognizeFormula()}
          disabled={busy || !strokes.length}
          hitSlop={8}
          style={{ padding: 6 }}
        >
          {busy ? (
            <ActivityIndicator size="small" color={theme.colors.accent} />
          ) : (
            <Text
              style={{
                fontSize: 15,
                fontWeight: '700',
                color: strokes.length ? theme.colors.accent : theme.colors.border,
              }}
            >
              ƒx
            </Text>
          )}
        </Pressable>
        <Pressable onPress={() => router.back()} hitSlop={8} style={{ padding: 6 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: theme.colors.accent }}>Fatto</Text>
        </Pressable>
      </View>

      {/* toolbar strumenti */}
      <View
        style={{
          backgroundColor: theme.colors.toolbarBg,
          borderTopWidth: 1,
          borderTopColor: theme.colors.border,
          paddingTop: 10,
          paddingBottom: Math.max(insets.bottom, 10),
          paddingHorizontal: 12,
        }}
      >
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {COLORS.map((c) => (
            <Pressable
              key={c}
              onPress={() => {
                setColor(c);
                setEraser(false);
              }}
              style={{
                width: 30,
                height: 30,
                borderRadius: 15,
                backgroundColor: c,
                borderWidth: color === c && !eraser ? 3 : 0,
                borderColor: theme.colors.accent,
              }}
            />
          ))}
          <View style={{ width: 1, height: 26, backgroundColor: theme.colors.border, marginHorizontal: 4 }} />
          {WIDTHS.map((w) => (
            <Pressable
              key={w}
              onPress={() => {
                setWidth(w);
                setEraser(false);
              }}
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: width === w && !eraser ? theme.colors.chip : 'transparent',
              }}
            >
              <View
                style={{
                  width: Math.max(w + 4, 8),
                  height: Math.max(w + 4, 8),
                  borderRadius: 16,
                  backgroundColor: theme.colors.text,
                }}
              />
            </Pressable>
          ))}
          <Pressable
            onPress={() => setEraser((e) => !e)}
            style={{
              width: 36,
              height: 32,
              borderRadius: 10,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: eraser ? theme.colors.chip : 'transparent',
            }}
          >
            <Ionicons name="backspace" size={21} color={eraser ? theme.colors.accent : theme.colors.text} />
          </Pressable>
        </ScrollView>
      </View>
    </View>
  );
}
