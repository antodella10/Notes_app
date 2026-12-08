import { Link } from 'expo-router';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../src/theme';

export default function NotFoundScreen() {
  const theme = useTheme();
  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: theme.colors.background,
        paddingHorizontal: 16,
      }}
    >
      <Ionicons name="document-text-outline" size={48} color={theme.colors.textSecondary} />
      <Text style={{ marginTop: 12, fontSize: 20, fontWeight: '700', color: theme.colors.text }}>
        Schermata non trovata
      </Text>
      <Link href="/" style={{ marginTop: 12 }}>
        <Text style={{ fontSize: 16, fontWeight: '600', color: theme.colors.accent }}>Torna alla home</Text>
      </Link>
    </View>
  );
}
