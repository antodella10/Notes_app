import { Pressable, View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import type { Note } from '../types';
import { formatDate, previewOf } from '../lib/utils';
import { RichText } from './RichText';

interface Props {
  note: Note;
  onPress: () => void;
  onLongPress?: () => void;
}

export function NoteCard({ note, onPress, onLongPress }: Props) {
  const theme = useTheme();
  const preview = previewOf(note);
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => ({
        backgroundColor: theme.colors.card,
        borderRadius: theme.radius.card,
        padding: 14,
        marginHorizontal: 16,
        marginVertical: 6,
        opacity: pressed ? 0.85 : 1,
        shadowColor: '#000',
        shadowOpacity: theme.dark ? 0 : 0.06,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 2 },
        elevation: theme.dark ? 0 : 2,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text
          numberOfLines={1}
          style={{ flex: 1, fontSize: 16, fontWeight: '700', color: theme.colors.text }}
        >
          {note.title.trim() || 'Nota senza titolo'}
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
    </Pressable>
  );
}
