// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULTS, loadSettings } from '../src/lib/settings';

const storeWith = (value: string | null) => {
  vi.stubGlobal('localStorage', { getItem: () => value });
};

describe('loadSettings', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the dark theme for settings saved before themes existed', () => {
    storeWith(JSON.stringify({ ftp: 280 }));
    expect(loadSettings()).toMatchObject({ ftp: 280, theme: 'dark' });
  });
  it('loads a saved light theme', () => {
    storeWith(JSON.stringify({ theme: 'light' }));
    expect(loadSettings().theme).toBe('light');
  });
  it('falls back to the default for an unknown theme', () => {
    storeWith(JSON.stringify({ theme: 'neon' }));
    expect(loadSettings().theme).toBe(DEFAULTS.theme);
  });
});
