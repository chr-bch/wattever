<script lang="ts">
  import { untrack } from 'svelte';
  import { formatDuration, formatKm, parseDuration } from '../lib/format';
  import { estimateDistance } from '../lib/physics';
  import Profile from '../lib/Profile.svelte';
  import type { Settings } from '../lib/settings';
  import {
    averageWatts,
    convertSegments,
    endWatts,
    inWatts,
    maxValue,
    newId,
    totalSeconds,
    type Segment,
    MAX_CADENCE,
    MIN_CADENCE,
    type Unit,
    type Workout,
  } from '../lib/workout';

  interface Props {
    workout: Workout;
    settings: Settings;
    onsave: (w: Workout) => void;
    onback: () => void;
    onstart: (w: Workout) => void;
  }
  let { workout, settings, onsave, onback, onstart }: Props = $props();

  type Draft = Pick<Workout, 'name' | 'segments'> & { unit: Unit };
  let draft = $state.raw<Draft>(
    untrack(() => ({ name: workout.name, unit: workout.unit ?? 'watts', segments: workout.segments })),
  );
  let undoStack = $state.raw<Draft[]>([]);
  let redoStack = $state.raw<Draft[]>([]);
  let selected = $state.raw(new Set<string>());
  let repeat = $state(3);
  let dragging = $state<number | null>(null);
  let dropAt = $state<number | null>(null);

  const segments = $derived(draft.segments);
  const unit = $derived(draft.unit);
  const max = $derived(maxValue(unit));
  const step = $derived(unit === 'ftp' ? 1 : 5);
  const label = $derived(unit === 'ftp' ? '%' : 'W');
  const current = $derived<Workout>({ ...workout, ...draft });
  /** Watts with the current FTP, for chart and figures */
  const ridden = $derived(inWatts(current, settings.ftp).segments);

  function apply(next: Draft) {
    draft = next;
    const ids = new Set(next.segments.map((s) => s.id));
    selected = new Set([...selected].filter((id) => ids.has(id)));
    onsave({ ...workout, ...next, updatedAt: new Date().toISOString() });
  }
  function commit(change: Partial<Draft>) {
    undoStack = [...undoStack.slice(-99), draft];
    redoStack = [];
    apply({ ...draft, ...change });
  }
  function undo() {
    const prev = undoStack.at(-1);
    if (!prev) return;
    undoStack = undoStack.slice(0, -1);
    redoStack = [...redoStack, draft];
    apply(prev);
  }
  function redo() {
    const next = redoStack.at(-1);
    if (!next) return;
    redoStack = redoStack.slice(0, -1);
    undoStack = [...undoStack, draft];
    apply(next);
  }

  /** Switches the unit and converts all values with the current FTP. Can be undone. */
  function setUnit(next: Unit) {
    if (next !== unit) commit({ unit: next, segments: convertSegments(segments, unit, next, settings.ftp) });
  }

  function add(kind: 'steady' | 'up' | 'down') {
    const last = segments.at(-1);
    const start = kind === 'down' ? 180 : kind === 'up' ? 100 : 120; // Watts for the first segment
    const from = last ? endWatts(last) : unit === 'ftp' ? Math.round((start / settings.ftp) * 100) : start;
    const change = unit === 'ftp' ? 30 : 80;
    const id = newId();
    const segment: Segment =
      kind === 'steady'
        ? { id, type: 'steady', watts: from, seconds: 300 }
        : { id, type: 'ramp', from, to: kind === 'up' ? Math.min(max, from + change) : Math.max(0, from - change), seconds: 300 };
    commit({ segments: [...segments, segment] });
  }

  const replace = (s: Segment) => commit({ segments: segments.map((o) => (o.id === s.id ? s : o)) });

  function setWatts(s: Segment, key: 'watts' | 'from' | 'to', input: HTMLInputElement) {
    const old = (s as unknown as Record<string, number>)[key]!;
    const n = input.value.trim() === '' ? NaN : Math.round(Number(input.value));
    const value = Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : old;
    input.value = String(value);
    if (value !== old) replace({ ...s, [key]: value } as Segment);
  }
  /** Empty removes the target. Out of range values are clamped. */
  function setCadence(s: Segment, input: HTMLInputElement) {
    const n = input.value.trim() === '' ? null : Math.round(Number(input.value));
    const cadence = n === null || !Number.isFinite(n) ? undefined : Math.min(MAX_CADENCE, Math.max(MIN_CADENCE, n));
    input.value = cadence === undefined ? '' : String(cadence);
    if (cadence === s.cadence) return;
    const { cadence: _, ...rest } = s;
    replace(cadence === undefined ? rest : { ...rest, cadence });
  }
  function setSeconds(s: Segment, input: HTMLInputElement) {
    const seconds = parseDuration(input.value) ?? s.seconds;
    input.value = formatDuration(seconds);
    if (seconds !== s.seconds) replace({ ...s, seconds });
  }
  function convert(s: Segment) {
    const extra = s.cadence ? { cadence: s.cadence } : {};
    replace(
      s.type === 'steady'
        ? { id: s.id, type: 'ramp', from: s.watts, to: Math.min(max, s.watts + (unit === 'ftp' ? 20 : 50)), seconds: s.seconds, ...extra }
        : { id: s.id, type: 'steady', watts: s.from, seconds: s.seconds, ...extra },
    );
  }
  function move(from: number, to: number) {
    if (to < 0 || to >= segments.length || from === to) return;
    const next = [...segments];
    next.splice(to, 0, ...next.splice(from, 1));
    commit({ segments: next });
  }
  function duplicate(index: number) {
    commit({ segments: segments.toSpliced(index + 1, 0, { ...segments[index]!, id: newId() }) });
  }
  /** Afterwards the selected group exists N times in total; copies go right after the last selected segment. */
  function repeatSelected() {
    const group = segments.filter((s) => selected.has(s.id));
    const n = Math.min(50, Math.max(2, Math.round(repeat) || 2));
    const at = segments.findLastIndex((s) => selected.has(s.id)) + 1;
    const copies = Array.from({ length: n - 1 }, () => group.map((s) => ({ ...s, id: newId() }))).flat();
    commit({ segments: segments.toSpliced(at, 0, ...copies) });
    selected = new Set();
  }
  function select(id: string, additive: boolean) {
    const next = new Set(additive ? selected : []);
    if (selected.has(id)) next.delete(id);
    else next.add(id);
    selected = next;
  }
  function drop() {
    if (dragging !== null && dropAt !== null) move(dragging, dropAt);
    dragging = dropAt = null;
  }
  function onkeydown(e: KeyboardEvent) {
    if (!(e.ctrlKey || e.metaKey) || e.target instanceof HTMLInputElement) return;
    const key = e.key.toLowerCase();
    if (key === 'z' || key === 'y') {
      e.preventDefault();
      if (key === 'y' || e.shiftKey) redo();
      else undo();
    }
  }
