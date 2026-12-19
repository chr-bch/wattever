<script lang="ts">
  import { download, fileSlug, formatDate, formatDuration, formatKm, formatKmh } from '../lib/format';
  import Profile from '../lib/Profile.svelte';
  import { laps, summarize, type Ride } from '../lib/ride';
  import { toTcx } from '../lib/tcx';

  interface Props {
    ride: Ride;
    folder: string;
    /** Used for zones of older rides that did not store their FTP */
    ftp: number;
    onback: () => void;
  }
  let { ride, folder, ftp, onback }: Props = $props();
  const total = $derived(summarize(ride.samples));
  const rounds = $derived(laps(ride.samples));

  function save() {
    const suffix = ride.simulated ? '-simulation' : '';
    const name = `${ride.startedAt.slice(0, 10)}-${fileSlug(ride.workout.name)}${suffix}.tcx`;
    download(name, toTcx(ride), 'application/vnd.garmin.tcx+xml');
  }
</script>

<div class="stack">
  <div class="row">
    <button class="ghost" onclick={onback}>← Rides</button>
    <h1>{ride.workout.name}</h1>
    <span class="muted">{formatDate(ride.startedAt)}{ride.simulated ? ' · Simulation' : ''}</span>
    <span class="spacer"></span>
    <button class="primary" onclick={save}>Download TCX</button>
  </div>
  <section class="card stack">
    <div class="stats">
      <div><b>{formatDuration(total.seconds)}</b><span>Duration</span></div>
      <div><b>{formatKm(total.distance, 2)} km</b><span>Distance</span></div>
      <div><b>{formatKmh(total.seconds ? total.distance / total.seconds : 0)} km/h</b><span>Ø speed</span></div>
      <div><b>{Math.round(total.avgPower)} W</b><span>Ø power</span></div>
      <div><b>{total.maxPower} W</b><span>Max power</span></div>
      <div><b>{total.avgCadence === null ? '–' : Math.round(total.avgCadence)}</b><span>Ø cadence (rpm)</span></div>
    </div>
    <Profile segments={ride.workout.segments} samples={ride.samples} sampleCount={ride.samples.length} ftp={ride.ftp ?? ftp} zoneLegend />
  </section>
  <section class="card">
    <table>
      <thead><tr><th>Segment</th><th>Duration</th><th>Distance</th><th>Ø power</th><th>Max power</th><th>Ø cadence (rpm)</th></tr></thead>
      <tbody>
        {#each rounds as r}
          <tr>
            <td>{r.segment + 1}</td>
            <td>{formatDuration(r.seconds)}</td>
            <td>{formatKm(r.distance, 2)} km</td>
            <td>{Math.round(r.avgPower)} W</td>
            <td>{r.maxPower} W</td>
            <td>{r.avgCadence === null ? '–' : Math.round(r.avgCadence)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </section>
  {#if folder}<p class="muted">The TCX file is saved automatically in <code>{folder}/rides</code>.</p>{/if}
</div>
