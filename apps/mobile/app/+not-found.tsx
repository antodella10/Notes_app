import { Link } from 'expo-router';
import { Text, View } from 'react-native';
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
      }}
    >
      <Text style={{ fontSize: 18, fontWeight: '700', color: theme.colors.text }}>Schermata non trovata</Text>
      <Link href="/" style={{ marginTop: 12 }}>
        <Text style={{ color: theme.colors.accent }}>Torna alla home</Text>
      </Link>
    </View>
  );
}