</script>

<svelte:window {onkeydown} />

<div class="stack">
  <div class="row">
    <button class="ghost" onclick={onback}>← Workouts</button>
    <input
      class="name"
      aria-label="Workout name"
      maxlength="100"
      value={draft.name}
      onchange={(e) => {
        const name = e.currentTarget.value.trim() || draft.name;
        e.currentTarget.value = name;
        if (name !== draft.name) commit({ name });
      }}
    />
    <div class="unit" role="group" aria-label="Power unit">
      <button class:active={unit === 'watts'} aria-pressed={unit === 'watts'} onclick={() => setUnit('watts')}>W</button>
      <button class:active={unit === 'ftp'} aria-pressed={unit === 'ftp'} onclick={() => setUnit('ftp')}>% FTP</button>
    </div>
    <button onclick={undo} disabled={!undoStack.length}>Undo</button>
    <button onclick={redo} disabled={!redoStack.length}>Redo</button>
    <button class="primary" disabled={!segments.length} onclick={() => onstart(current)}>Start</button>
  </div>

  <section class="card stack">
    <div class="stats">
      <div><b>{formatDuration(totalSeconds(segments))}</b><span>Duration</span></div>
      <div><b>{Math.round(averageWatts(ridden))} W</b><span>Average</span></div>
      <div><b>{Math.round((averageWatts(ridden) / settings.ftp) * 100)} %</b><span>of FTP {settings.ftp} W</span></div>
      <div><b>{formatKm(estimateDistance(ridden, settings))} km</b><span>estimated</span></div>
    </div>
    {#if segments.length}<Profile segments={ridden} {selected} onselect={select} ftp={settings.ftp} zoneLegend />{/if}
    {#if unit === 'ftp'}<p class="muted">Values are percent of your FTP. If you change your FTP in the settings, the workout adapts.</p>{/if}
  </section>

  <section class="card stack">
    <div class="row">
      <button onclick={() => add('steady')}>+ Steady</button>
      <button onclick={() => add('up')}>+ Ramp up</button>
      <button onclick={() => add('down')}>+ Ramp down</button>
      <span class="spacer"></span>
      {#if selected.size}
        <span class="muted">{selected.size} selected</span>
        <label>total <input class="num" type="number" min="2" max="50" bind:value={repeat} /> ×</label>
        <button onclick={repeatSelected}>Repeat</button>
        <button onclick={() => commit({ segments: segments.filter((s) => !selected.has(s.id)) })}>Delete</button>
      {/if}
    </div>
    {#if segments.length}
      <table>
        <thead>
          <tr><th></th><th></th><th>Type</th><th>Power</th><th>Duration</th><th>Cadence</th><th></th></tr>
        </thead>
        <tbody>
          {#each segments as s, i (s.id)}
            <tr
              class:selected={selected.has(s.id)}
              class:before={dropAt === i && dragging !== null && dragging > i}
              class:after={dropAt === i && dragging !== null && dragging < i}
              ondragover={(e) => {
                if (dragging === null) return;
                e.preventDefault();
                dropAt = i;
              }}
              ondrop={(e) => {
                e.preventDefault();
                drop();
              }}
            >
              <td><input type="checkbox" aria-label="Select segment {i + 1}" checked={selected.has(s.id)} onchange={() => select(s.id, true)} /></td>
              <td>
                <span
                  class="handle"
                  role="img"
                  aria-label="Drag to reorder"
                  draggable="true"
                  ondragstart={(e) => {
                    dragging = i;
                    e.dataTransfer?.setData('text/plain', String(i));
                  }}
                  ondragend={() => (dragging = dropAt = null)}>⠿</span
                >
                {i + 1}
              </td>
              <td>
                <button class="ghost" title="Change type" onclick={() => convert(s)}>
                  {s.type === 'steady' ? 'Steady' : s.to >= s.from ? 'Ramp ↗' : 'Ramp ↘'}
                </button>
              </td>
              <td>
                {#if s.type === 'steady'}
                  <input class="num" type="number" min="0" {max} {step} aria-label="Power in {label}" value={s.watts} onchange={(e) => setWatts(s, 'watts', e.currentTarget)} /> {label}
                {:else}
                  <input class="num" type="number" min="0" {max} {step} aria-label="From {label}" value={s.from} onchange={(e) => setWatts(s, 'from', e.currentTarget)} />
                  →
                  <input class="num" type="number" min="0" {max} {step} aria-label="To {label}" value={s.to} onchange={(e) => setWatts(s, 'to', e.currentTarget)} /> {label}
                {/if}
              </td>
              <td><input class="dur" aria-label="Duration" value={formatDuration(s.seconds)} onchange={(e) => setSeconds(s, e.currentTarget)} /></td>
              <td>
                <input class="cad" type="number" min={MIN_CADENCE} max={MAX_CADENCE} step="5" placeholder="–" aria-label="Target cadence in rpm, optional" value={s.cadence ?? ''} onchange={(e) => setCadence(s, e.currentTarget)} /> rpm
              </td>
              <td class="actions">
                <button class="ghost" aria-label="Move up" disabled={i === 0} onclick={() => move(i, i - 1)}>↑</button>
                <button class="ghost" aria-label="Move down" disabled={i === segments.length - 1} onclick={() => move(i, i + 1)}>↓</button>
                <button class="ghost" onclick={() => duplicate(i)}>Duplicate</button>
                <button class="ghost" aria-label="Delete segment {i + 1}" onclick={() => commit({ segments: segments.filter((o) => o.id !== s.id) })}>✕</button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
      <p class="muted">Enter durations as 5:00, 90s or 5 (minutes). Target cadence is optional. Changes are saved immediately.</p>
    {:else}
      <p class="muted">Add your first segment above.</p>
    {/if}
  </section>
</div>

<style>
  .unit { display: flex; }
  .unit button:first-child { border-radius: 8px 0 0 8px; }
  .unit button:last-child { border-radius: 0 8px 8px 0; margin-left: -1px; }
  .unit button.active { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; }
  .name { flex: 1; min-width: 12rem; font-size: 1.25rem; font-weight: 600; }
  .num { width: 5.5rem; }
  .dur { width: 6rem; }
  .cad { width: 4.5rem; }
  .handle { cursor: grab; color: var(--muted); padding: 0.3rem; }
  .actions { text-align: right; white-space: nowrap; }
  tr.selected { background: var(--raised); }
  tr.before td { border-top: 2px solid var(--plan); }
  tr.after td { border-bottom: 2px solid var(--plan); }
</style>
