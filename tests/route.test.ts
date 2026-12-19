// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parsePath, SETTINGS_TABS, title, toPath, type Route } from '../src/lib/route';

const id = '8f7eb6dd-9600-4ec9-90b9-e7146b3b132c';

describe('routes', () => {
  it('round-trips every page through its address', () => {
    const routes: Route[] = [
      { name: 'workouts' },
      { name: 'rides' },
      { name: 'trainer' },
      { name: 'ride' },
      { name: 'edit', id },
      { name: 'summary', id },
      ...SETTINGS_TABS.map((tab): Route => ({ name: 'settings', tab })),
    ];
    for (const route of routes) expect(parsePath(toPath(route))).toEqual(route);
  });

  it('uses readable addresses', () => {
    expect(toPath({ name: 'edit', id })).toBe(`/workouts/${id}`);
    expect(toPath({ name: 'settings', tab: 'folders' })).toBe('/settings/folders');
  });

  it('opens the first settings tab for /settings and unknown tabs', () => {
    expect(parsePath('/settings')).toEqual({ name: 'settings', tab: 'rider' });
    expect(parsePath('/settings/nope')).toEqual({ name: 'settings', tab: 'rider' });
  });

  it('accepts trailing slashes', () => {
    expect(parsePath('/rides/')).toEqual({ name: 'rides' });
  });

  it('sends unknown or broken addresses to the workout list', () => {
    for (const path of ['/', '', '/nope', '/workouts/not-an-id', '/rides/x/y', `/trainer/${id}`, '/%E0%A4%A', '/settings/logs/extra']) {
      expect(parsePath(path)).toEqual({ name: 'workouts' });
    }
  });

  it('titles pages, with the workout name in the editor', () => {
    expect(title({ name: 'settings', tab: 'logs' })).toBe('Settings · Logs – Wattever');
    expect(title({ name: 'edit', id }, 'Sweetspot')).toBe('Sweetspot – Wattever');
  });
});
