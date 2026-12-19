<script lang="ts">
  import { formatDate, formatDuration, formatHours, formatKm } from '../lib/format';
  import { rideTotals, summarize, type Ride } from '../lib/ride';
  import { paginate, sortBy, toggleSort, type Direction, type SortState } from '../lib/table';

  interface Props {
    rides: Ride[];
    onopen: (id: string) => void;
    onremove: (id: string) => void;
  }
  let { rides, onopen, onremove }: Props = $props();

  const PAGE_SIZE = 10;
  type Row = { ride: Ride; sum: ReturnType<typeof summarize> };
  type Key = 'date' | 'workout' | 'duration' | 'distance' | 'power';
  /** Label, sort value and the direction a first click sorts in */
  const COLUMNS: Record<Key, [string, (r: Row) => number | string, Direction]> = {
    date: ['Date', (r) => r.ride.startedAt, 'desc'],
    workout: ['Workout', (r) => r.ride.workout.name, 'asc'],
    duration: ['Duration', (r) => r.sum.seconds, 'desc'],
    distance: ['Distance', (r) => r.sum.distance, 'desc'],
    power: ['Ø power', (r) => r.sum.avgPower, 'desc'],
  };
  const keys = Object.keys(COLUMNS) as Key[];

  let sort = $state<SortState<Key>>({ key: 'date', direction: 'desc' });
  let page = $state(0);

  const all = $derived(rides.map((ride) => ({ ride, sum: summarize(ride.samples) })));
  const totals = $derived(rideTotals(rides));
  const sorted = $derived(sortBy(all, COLUMNS[sort.key][1], sort.direction));
  const current = $derived(paginate(sorted, page, PAGE_SIZE));

  function sortOn(key: Key) {
    sort = toggleSort(sort, key, COLUMNS[key][2]);
    page = 0;
  }
  const ariaSort = (key: Key) => (sort.key === key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none');
</script>

<div class="stack">
  <h1>Rides</h1>
  {#if all.length}
    <section class="card stack">
      <div class="stats">
        <div><b>{totals.rides}</b><span>Rides</span></div>
        <div><b>{formatHours(totals.seconds)}</b><span>Total time</span></div>
        <div><b>{formatKm(totals.distance)} km</b><span>Total distance</span></div>
      </div>
      {#if totals.rides < all.length}<p class="muted">Simulator rides are not counted.</p>{/if}
    </section>
    <section class="card stack">
      <table>
        <thead>
          <tr>
            {#each keys as key (key)}
              <th aria-sort={ariaSort(key)}>
                <button class="sort" onclick={() => sortOn(key)}>
                  {COLUMNS[key][0]}<span class="arrow" aria-hidden="true">{sort.key === key ? (sort.direction === 'asc' ? '▲' : '▼') : ''}</span>
                </button>
              </th>
            {/each}
            <th></th>
          </tr>
        </thead>
        <tbody>
          {#each current.items as { ride, sum } (ride.id)}
            <tr>
              <td>{formatDate(ride.startedAt)}</td>
              <td>
                {ride.workout.name}
                <span class="muted">{ride.simulated ? ' · Simulation' : ''}{ride.completed ? '' : ' · interrupted'}</span>
              </td>
              <td>{formatDuration(sum.seconds)}</td>
              <td>{formatKm(sum.distance, 2)} km</td>
              <td>{Math.round(sum.avgPower)} W</td>
              <td class="actions">
                <button onclick={() => onopen(ride.id)}>Open</button>
                <button class="ghost" onclick={() => confirm('Delete this ride?') && onremove(ride.id)}>Delete</button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
      {#if current.pages > 1}
        <nav class="row pager" aria-label="Pages">
          <span class="muted">{current.from}–{current.to} of {current.total}</span>
          <span class="spacer"></span>
          <button disabled={current.page === 0} onclick={() => (page = current.page - 1)}>Previous</button>
          <span class="muted">Page {current.page + 1} of {current.pages}</span>
          <button disabled={current.page >= current.pages - 1} onclick={() => (page = current.page + 1)}>Next</button>
        </nav>
      {/if}
    </section>
  {:else}
    <p class="muted">No rides yet.</p>
  {/if}
</div>

<style>
  .actions { text-align: right; white-space: nowrap; }
  .sort { all: unset; cursor: pointer; color: inherit; font: inherit; white-space: nowrap; }
  .sort:focus-visible { outline: 2px solid var(--plan); outline-offset: 2px; border-radius: 4px; }
  .sort:hover { color: var(--actual); }
  .arrow { display: inline-block; width: 1em; margin-left: 0.25rem; font-size: 0.7em; }
  .pager { align-items: center; gap: 0.75rem; }
</style>
