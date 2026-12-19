import { MAX_SECONDS } from './workout.ts';

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** For long totals: "12 h 05 min", or "45 min" below an hour. */
export function formatHours(seconds: number): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  const h = Math.floor(minutes / 60);
  return h ? `${h.toLocaleString('en-GB')} h ${String(minutes % 60).padStart(2, '0')} min` : `${minutes} min`;
}

/** Accepts "5:00", "1:05:00", "90s", "5m" and "5" (minutes). Null if invalid. */
export function parseDuration(input: string): number | null {
  const text = input.trim().toLowerCase().replace(',', '.');
  let seconds: number;
  if (/^\d+(:\d{1,2}){1,2}$/.test(text)) {
    seconds = text.split(':').reduce((n, part) => n * 60 + Number(part), 0);
  } else {
    const m = /^(\d+(?:\.\d+)?)\s*(s|sec|m|min)?$/.exec(text);
    if (!m) return null;
    seconds = Number(m[1]) * (m[2]?.startsWith('s') ? 1 : 60);
  }
  seconds = Math.round(seconds);
  return seconds >= 1 && seconds <= MAX_SECONDS ? seconds : null;
}

export const formatKm = (meters: number, digits = 1) =>
  (meters / 1000).toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const formatKmh = (ms: number) =>
  (ms * 3.6).toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const fileSlug = (name: string) =>
  name.normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'workout';
