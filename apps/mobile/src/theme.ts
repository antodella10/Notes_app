import { createContext, useContext } from 'react';
import type { ColorSchemeName } from 'react-native';

/**
 * Palette stile Samsung Notes:
 *  - light: sfondo #f7f7f7, card bianca, accento #3b7ded, radius 12
 *  - dark: variante scura coerente
 */
export interface ThemeColors {
  background: string;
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
  radius: { card: number; button: number };
}

export const lightTheme: Theme = {
  dark: false,
  colors: {
    background: '#f7f7f7',
    card: '#ffffff',
    text: '#1a1a1a',
    textSecondary: '#8a8a8a',
    accent: '#3b7ded',
    border: '#ececec',
    danger: '#e03131',
    chip: '#eef3fc',
    searchBg: '#ffffff',
    inputBg: '#ffffff',
    fabText: '#ffffff',
    toolbarBg: '#ffffff',
  },
  radius: { card: 12, button: 10 },
};

export const darkTheme: Theme = {
  dark: true,
  colors: {
    background: '#0f0f10',
    card: '#1c1c1e',
    text: '#f2f2f2',
    textSecondary: '#9a9a9a',
    accent: '#5b8def',
    border: '#2c2c2e',
    danger: '#ff6b6b',
    chip: '#26303f',
    searchBg: '#1c1c1e',
    inputBg: '#262628',
    fabText: '#ffffff',
    toolbarBg: '#1c1c1e',
  },
  radius: { card: 12, button: 10 },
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
