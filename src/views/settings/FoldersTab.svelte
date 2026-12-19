<script lang="ts">
  import { onMount } from 'svelte';
  import { chooseDataFolder, getFolders, type FolderInfo } from '../../lib/folders';

  interface Props {
    /** Called with the new folder after a switch, copies everything there. Resolves with an error message, or '' */
    onchange: (folder: string) => Promise<string>;
  }
  let { onchange }: Props = $props();

  let info = $state.raw<FolderInfo | null>(null);
  let loadError = $state('');
  let path = $state('');
  let busy = $state(false);
  let message = $state('');

  async function load() {
    try {
      info = await getFolders();
      path = info.data.path;
      loadError = '';
    } catch (e) {
      loadError = (e as Error).message;
    }
  }
  onMount(() => void load());

  async function choose(target: string) {
    busy = true;
    message = '';
    try {
      info = await chooseDataFolder(target);
      path = info.data.path;
      message = 'Folder changed, copying …';
      const error = await onchange(info.data.path);
      await load();
      message = error ? `⚠ Folder changed, but copying failed: ${error}` : 'Folder changed. Everything from this browser has been copied there.';
    } catch (e) {
      message = `⚠ ${(e as Error).message}`;
    } finally {
      busy = false;
    }
  }

  let copied = $state('');
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      copied = text;
      setTimeout(() => copied === text && (copied = ''), 1500);
    } catch {
      // Clipboard not allowed; the path can still be selected by hand
    }
  }

  const SOURCES = { default: 'Default', settings: 'Chosen here', environment: 'Set by WATTEVER_DATA' } as const;
  const COUNTS = [
    ['workouts', 'Workouts'],
    ['rides', 'Rides'],
    ['deleted/workouts', 'Deleted workouts'],
    ['deleted/rides', 'Deleted rides'],
  ] as const;
</script>

{#snippet where(text: string)}
  <span class="row path"><code>{text}</code><button class="ghost small" onclick={() => copy(text)}>{copied === text ? 'Copied' : 'Copy'}</button></span>
{/snippet}

{#if loadError}
  <section class="card stack">
    <p role="alert">⚠ Could not read the folders: {loadError}. Is the Wattever server running?</p>
    <div><button onclick={load}>Try again</button></div>
  </section>
{:else if !info}
  <p class="muted">Loading …</p>
{:else}
  <section class="card stack">
    <h2>Data folder</h2>
    <p class="muted">Backup copies of workouts and rides, rides also as TCX.</p>
    {@render where(info.data.path)}
    <p class="muted">{SOURCES[info.data.source]}{#if info.data.source === 'settings'}, default is <code>{info.data.default}</code>{/if}</p>
    <dl class="stats">
      {#each COUNTS as [key, label]}<div><b>{info.data.files[key] ?? 0}</b><span>{label}</span></div>{/each}
    </dl>
    {#if info.data.source === 'environment'}
      <p class="muted">The server was started with <code>WATTEVER_DATA</code>, so the folder cannot be changed here.</p>
    {:else}
      <form class="stack" onsubmit={(e) => { e.preventDefault(); void choose(path); }}>
        <label>Change folder<input bind:value={path} spellcheck="false" autocomplete="off" placeholder="~/wattever-data" /></label>
        <div class="row">
          <button type="submit" disabled={busy || !path.trim() || path.trim() === info.data.path}>Use this folder</button>
          {#if info.data.source === 'settings'}<button type="button" disabled={busy} onclick={() => choose('')}>Back to default</button>{/if}
          <span role="status">{message}</span>
        </div>
      </form>
      <p class="muted">The folder is created if needed. Everything stored in this browser is copied there; the old folder stays as it is. Items that exist only in the old folder can be brought over with “Restore missing items” before switching.</p>
    {/if}
  </section>

  <section class="card stack">
    <h2>Speech models</h2>
    {@render where(info.models.path)}
    <ul>
      {#each info.models.files as file}
        <li>{#if file.present}<span class="ok">✓</span>{:else}<span class="missing">✗</span>{/if} <code>{file.name}</code></li>
      {/each}
    </ul>
    {#if info.models.files.some((f) => !f.present)}<p class="muted">Missing models are needed only for voice control. Download them with <code>npm run models</code>.</p>{/if}
  </section>

  <section class="card stack">
    <h2>Other places</h2>
    <p class="muted">The chosen data folder is remembered in</p>
    {@render where(info.configFile)}
    <p class="muted">Workouts and rides live in the browser's database for <code>{location.origin}</code>. Settings and the log are kept in the browser too.</p>
  </section>
{/if}

<style>
  label { display: grid; gap: 0.3rem; max-width: 32rem; }
  .path { gap: 0.4rem; }
  code { overflow-wrap: anywhere; }
  .small { padding: 0.15rem 0.5rem; font-size: 0.85rem; }
  dl { margin: 0; }
  ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 0.3rem; }
  .ok { color: var(--good); }
  .missing { color: var(--critical); }
</style>
