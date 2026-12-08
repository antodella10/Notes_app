// Impostazioni: tema chiaro/scuro/sistema, login/register e sync sul backend
// Cloudflare (Worker + D1 + R2), info app.
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Constants from 'expo-constants';

import { useTheme, type ThemeMode } from '../../src/theme';
import { useSettingsStore } from '../../src/store/settings';
import { useNotesStore } from '../../src/store/notes';
import { formatDate } from '../../src/lib/utils';

const MODES: { mode: ThemeMode; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { mode: 'system', label: 'Sistema', icon: 'phone-portrait-outline' },
  { mode: 'light', label: 'Chiaro', icon: 'sunny-outline' },
  { mode: 'dark', label: 'Scuro', icon: 'moon-outline' },
];

export default function SettingsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const themeMode = useSettingsStore((s) => s.themeMode);
  const setThemeMode = useSettingsStore((s) => s.setThemeMode);
  const apiBaseUrl = useSettingsStore((s) => s.apiBaseUrl);
  const setApiBaseUrl = useSettingsStore((s) => s.setApiBaseUrl);
  const user = useSettingsStore((s) => s.user);
  const login = useSettingsStore((s) => s.login);
  const register = useSettingsStore((s) => s.register);
  const logout = useSettingsStore((s) => s.logout);
  const lastSyncAt = useSettingsStore((s) => s.lastSyncAt);
  const syncing = useNotesStore((s) => s.syncing);
  const syncError = useNotesStore((s) => s.syncError);
  const sync = useNotesStore((s) => s.sync);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const doAuth = async (kind: 'login' | 'register') => {
    setBusy(true);
    setError(null);
    try {
      if (kind === 'login') await login(email, password);
      else await register(email, password);
      await sync();
    } catch (e) {
      const err = e as { message?: string };
      setError(err?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const card = {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 16,
  } as const;

  const iconChip = {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: theme.colors.chip,
    alignItems: 'center',
    justifyContent: 'center',
  } as const;

  const sectionTitle = (t: string) => (
    <Text
      style={{
        marginHorizontal: 18,
        marginBottom: 8,
        marginTop: 8,
        fontSize: 13,
        fontWeight: '600',
        color: theme.colors.textSecondary,
      }}
    >
      {t}
    </Text>
  );

  const inputStyle = {
    backgroundColor: theme.colors.inputBg,
    borderRadius: theme.radius.button,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: theme.colors.text,
    marginBottom: 10,
  } as const;

  const primaryBtn = (label: string, onPress: () => void) => (
    <Pressable
      onPress={onPress}
      disabled={busy}
      style={{
        backgroundColor: theme.colors.accent,
        borderRadius: theme.radius.pill,
        paddingVertical: 11,
        alignItems: 'center',
        opacity: busy ? 0.6 : 1,
        marginTop: 4,
      }}
    >
      {busy ? (
        <ActivityIndicator color={theme.colors.fabText} />
      ) : (
        <Text style={{ color: theme.colors.fabText, fontWeight: '700', fontSize: 15 }}>{label}</Text>
      )}
    </Pressable>
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: insets.bottom + 24 }}
    >
      <Text style={{ fontSize: 26, fontWeight: '800', color: theme.colors.text, paddingHorizontal: 16, paddingBottom: 10 }}>
        Impostazioni
      </Text>

      {sectionTitle('Aspetto')}
      <View style={card}>
        {MODES.map((m, i) => (
          <View key={m.mode}>
            {i > 0 ? (
              <View style={{ height: 1, backgroundColor: theme.colors.border, marginVertical: 4 }} />
            ) : null}
            <Pressable
              onPress={() => setThemeMode(m.mode)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }}
            >
              <View style={iconChip}>
                <Ionicons name={m.icon} size={16} color={theme.colors.accent} />
              </View>
              <Text style={{ flex: 1, fontSize: 16, color: theme.colors.text }}>{m.label}</Text>
              {themeMode === m.mode ? (
                <Ionicons name="checkmark" size={20} color={theme.colors.accent} />
              ) : null}
            </Pressable>
          </View>
        ))}
      </View>

      {sectionTitle('Sync Cloudflare')}
      <View style={card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 }}>
          <View style={iconChip}>
            <Ionicons name="link-outline" size={16} color={theme.colors.accent} />
          </View>
          <Text style={{ flex: 1, fontSize: 16, color: theme.colors.text }}>Sync Cloudflare</Text>
        </View>
        <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginBottom: 6 }}>
          URL del Worker (REST API, D1 + R2)
        </Text>
        <TextInput
          value={apiBaseUrl}
          onChangeText={setApiBaseUrl}
          placeholder="https://<worker>.workers.dev"
          placeholderTextColor={theme.colors.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
          style={inputStyle}
        />
        {user ? (
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 }}>
              <View style={iconChip}>
                <Ionicons name="person-outline" size={16} color={theme.colors.accent} />
              </View>
              <Text style={{ fontSize: 16, color: theme.colors.text, flex: 1 }}>{user.email}</Text>
            </View>
            {primaryBtn(syncing ? 'Sincronizzazione…' : 'Sincronizza ora', () => void sync())}
            <Pressable onPress={logout} style={{ marginTop: 10, alignItems: 'center', paddingVertical: 6 }}>
              <Text style={{ color: theme.colors.danger, fontSize: 14 }}>Esci dall'account</Text>
            </Pressable>
          </View>
        ) : (
          <View>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="Email"
              placeholderTextColor={theme.colors.textSecondary}
              autoCapitalize="none"
              keyboardType="email-address"
              style={inputStyle}
            />
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="Password"
              placeholderTextColor={theme.colors.textSecondary}
              secureTextEntry
              style={inputStyle}
            />
            {primaryBtn('Accedi', () => void doAuth('login'))}
            <View style={{ height: 8 }} />
            {primaryBtn('Registrati', () => void doAuth('register'))}
          </View>
        )}
        {error ? <Text style={{ color: theme.colors.danger, fontSize: 13, marginTop: 8 }}>{error}</Text> : null}
        {syncError ? <Text style={{ color: theme.colors.danger, fontSize: 13, marginTop: 8 }}>{syncError}</Text> : null}
        {lastSyncAt ? (
          <Text style={{ color: theme.colors.textSecondary, fontSize: 12, marginTop: 10 }}>
            Ultima sincronizzazione: {formatDate(lastSyncAt)} ({new Date(lastSyncAt).toLocaleDateString()})
          </Text>
        ) : null}
      </View>

      {sectionTitle('Informazioni')}
      <View style={card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={iconChip}>
            <Ionicons name="information-circle-outline" size={16} color={theme.colors.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: theme.colors.text }}>Math Notes</Text>
            <Text style={{ fontSize: 12, color: theme.colors.textSecondary, marginTop: 2 }}>
              Versione {Constants.expoConfig?.version ?? '1.0.0'} · com.antodella10.noteapp
            </Text>
          </View>
        </View>
        <View style={{ height: 1, backgroundColor: theme.colors.border, marginVertical: 10 }} />
        <Text style={{ fontSize: 14, color: theme.colors.textSecondary }}>
          Note stile Samsung Notes con motore matematico integrato (CAS, grafici 2D, blocchi math e disegno a mano libera).
        </Text>
      </View>
    </ScrollView>
  );
}
