<script lang="ts">
  import { DEFAULTS, type Settings } from '../lib/settings';

  interface Props {
    settings: Settings;
    /** Backup folder, empty while the server is unreachable */
    folder: string;
    onchange: (s: Settings) => void;
    onrestore: () => Promise<number>;
  }
  let { settings, folder, onchange, onrestore }: Props = $props();

  let restored = $state('');
  async function restore() {
    restored = '';
    try {
      const count = await onrestore();
      restored = count ? `${count} restored.` : 'Nothing missing.';
    } catch (e) {
      restored = `⚠ Restoring failed: ${(e as Error).message}`;
    }
  }

  type Key = 'ftp' | 'riderKg' | 'bikeKg' | 'crr' | 'cda';
  const basic: [Key, string, number, number, number][] = [
    ['ftp', 'FTP (W)', 80, 500, 1],
    ['riderKg', 'Body weight (kg)', 30, 200, 0.5],
    ['bikeKg', 'Bike weight (kg)', 3, 40, 0.5],
  ];
  const advanced: [Key, string, number, number, number][] = [
    ['cda', 'Air resistance CdA (m²)', 0.1, 1, 0.01],
    ['crr', 'Rolling resistance Crr', 0.001, 0.02, 0.001],
  ];

  function set(key: Key, min: number, max: number, input: HTMLInputElement) {
    const n = input.value === '' ? NaN : Number(input.value);
    const value = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : settings[key];
    input.value = String(value);
    onchange({ ...settings, [key]: value });
  }
</script>

{#snippet field([key, label, min, max, step]: [Key, string, number, number, number])}
  <label>{label}<input type="number" {min} {max} {step} value={settings[key]} onchange={(e) => set(key, min, max, e.currentTarget)} /></label>
{/snippet}

<div class="stack">
  <h1>Settings</h1>
  <section class="card stack">
    <p class="muted">Wattever uses weight and resistance to calculate your virtual speed on a flat road. FTP determines training load and generated workouts.</p>
    {#each basic as f}{@render field(f)}{/each}
    <label class="row">
      <input type="checkbox" checked={settings.sound} onchange={(e) => onchange({ ...settings, sound: e.currentTarget.checked })} />
      Beeps before segment changes
    </label>
    <details>
      <summary>Advanced</summary>
      <div class="stack">{#each advanced as f}{@render field(f)}{/each}</div>
    </details>
    <div><button onclick={() => onchange(DEFAULTS)}>Reset to defaults</button></div>
  </section>
  <section class="card stack">
    <h2>Backup</h2>
    {#if folder}
      <p class="muted">Workouts and rides are saved automatically as files in <code>{folder}</code>, rides also as TCX. Deleted items are kept in the <code>deleted</code> folder.</p>
      <div class="row"><button onclick={restore}>Restore missing items</button><span role="status">{restored}</span></div>
    {:else}
      <p class="muted">The backup folder is not available.</p>
    {/if}
  </section>
</div>

<style>
  label:not(.row) { display: grid; gap: 0.3rem; max-width: 16rem; }
  summary { cursor: pointer; margin-bottom: 0.8rem; }
</style>
