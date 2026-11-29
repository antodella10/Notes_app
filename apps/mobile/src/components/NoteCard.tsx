// Card nota della home: variante lista (titolo/preview/data/pin) e variante
// griglia (thumbnail dal primo blocco image/drawing, altrimenti l'iniziale del
// titolo). In multi-selezione mostra il checkbox (stato `selected`).
import { Image, Pressable, View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import type { Note } from '../types';
import { formatDate, previewOf } from '../lib/utils';
import { getAttachmentUri } from '../lib/attachments';
import type { ViewMode } from '../store/notes';
import { RichText } from './RichText';

interface Props {
  note: Note;
  /** vista lista (default) o griglia 2 colonne */
  view?: ViewMode;
  /** true se la nota è selezionata in multi-selezione */
  selected?: boolean;
  /** true se la home è in modalità selezione (mostra il checkbox) */
  selecting?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}

/** URI locale del primo blocco immagine con allegato disponibile, null altrimenti. */
function firstImageUri(note: Note): string | null {
  for (const b of note.content) {
    if (b.type === 'image' && b.payload.attachmentId) {
      const uri = getAttachmentUri(b.payload.attachmentId);
      if (uri) return uri;
    }
  }
  return null;
}

function hasDrawing(note: Note): boolean {
  return note.content.some((b) => b.type === 'drawing');
}

function CheckCircle({ selected }: { selected: boolean }) {
  const theme = useTheme();
  return (
    <View
      style={{
        width: 22,
        height: 22,
        borderRadius: 11,
        borderWidth: 2,
        borderColor: selected ? theme.colors.accent : theme.colors.textSecondary,
        backgroundColor: selected ? theme.colors.accent : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {selected ? <Ionicons name="checkmark" size={16} color={theme.colors.fabText} /> : null}
    </View>
  );
}

/** Thumbnail della vista griglia: immagine del primo blocco image, poi brush per
 *  i disegni, altrimenti l'iniziale del titolo. */
function Thumb({ note }: { note: Note }) {
  const theme = useTheme();
  const uri = firstImageUri(note);
  if (uri) {
    return <Image source={{ uri }} style={{ flex: 1, width: '100%', resizeMode: 'cover' }} />;
  }
  if (hasDrawing(note)) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.chip }}>
        <Ionicons name="brush" size={40} color={theme.colors.accent} />
      </View>
    );
  }
  const initial = (note.title.trim() || note.plainText.trim()).charAt(0).toUpperCase();
  if (initial) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.chip }}>
        <Text style={{ fontSize: 44, fontWeight: '800', color: theme.colors.accent }}>{initial}</Text>
      </View>
    );
  }
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.chip }}>
      <Ionicons name="document-text-outline" size={40} color={theme.colors.textSecondary} />
    </View>
  );
}

export function NoteCard({ note, view = 'list', selected = false, selecting = false, onPress, onLongPress }: Props) {
  const theme = useTheme();
  const preview = previewOf(note);
  const title = note.title.trim() || 'Nota senza titolo';

  const cardStyle = {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    opacity: 1,
    shadowColor: '#000' as const,
    shadowOpacity: theme.dark ? 0 : 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 } as const,
    elevation: theme.dark ? 0 : 2,
  };

  if (view === 'grid') {
    return (
      <Pressable
        onPress={onPress}
        onLongPress={onLongPress}
        style={({ pressed }) => ({
          ...cardStyle,
          opacity: pressed ? 0.85 : 1,
          overflow: 'hidden' as const,
          borderWidth: selected ? 2 : 0,
          borderColor: theme.colors.accent,
        })}
      >
        <View style={{ aspectRatio: 4 / 3 }}>
          <Thumb note={note} />
          {selecting ? (
            <View style={{ position: 'absolute', top: 8, left: 8 }}>
              <CheckCircle selected={selected} />
            </View>
          ) : null}
        </View>
        <View style={{ padding: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text numberOfLines={2} style={{ flex: 1, fontSize: 14, fontWeight: '700', color: theme.colors.text }}>
              {title}
            </Text>
            {note.pinned ? <Ionicons name="pin" size={12} color={theme.colors.accent} style={{ marginLeft: 4 }} /> : null}
          </View>
          <Text style={{ marginTop: 4, fontSize: 11, color: theme.colors.textSecondary }}>
            {formatDate(note.updatedAt)}
          </Text>
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => ({
        ...cardStyle,
        padding: 14,
        marginHorizontal: 16,
        marginVertical: 6,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: selecting ? 'flex-start' : 'center' }}>
        {selecting ? (
          <View style={{ marginRight: 12, marginTop: 2 }}>
            <CheckCircle selected={selected} />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text
              numberOfLines={1}
              style={{ flex: 1, fontSize: 16, fontWeight: '700', color: theme.colors.text }}
            >
              {title}
            </Text>
            {note.pinned ? (
              <Ionicons name="pin" size={14} color={theme.colors.accent} style={{ marginLeft: 8 }} />
            ) : null}
          </View>
          {preview ? (
            <RichText
              text={preview}
              numberOfLines={2}
              style={{ marginTop: 4, color: theme.colors.textSecondary }}
            />
          ) : null}
          <Text style={{ marginTop: 8, fontSize: 12, color: theme.colors.textSecondary }}>
            {formatDate(note.updatedAt)}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}
