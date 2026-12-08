import { createContext, useContext } from 'react';
import type { ColorSchemeName } from 'react-native';

/**
 * One UI 7/8 design tokens — vedi docs/DESIGN-SPEC.md (single source of truth).
 * Light: bg #F7F7F7, list surface #FFF, search pill #EFEFF1, accent #3B7DED.
 * Dark:  bg #000, card #1C1C1E, accent #5B8DEF.
 * No shadows in One UI: solo FAB e menu floating hanno elevation.
 */
export interface ThemeColors {
  background: string;
  /** superficie "piatta" delle liste e della pagina editor (bianca in light) */
  surface: string;
  card: string;
  text: string;
  textSecondary: string;
  accent: string;
  border: string;
  danger: string;
  chip: string;
  searchBg: string;
  inputBg: string;
  fabText: string;
  toolbarBg: string;
}

export interface Theme {
  dark: boolean;
  colors: ThemeColors;
  radius: { card: number; button: number; pill: number; thumb: number };
}

export const lightTheme: Theme = {
  dark: false,
  colors: {
    background: '#F7F7F7',
    surface: '#FFFFFF',
    card: '#FFFFFF',
    text: '#000000',
    textSecondary: 'rgba(0,0,0,0.55)',
    accent: '#3B7DED',
    border: 'rgba(0,0,0,0.08)',
    danger: '#E03131',
    chip: '#EFEFF1',
    searchBg: '#EFEFF1',
    inputBg: '#EFEFF1',
    fabText: '#FFFFFF',
    toolbarBg: '#FFFFFF',
  },
  radius: { card: 16, button: 12, pill: 999, thumb: 16 },
};

export const darkTheme: Theme = {
  dark: true,
  colors: {
    background: '#000000',
    surface: '#000000',
    card: '#1C1C1E',
    text: '#FFFFFF',
    textSecondary: 'rgba(255,255,255,0.55)',
    accent: '#5B8DEF',
    border: 'rgba(255,255,255,0.12)',
    danger: '#FF6B6B',
    chip: '#1C1C1E',
    searchBg: '#1C1C1E',
    inputBg: '#1C1C1E',
    fabText: '#FFFFFF',
    toolbarBg: '#1C1C1E',
  },
  radius: { card: 16, button: 12, pill: 999, thumb: 16 },
};

export type ThemeMode = 'light' | 'dark' | 'system';

export function resolveTheme(mode: ThemeMode, system: ColorSchemeName): Theme {
  if (mode === 'system') return system === 'dark' ? darkTheme : lightTheme;
  return mode === 'dark' ? darkTheme : lightTheme;
}

export const ThemeContext = createContext<Theme>(lightTheme);

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
