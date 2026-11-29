// Blocco audio / voice memo (PARITY-BACKLOG #14): registrazione con expo-av
// (Audio.Recording), salvataggio come attachment locale (kind 'audio') e
// riproduzione con play/pause, durata e barra di avanzamento.
// Se payload.attachmentId è vuoto mostra il pulsante "Registra audio".
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Audio } from 'expo-av';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../theme';

import { ensureAttachmentUri, registerLocalAttachment } from '../lib/attachments';

import type { AttachmentKind } from '@note-app/shared';

// AttachmentKind in @note-app/shared è ancora 'image' | 'drawing': il kind
// 'audio' arriva dal batch dei tipi condivisi; finché non è allargato si
// registra con un cast (il valore stringa passa comunque nel DB e nel sync).
const AUDIO_KIND = 'audio' as unknown as AttachmentKind;

export interface AudioBlockPayloadValue {
  attachmentId: string;
  durationMs?: number;
}

interface AudioBlockProps {
  noteId: string;
  blockId: string;
  attachmentId: string;
  durationMs?: number;
  onChange: (payload: AudioBlockPayloadValue) => void;
}

/** mm:ss da millisecondi. */
function fmtMs(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function AudioBlock({ noteId, blockId, attachmentId, durationMs, onChange }: AudioBlockProps) {
  const theme = useTheme();
  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recRef = useRef<Audio.Recording | null>(null);
  const startedAtRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // cleanup: ferma registrazione e timer se il blocco viene smontato a metà
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      const rec = recRef.current;
      if (rec) {
        void rec.stopAndUnloadAsync().catch(() => {});
      }
    };
  }, []);

  const startRecording = async () => {
    setError(null);
    try {
      const perm = await Audio.requestPermissionsAsync();
      if (!perm.granted) {
        setError("Permesso microfono negato: abilita l'accesso nelle impostazioni.");
        return;
      }
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const { recording: rec } = await Audio.Recording.createAsync(
        Audio.RecordingOptionsPresets.HIGH_QUALITY,
      );
      recRef.current = rec;
      startedAtRef.current = Date.now();
      setElapsedMs(0);
      setRecording(rec);
      timerRef.current = setInterval(() => {
        setElapsedMs(Date.now() - startedAtRef.current);
      }, 200);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const stopRecording = async () => {
    const rec = recRef.current;
    if (!rec) return;
    recRef.current = null;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(null);
    setSaving(true);
    let uri: string | null = null;
    let duration = elapsedMs;
    try {
      const status = await rec.stopAndUnloadAsync();
      if (status.isDoneRecording) duration = status.durationMillis ?? elapsedMs;
      uri = rec.getURI();
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false });
      if (!uri) throw new Error('Registrazione vuota');
      const meta = await registerLocalAttachment({
        noteId,
        blockId,
        kind: AUDIO_KIND,
        fileName: `audio-${Date.now()}.m4a`,
        mimeType: 'audio/mp4',
        uri,
      });
      onChange({ attachmentId: meta.id, durationMs: Math.max(0, Math.round(duration)) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
      setElapsedMs(0);
    }
  };

  // ------- registrazione in corso -------
  if (recording) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: theme.colors.danger,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons name="mic" size={20} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: theme.colors.text, fontSize: 15, fontWeight: '600' }}>
            Registrazione… {fmtMs(elapsedMs)}
          </Text>
          <Pressable onPress={() => void stopRecording()} style={{ marginTop: 4 }}>
            <Text style={{ color: theme.colors.danger, fontSize: 14 }}>Stop e salva</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // ------- nessun audio: pulsante registra -------
  if (!attachmentId) {
    return (
      <View>
        <Pressable
          onPress={() => void startRecording()}
          disabled={saving}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            alignSelf: 'flex-start',
            paddingVertical: 8,
            paddingHorizontal: 14,
            borderRadius: theme.radius.button,
            backgroundColor: pressed ? theme.colors.chip : theme.colors.card,
            borderWidth: 1,
            borderColor: theme.colors.border,
            opacity: saving ? 0.6 : 1,
          })}
        >
          <Ionicons name="mic-outline" size={18} color={theme.colors.accent} />
          <Text style={{ color: theme.colors.accent, fontSize: 14, fontWeight: '600' }}>
            {saving ? 'Salvataggio…' : 'Registra audio'}
          </Text>
        </Pressable>
        {error ? (
          <Text style={{ marginTop: 6, fontSize: 12, color: theme.colors.danger }}>{error}</Text>
        ) : null}
      </View>
    );
  }

  // ------- audio registrato: player -------
  return (
    <View>
      <AudioPlayer attachmentId={attachmentId} durationMs={durationMs} />
      {error ? (
        <Text style={{ marginTop: 6, fontSize: 12, color: theme.colors.danger }}>{error}</Text>
      ) : null}
    </View>
  );
}

