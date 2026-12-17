<script lang="ts">
  import { DEFAULTS, type Settings } from '../lib/settings';

  let { settings, onchange }: { settings: Settings; onchange: (s: Settings) => void } = $props();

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
</div>

<style>
  label:not(.row) { display: grid; gap: 0.3rem; max-width: 16rem; }
  summary { cursor: pointer; margin-bottom: 0.8rem; }
</style>
