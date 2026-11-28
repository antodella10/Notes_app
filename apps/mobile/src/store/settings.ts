// Store impostazioni: tema, endpoint del worker Cloudflare, sessione auth (JWT)
// e lastSync. Persistenza nella tabella `meta` del DB locale di @note-app/shared
// (chiavi: themeMode, apiBaseUrl, authToken, user; lastSync via getLastSync/setLastSync).
// Il client API è createApiClient() di @note-app/shared.
import { create } from 'zustand';

import Constants from 'expo-constants';

import { createApiClient, getLastSync, getMeta, setLastSync, setMeta, setUserId } from '@note-app/shared';

import type { ApiClient, User } from '@note-app/shared';

import { ensureDb } from '../lib/db';

import type { ThemeMode } from '../theme';

export type { ThemeMode };

const DEFAULT_API_BASE_URL =
  (Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined)?.apiBaseUrl ?? '';

export interface SettingsState {
  ready: boolean;
  themeMode: ThemeMode;
  apiBaseUrl: string;
  authToken: string | null;
  user: User | null;
  lastSyncAt: string | null;

  setThemeMode: (m: ThemeMode) => void;
  setApiBaseUrl: (u: string) => void;
  setLastSyncAt: (t: string | null) => void;
  /** Legge le impostazioni persistite in meta (chiamato da notes.hydrate dopo ensureDb). */
  loadFromDb: () => void;
  /** Client API configurato con baseUrl + token + onUnauthorized → logout. */
  getApi: () => ApiClient;

  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

function persistAuth(token: string | null, user: User | null): void {
  try {
    setMeta('authToken', token ?? '');
    setMeta('user', user ? JSON.stringify(user) : '');
    setUserId(user ? user.id : null);
  } catch {
    // DB non ancora inizializzato: best effort
  }
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  ready: false,
  themeMode: 'system',
  apiBaseUrl: DEFAULT_API_BASE_URL,
  authToken: null,
  user: null,
  lastSyncAt: null,

  setThemeMode: (m) => {
    set({ themeMode: m });
    try {
      setMeta('themeMode', m);
    } catch {
      // best effort
    }
  },

  setApiBaseUrl: (u) => {
    const v = u.trim();
    set({ apiBaseUrl: v });
    try {
      setMeta('apiBaseUrl', v);
    } catch {
      // best effort
    }
  },

  setLastSyncAt: (t) => {
    set({ lastSyncAt: t });
    try {
      if (t) setLastSync(t);
    } catch {
      // best effort
    }
  },

  loadFromDb: () => {
    ensureDb();
    const themeMode = getMeta('themeMode');
    const apiBaseUrl = getMeta('apiBaseUrl');
    const authToken = getMeta('authToken');
    const userRaw = getMeta('user');
    let user: User | null = null;
    if (userRaw) {
      try {
        user = JSON.parse(userRaw) as User;
      } catch {
        user = null;
      }
    }
    set({
      ready: true,
      themeMode: themeMode === 'light' || themeMode === 'dark' ? themeMode : 'system',
      apiBaseUrl: apiBaseUrl ?? DEFAULT_API_BASE_URL,
      authToken: authToken || null,
      user,
      lastSyncAt: getLastSync(),
    });
  },

  getApi: () => {
    const { apiBaseUrl, authToken } = get();
    // baseUrl vuoto → createApiClient usa EXPO_PUBLIC_API_URL o il default del worker
    const api = createApiClient(apiBaseUrl || undefined);
    if (authToken) api.setToken(authToken);
    api.onUnauthorized(() => get().logout());
    return api;
  },

  login: async (email, password) => {
    const api = get().getApi();
    const res = await api.login(email, password); // setToken automatico dentro il client
    persistAuth(res.token, res.user);
    set({ authToken: res.token, user: res.user });
  },

  register: async (email, password) => {
    const api = get().getApi();
    const displayName = email.split('@')[0] || 'Utente';
    const res = await api.register(email, password, displayName);
    persistAuth(res.token, res.user);
    set({ authToken: res.token, user: res.user });
  },

  logout: () => {
    const api = get().getApi();
    void api.logout().catch(() => {});
    persistAuth(null, null);
    set({ authToken: null, user: null });
  },
}));
