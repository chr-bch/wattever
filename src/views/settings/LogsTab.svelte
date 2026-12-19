<script lang="ts">
  import { onMount } from 'svelte';
  import { download } from '../../lib/format';
  import { log, LOG_SOURCES, MAX_ENTRIES, type LogSource } from '../../lib/log';

  let entries = $state.raw(log.entries);
  let source = $state<LogSource | 'all'>('all');
  onMount(() => log.subscribe(() => (entries = log.entries)));

  const shown = $derived(entries.filter((e) => source === 'all' || e.source === source).toReversed());
  const time = (iso: string) => {
    const d = new Date(iso);
    return `${d.toLocaleDateString()} ${d.toLocaleTimeString()}`;
  };

  function clear() {
    if (confirm('Delete all log entries?')) log.clear();
  }
</script>

<section class="card stack">
  <p class="muted">Connections, backup, voice control and errors, newest first. The last {MAX_ENTRIES} entries are kept in this browser. Raw trainer data is under Trainer.</p>
  <div class="row">
    <label class="row">Show
      <select bind:value={source}>
        <option value="all">All</option>
        {#each LOG_SOURCES as s}<option value={s}>{s[0]!.toUpperCase() + s.slice(1)}</option>{/each}
      </select>
    </label>
    <span class="spacer"></span>
    <button disabled={!entries.length} onclick={() => download('wattever-log.txt', log.text(), 'text/plain')}>Download</button>
    <button disabled={!entries.length} onclick={clear}>Clear</button>
  </div>
  {#if shown.length}
    <table>
      <thead><tr><th>Time</th><th>Source</th><th>Event</th></tr></thead>
      <tbody>
        {#each shown as e}
          <tr class={e.source}>
            <td class="when">{time(e.time)}</td>
            <td>{e.source}</td>
            <td>{e.text}{#if e.count > 1} <span class="muted">(×{e.count})</span>{/if}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {:else}
    <p class="muted">No entries.</p>
  {/if}
</section>

<style>
  select { font: inherit; color: var(--ink); background: var(--page); border: 1px solid var(--axis); border-radius: 6px; padding: 0.35rem 0.5rem; }
  table { font-size: 0.9rem; }
  td { vertical-align: top; overflow-wrap: anywhere; }
  .when { white-space: nowrap; color: var(--muted); }
  .error td:last-child { color: var(--critical); }
</style>