/** Player: risolve l'uri dall'attachment e gestisce play/pause con avanzamento. */
function AudioPlayer({ attachmentId, durationMs }: { attachmentId: string; durationMs?: number }) {
  const theme = useTheme();
  const [sound, setSound] = useState<Audio.Sound | null>(null);
  const [playing, setPlaying] = useState(false);
  const [posMs, setPosMs] = useState(0);
  const [durMs, setDurMs] = useState(durationMs ?? 0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let created: Audio.Sound | null = null;
    void (async () => {
      const uri = await ensureAttachmentUri(attachmentId);
      if (!alive) return;
      if (!uri) {
        setError('Audio non ancora disponibile in locale.');
        setLoading(false);
        return;
      }
      try {
        const res = await Audio.Sound.createAsync({ uri }, { shouldPlay: false }, (st) => {
          if (!alive) return;
          if (st.isLoaded) {
            setPlaying(st.isPlaying);
            setPosMs(st.positionMillis);
            if (st.durationMillis && st.durationMillis > 0) setDurMs(st.durationMillis);
          }
        });
        created = res.sound;
        if (alive) {
          setSound(res.sound);
          setLoading(false);
        } else {
          void res.sound.unloadAsync();
        }
      } catch {
        if (alive) {
          setError('Impossibile riprodurre l\'audio.');
          setLoading(false);
        }
      }
    })();
    return () => {
      alive = false;
      void created?.unloadAsync().catch(() => {});
    };
  }, [attachmentId]);

  const toggle = async () => {
    if (!sound) return;
    try {
      if (playing) {
        await sound.pauseAsync();
      } else {
        await sound.playAsync();
      }
    } catch {
      setError('Riproduzione non riuscita.');
    }
  };

  const progress = durMs > 0 ? Math.min(1, posMs / durMs) : 0;

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        borderRadius: theme.radius.card,
        backgroundColor: theme.colors.card,
        borderWidth: 1,
        borderColor: theme.colors.border,
      }}
    >
      <Pressable onPress={() => void toggle()} disabled={loading || !!error} hitSlop={6}>
        <Ionicons
          name={playing ? 'pause' : 'play'}
          size={26}
          color={loading || error ? theme.colors.textSecondary : theme.colors.accent}
        />
      </Pressable>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="mic-outline" size={14} color={theme.colors.textSecondary} />
          <Text style={{ color: theme.colors.text, fontSize: 13 }}>
            {loading ? 'Caricamento…' : `${fmtMs(posMs)} / ${fmtMs(durMs)}`}
          </Text>
        </View>
        {/* barra di avanzamento */}
        <View
          style={{
            height: 4,
            borderRadius: 2,
            backgroundColor: theme.colors.border,
            marginTop: 8,
            overflow: 'hidden',
          }}
        >
          <View
            style={{
              height: 4,
              width: `${progress * 100}%`,
              backgroundColor: theme.colors.accent,
            }}
          />
        </View>
        {error ? (
          <Text style={{ marginTop: 6, fontSize: 12, color: theme.colors.danger }}>{error}</Text>
        ) : null}
      </View>
    </View>
  );
}
