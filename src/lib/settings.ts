import type { RiderSettings } from './physics';
import type { VoiceLanguage } from './voice/commands';

export interface Settings extends RiderSettings {
  sound: boolean;
  /** Functional threshold power in watts */
  ftp: number;
  /** Voice control language, or off */
  voice: VoiceLanguage | 'off';
  theme: Theme;
}

export type Theme = 'dark' | 'light';
const THEMES: readonly Theme[] = ['dark', 'light'];

export const DEFAULTS: Settings = { riderKg: 75, bikeKg: 10, crr: 0.004, cda: 0.32, sound: true, ftp: 260, voice: 'off', theme: 'dark' };

export function loadSettings(): Settings {
  try {
    const s: Settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('settings') ?? '{}') };
    return THEMES.includes(s.theme) ? s : { ...s, theme: DEFAULTS.theme };
  } catch {
    return DEFAULTS;
  }
}

export const saveSettings = (s: Settings) => localStorage.setItem('settings', JSON.stringify(s));

/** Sets the color theme on the page. index.html does the same before the app loads, so nothing flashes. */
export const applyTheme = (theme: Theme) => (document.documentElement.dataset.theme = theme);
