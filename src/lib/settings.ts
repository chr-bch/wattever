import type { RiderSettings } from './physics';

export interface Settings extends RiderSettings {
  sound: boolean;
  /** Functional threshold power in watts */
  ftp: number;
}

export const DEFAULTS: Settings = { riderKg: 75, bikeKg: 10, crr: 0.004, cda: 0.32, sound: true, ftp: 260 };

export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('settings') ?? '{}') };
  } catch {
    return DEFAULTS;
  }
}

export const saveSettings = (s: Settings) => localStorage.setItem('settings', JSON.stringify(s));
