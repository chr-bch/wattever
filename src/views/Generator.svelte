<script lang="ts">
  import { formatDuration, formatKm } from '../lib/format';
  import { DURATIONS, generateWorkout, KINDS, kindsFor, trainingLoad, loadOptions, type Kind } from '../lib/generator';
  import { estimateDistance } from '../lib/physics';
  import Profile from '../lib/Profile.svelte';
  import type { Settings } from '../lib/settings';
  import { averageWatts, totalSeconds, type Workout } from '../lib/workout';

  interface Props {
    settings: Settings;
    onsave: (w: Workout) => void;
    onstart: (w: Workout) => void;
  }
  let { settings, onsave, onstart }: Props = $props();

  let minutes = $state(45);
  let load = $state(50);
  let kind = $state<Kind | ''>('');
  let result = $state.raw<Workout | null>(null);
  let failed = $state(false);

  const loadChoices = $derived(loadOptions(minutes));
  const kinds = $derived(kindsFor(minutes, load));

  function changed() {
    // Keep the selection valid when duration or training load changes
    if (!loadChoices.includes(load)) {
      load = loadChoices.reduce((a, b) => (Math.abs(b - load) < Math.abs(a - load) ? b : a));
    }
    if (kind && !kinds.includes(kind)) kind = '';
    result = null;
    failed = false;
  }

  function generate() {
    result = generateWorkout({ ftp: settings.ftp, minutes, load, kind: kind || undefined });
    failed = !result;
  }

  function take(start: boolean) {
    const w = result;
    if (!w) return;
    result = null;
    onsave(w);
    if (start) onstart(w);
  }
</script>

<section class="card stack">
  <div class="row">
    <h2>Random workout</h2>
    <span class="muted">FTP {settings.ftp} W</span>
  </div>
  <div class="row controls">
    <label>Duration
      <select bind:value={minutes} onchange={changed}>
        {#each DURATIONS as m}<option value={m}>{m} min</option>{/each}
      </select>
    </label>
    <label>Training load
      <select bind:value={load} onchange={changed}>
        {#each loadChoices as t}<option value={t}>{t}</option>{/each}
      </select>
    </label>
    <label>Type
      <select bind:value={kind} onchange={changed}>
        <option value="">Random</option>
        {#each KINDS.filter((k) => kinds.includes(k.id)) as k}<option value={k.id}>{k.label}</option>{/each}
      </select>
    </label>
    <button class:primary={!result} onclick={generate}>{result ? 'Reroll' : 'Generate'}</button>
  </div>
  {#if failed}<p role="alert">⚠ No workout could be built for this. Choose a different training load or type.</p>{/if}
  {#if result}
    <div class="row">
      <div>
        <b>{result.name}</b><br />
        <span class="muted">
          {formatDuration(totalSeconds(result.segments))} · Ø {Math.round(averageWatts(result.segments))} W · Load {Math.round(trainingLoad(result.segments, settings.ftp))} · approx. {formatKm(estimateDistance(result.segments, settings))} km
        </span>
      </div>
      <span class="spacer"></span>
      <button onclick={() => take(false)}>Save</button>
      <button class="primary" onclick={() => take(true)}>Save and start</button>
    </div>
    <Profile segments={result.segments} height={160} ftp={settings.ftp} />
  {/if}
</section>

<style>
  .controls { align-items: end; }
  label { display: grid; gap: 0.3rem; color: var(--muted); }
  select { font: inherit; color: var(--ink); background: var(--page); border: 1px solid var(--axis); border-radius: 6px; padding: 0.45rem 0.55rem; }
</style>
