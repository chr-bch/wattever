<script lang="ts">
  import { download, fileSlug, formatDuration, formatKm } from '../lib/format';
  import { riddenWorkouts, type Ride } from '../lib/ride';
  import { trainingLoad } from '../lib/generator';
  import { estimateDistance } from '../lib/physics';
  import Profile from '../lib/Profile.svelte';
  import type { Settings } from '../lib/settings';
  import { averageWatts, inWatts, newId, parseWorkout, totalSeconds, type Workout } from '../lib/workout';
  import Generator from './Generator.svelte';

  interface Props {
    workouts: Workout[];
    rides: Ride[];
    settings: Settings;
    onsave: (w: Workout) => void;
    onremove: (id: string) => void;
    onedit: (id: string) => void;
    onstart: (w: Workout) => void;
  }
  let { workouts, rides, settings, onsave, onremove, onedit, onstart }: Props = $props();
  let error = $state('');

  const sorted = $derived(
    [...workouts]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((w) => ({ w, segments: inWatts(w, settings.ftp).segments })),
  );
  const ridden = $derived(riddenWorkouts(rides));
  const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const stamp = () => new Date().toISOString();

  function create() {
    const w: Workout = { id: newId(), name: 'New workout', segments: [], updatedAt: stamp() };
    onsave(w);
    onedit(w.id);
  }

  function duplicate(w: Workout) {
    onsave({ ...w, id: newId(), name: `${w.name} (copy)`, updatedAt: stamp() });
  }

  async function importFiles(e: Event & { currentTarget: HTMLInputElement }) {
    const input = e.currentTarget;
    error = '';
    for (const file of input.files ?? []) {
      try {
        const data: unknown = JSON.parse(await file.text());
        const parsed = (Array.isArray(data) ? data : [data]).map(parseWorkout);
        parsed.forEach(onsave);
      } catch (err) {
        error = `${file.name}: ${err instanceof SyntaxError ? 'Not valid JSON.' : (err as Error).message}`;
      }
    }
    input.value = '';
  }
</script>

<div class="stack">
  <div class="row">
    <h1>Workouts</h1>
    <span class="spacer"></span>
    <label class="import">Import<input type="file" accept=".json,application/json" multiple onchange={importFiles} /></label>
    <button
      disabled={!workouts.length}
      onclick={() => download('wattever-workouts.json', JSON.stringify(workouts, null, 2), 'application/json')}
    >Export all</button>
    <button class="primary" onclick={create}>New workout</button>
  </div>
  {#if error}<p role="alert">⚠ {error}</p>{/if}
  <Generator {settings} {onsave} {onstart} />
  {#each sorted as { w, segments } (w.id)}
    {@const done = ridden.get(w.id)}
    <section class="card stack">
      <div class="row">
        <div>
          <h2>
            {w.name}
            {#if done}
              <span class="ridden" title="Last ridden on {day(done.last)}">
                <span aria-hidden="true">✓</span> Ridden{done.count > 1 ? ` ${done.count}×` : ''} · {day(done.last)}
              </span>
            {/if}
          </h2>
          <span class="muted">
            {formatDuration(totalSeconds(segments))} · Ø {Math.round(averageWatts(segments))} W{w.unit === 'ftp' ? ` (${Math.round((averageWatts(segments) / settings.ftp) * 100)} % FTP)` : ''} · Load {Math.round(trainingLoad(segments, settings.ftp))} · approx. {formatKm(estimateDistance(segments, settings))} km
          </span>
        </div>
        <span class="spacer"></span>
        <button class="ghost" onclick={() => confirm(`Delete “${w.name}”?`) && onremove(w.id)}>Delete</button>
        <button class="ghost" onclick={() => download(`${fileSlug(w.name)}.json`, JSON.stringify(w, null, 2), 'application/json')}>Export</button>
        <button class="ghost" onclick={() => duplicate(w)}>Duplicate</button>
        <button onclick={() => onedit(w.id)}>Edit</button>
        <button class="primary" disabled={!w.segments.length} onclick={() => onstart(w)}>Start</button>
      </div>
      {#if segments.length}<Profile {segments} height={130} ftp={settings.ftp} />{/if}
    </section>
  {:else}
    <p class="muted">No workouts yet. Get started with “New workout”.</p>
  {/each}
</div>

<style>
  .ridden { margin-left: 0.5rem; padding: 0.1rem 0.5rem; border: 1px solid var(--z2); border-radius: 999px; font-size: 0.75rem; font-weight: 500; color: inherit; vertical-align: middle; white-space: nowrap; }
  .ridden span { color: var(--z2); }
  .import { border: 1px solid var(--axis); border-radius: 8px; padding: 0.45rem 0.85rem; background: var(--raised); cursor: pointer; }
  .import:focus-within { outline: 2px solid var(--plan); outline-offset: 2px; }
  .import input { position: absolute; opacity: 0; width: 1px; height: 1px; }
</style>
