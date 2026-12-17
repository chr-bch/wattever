<script lang="ts">
  import { formatDate, formatDuration, formatKm } from '../lib/format';
  import { summarize, type Ride } from '../lib/ride';

  interface Props {
    rides: Ride[];
    onopen: (id: string) => void;
    onremove: (id: string) => void;
  }
  let { rides, onopen, onremove }: Props = $props();
  const rows = $derived(
    rides
      .map((ride) => ({ ride, sum: summarize(ride.samples) }))
      .sort((a, b) => b.ride.startedAt.localeCompare(a.ride.startedAt)),
  );
</script>

<div class="stack">
  <h1>Rides</h1>
  {#if rows.length}
    <section class="card">
      <table>
        <thead><tr><th>Date</th><th>Workout</th><th>Duration</th><th>Distance</th><th>Ø power</th><th></th></tr></thead>
        <tbody>
          {#each rows as { ride, sum } (ride.id)}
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
    </section>
  {:else}
    <p class="muted">No rides yet.</p>
  {/if}
</div>

<style>
  .actions { text-align: right; white-space: nowrap; }
</style>
