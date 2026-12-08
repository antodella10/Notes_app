import { Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';

export type ToolbarAction =
  | 'bold'
  | 'italic'
  | 'list'
  | 'checklist'
  | 'image'
  | 'draw'
  | 'math'
  | 'audio';

interface ButtonDef {
  action: ToolbarAction;
  icon?: keyof typeof Ionicons.glyphMap;
  label?: string;
  labelStyle?: object;
}

const BUTTONS: ButtonDef[] = [
  { action: 'bold', label: 'B', labelStyle: { fontWeight: '800' } },
  { action: 'italic', label: 'I', labelStyle: { fontStyle: 'italic', fontFamily: 'serif', fontWeight: '700' } },
  { action: 'list', icon: 'list' },
  { action: 'checklist', icon: 'checkbox-outline' },
  { action: 'image', icon: 'image-outline' },
  { action: 'draw', icon: 'brush-outline' },
  { action: 'math', label: 'ƒx', labelStyle: { fontWeight: '700', fontStyle: 'italic' } },
  { action: 'audio', icon: 'mic-outline' },
];

interface Props {
  onAction: (a: ToolbarAction) => void;
}

export function EditorToolbar({ onAction }: Props) {
  const theme = useTheme();
  return (
    <View
      style={{
        backgroundColor: theme.colors.card,
        borderTopWidth: 1,
        borderTopColor: theme.colors.border,
      }}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          paddingHorizontal: 16,
          paddingVertical: 4,
          minHeight: 52,
        }}
      >
        {BUTTONS.map((b) => (
          <Pressable
            key={b.action}
            onPress={() => onAction(b.action)}
            accessibilityLabel={b.action}
            style={({ pressed }) => ({
              width: 44,
              height: 44,
              borderRadius: theme.radius.button,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: pressed ? theme.colors.chip : 'transparent',
            })}
          >
            {b.icon ? (
              <Ionicons name={b.icon} size={26} color={theme.colors.textSecondary} />
            ) : (
              <Text style={[{ fontSize: 20, color: theme.colors.textSecondary }, b.labelStyle]}>{b.label}</Text>
            )}
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
