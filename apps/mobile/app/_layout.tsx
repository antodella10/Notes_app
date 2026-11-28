import 'react-native-gesture-handler';
import { useEffect } from 'react';
import { useColorScheme, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { resolveTheme, ThemeContext } from '../src/theme';
import { useSettingsStore } from '../src/store/settings';
import { useNotesStore } from '../src/store/notes';

export default function RootLayout() {
  const themeMode = useSettingsStore((s) => s.themeMode);
  const system = useColorScheme();
  const theme = resolveTheme(themeMode, system);

  useEffect(() => {
    // carica note/cartelle/impostazioni da SQLite all'avvio
    void useNotesStore.getState().hydrate();
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeContext.Provider value={theme}>
          <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: theme.colors.background },
              }}
            >
              <Stack.Screen name="(tabs)" />
              <Stack.Screen
                name="note/[id]"
                options={{ animation: 'slide_from_right' }}
              />
              <Stack.Screen
                name="draw/[id]"
                options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }}
              />
            </Stack>
            <StatusBar style={theme.dark ? 'light' : 'dark'} />
          </View>
        </ThemeContext.Provider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
