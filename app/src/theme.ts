// Design tokens: every colour and size in the app comes from here. Colours follow the phone's light or dark
// setting: components read them through useColors() or a themed() style hook.
import { useColorScheme } from 'react-native';

const light = {
  background: '#f4f4f5',
  surface: '#ffffff',
  surfaceMuted: '#e4e4e7',
  surfaceRaised: '#ffffff', // the selected tab: lighter than what's around it
  logoBackdrop: 'transparent', // dark mode puts logos on a light disc, so navy and black crests show
  ripple: '#e4e4e7',
  text: '#18181b',
  textSecondary: '#52525b',
  textMuted: '#71717a',
  accent: '#2563eb',
  favourite: '#f59e0b',
  live: '#dc2626',
  connected: '#16a34a',
};

export type Colors = typeof light;

const dark: Colors = {
  background: '#09090b',
  surface: '#18181b',
  surfaceMuted: '#27272a',
  surfaceRaised: '#52525b',
  logoBackdrop: '#e4e4e7',
  ripple: '#3f3f46',
  text: '#fafafa',
  textSecondary: '#a1a1aa',
  textMuted: '#8b8b94',
  accent: '#60a5fa',
  favourite: '#fbbf24',
  live: '#f87171',
  connected: '#4ade80',
};

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light;
}

/** Styles built once per palette: `const useStyles = themed((colors) => StyleSheet.create({...}))`. */
export function themed<T>(make: (colors: Colors) => T): () => T {
  const built = { light: make(light), dark: make(dark) };
  return () => (useColorScheme() === 'dark' ? built.dark : built.light);
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };

export const radius = { sm: 8, md: 12 };

export const font = { caption: 11, small: 12, label: 13, body: 15, title: 24 };
