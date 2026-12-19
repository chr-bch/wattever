<script lang="ts">
  import { onMount } from 'svelte';
  import { Backup } from './lib/backup';
  import { getAll, put, remove } from './lib/db';
  import { FtmsTrainer } from './lib/ftms';
  import { EASY_WATTS } from './lib/player';
  import type { Ride } from './lib/ride';
  import { applyTheme, loadSettings, saveSettings, type Settings } from './lib/settings';
  import { SimulatedTrainer } from './lib/simulator';
  import type { Trainer, TrainerStatus } from './lib/trainer';
  import { exampleWorkout, inWatts, type Workout } from './lib/workout';
  import Editor from './views/Editor.svelte';
  import RideList from './views/RideList.svelte';
  import RideSummary from './views/RideSummary.svelte';
  import RideView from './views/RideView.svelte';
  import SettingsView from './views/SettingsView.svelte';
  import TrainerView from './views/TrainerView.svelte';
  import WorkoutList from './views/WorkoutList.svelte';

  type View =
    | { name: 'workouts' | 'rides' | 'trainer' | 'settings' }
    | { name: 'edit' | 'summary'; id: string }
    | { name: 'ride'; workout: Workout; trainer: Trainer };

  let view = $state.raw<View>({ name: 'workouts' });
  let workouts = $state.raw<Workout[]>([]);
  let rides = $state.raw<Ride[]>([]);
  let settings = $state.raw(loadSettings());
  let trainer = $state.raw<Trainer | null>(null);
  let status = $state<TrainerStatus>('disconnected');
  let connecting = $state(false);
  let connectError = $state('');
  let storageError = $state('');
  let backupError = $state('');
  let backupFolder = $state('');
  let loaded = $state(false);
  /** Workout to start as soon as a trainer is connected */
  let queued = $state.raw<Workout | null>(null);

  const nav = [
    ['workouts', 'Workouts'],
    ['rides', 'Rides'],
    ['trainer', 'Trainer'],
    ['settings', 'Settings'],
  ] as const;

  const stored = (action: Promise<unknown>) =>
    action.catch((e: Error) => (storageError = `Saving failed: ${e.message}`));

  const backup = new Backup((error) => {
    backupError = error;
    backupFolder = backup.folder;
  });

  /** Brings back items that only exist in the backup folder. Returns how many. */
  async function restore(): Promise<number> {
    const found = await backup.missing(workouts, rides);
    await Promise.all([...found.workouts.map((w) => put('workouts', w)), ...found.rides.map((r) => put('rides', r))]);
    workouts = [...workouts, ...found.workouts];
    rides = [...rides, ...found.rides];
    return found.workouts.length + found.rides.length;
  }

  onMount(() => {
    void load();
    // Ask the browser not to evict the database when disk space runs low
    void navigator.storage?.persist?.();
    const retry = setInterval(() => {
      if (loaded && (backupError || backup.hasPending)) void backup.sync(workouts, rides);
    }, 30_000);
    return () => clearInterval(retry);
  });

  async function load() {
    try {
      [workouts, rides] = await Promise.all([getAll('workouts'), getAll('rides')]);
      // Empty browser, for example after clearing its data: bring everything back
      if (!workouts.length && !rides.length) await restore().catch(() => 0);
      if (!workouts.length && !localStorage.getItem('seeded')) saveWorkout(exampleWorkout());
      localStorage.setItem('seeded', '1');
    } catch (e) {
      storageError = `Could not read saved data: ${(e as Error).message}`;
    }
    loaded = true;
    void backup.sync(workouts, rides);
  }

  function saveWorkout(w: Workout) {
    workouts = [...workouts.filter((o) => o.id !== w.id), w];
    void stored(put('workouts', w));
    void backup.save('workouts', w);
  }
  function removeWorkout(id: string) {
    workouts = workouts.filter((w) => w.id !== id);
    void stored(remove('workouts', id));
    void backup.remove('workouts', id);
  }
  function removeRide(id: string) {
    rides = rides.filter((r) => r.id !== id);
    void stored(remove('rides', id));
    void backup.remove('rides', id);
  }
  function changeSettings(s: Settings) {
    settings = s;
    saveSettings(s);
  }
  $effect(() => {
    applyTheme(settings.theme);
  });
  const toggleTheme = () => changeSettings({ ...settings, theme: settings.theme === 'dark' ? 'light' : 'dark' });

  const syncStatus = () => (status = trainer?.status ?? 'disconnected');

  /** Rides always use watts, worked out with the current FTP. The ride keeps these values. */
  const ride = (w: Workout, t: Trainer): View => ({ name: 'ride', workout: inWatts(w, settings.ftp), trainer: t });

  function use(t: Trainer) {
    trainer = t;
    syncStatus();
    if (queued) {
      view = ride(queued, t);
      queued = null;
    }
  }
  async function connect() {
    connecting = true;
    connectError = '';
    try {
      use(await FtmsTrainer.connect(syncStatus));
    } catch (e) {
      // NotFoundError: dialog closed or no device chosen
      connectError =
        (e as DOMException).name === 'NotFoundError'
          ? 'No trainer selected.'
          : `Connection failed: ${(e as Error).message}`;
    } finally {
      connecting = false;
    }
  }
  function disconnect() {
    trainer?.disconnect();
    trainer = null;
    syncStatus();
  }

  function start(w: Workout) {
    if (trainer) view = ride(w, trainer);
    else {
      queued = w;
      view = { name: 'trainer' };
    }
  }
  function finished(ride: Ride | null) {
    trainer?.setTarget(EASY_WATTS);
    if (!ride) {
      view = { name: 'workouts' };
      return;
    }
    rides = [...rides.filter((r) => r.id !== ride.id), ride];
    void stored(put('rides', ride));
    view = { name: 'summary', id: ride.id };
  }
  function go(name: (typeof nav)[number][0]) {
    if (name !== 'trainer') queued = null;
    view = { name };
  }
</script>

{#if view.name !== 'ride'}
  <header>
    <strong>Wattever</strong>
    <nav>
      {#each nav as [name, label]}
        <button class="ghost" aria-current={view.name === name ? 'page' : undefined} onclick={() => go(name)}>{label}</button>
      {/each}
    </nav>
    <span class="spacer"></span>
    <span class="muted">
      {#if !trainer}○ No trainer{:else if status === 'connected'}<span class="ok">●</span> {trainer.name}{:else}⚠ Reconnecting …{/if}
    </span>
    <button
      class="ghost theme"
      aria-label={settings.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      title={settings.theme === 'dark' ? 'Light theme' : 'Dark theme'}
      onclick={toggleTheme}
    >{settings.theme === 'dark' ? '☀' : '☾'}</button>
  </header>
{/if}

<main>
  {#if storageError}<p role="alert">⚠ {storageError}</p>{/if}
  {#if backupError}<p role="alert">⚠ Backup to disk failed, retrying: {backupError}. Is the Wattever server still running?</p>{/if}
  {#if !loaded}
    <p class="muted">Loading …</p>
  {:else if view.name === 'workouts'}
    <WorkoutList {workouts} {rides} {settings} onsave={saveWorkout} onremove={removeWorkout} onedit={(id) => (view = { name: 'edit', id })} onstart={start} />
  {:else if view.name === 'edit'}
    {@const id = view.id}
    {@const workout = workouts.find((w) => w.id === id)}
    {#if workout}
      <Editor {workout} {settings} onsave={saveWorkout} onback={() => go('workouts')} onstart={start} />
    {/if}
  {:else if view.name === 'ride'}
    <RideView workout={view.workout} trainer={view.trainer} {settings} {backup} onfinish={finished} />
  {:else if view.name === 'rides'}
    <RideList {rides} onopen={(id) => (view = { name: 'summary', id })} onremove={removeRide} />
  {:else if view.name === 'summary'}
    {@const id = view.id}
    {@const ride = rides.find((r) => r.id === id)}
    {#if ride}<RideSummary {ride} folder={backupFolder} ftp={settings.ftp} onback={() => go('rides')} />{/if}
  {:else if view.name === 'trainer'}
    {#if queued}<p class="queued">“{queued.name}” starts as soon as a trainer is connected.</p>{/if}
    <TrainerView {trainer} {connecting} error={connectError} onconnect={connect} onsimulate={(n) => use(new SimulatedTrainer(n, syncStatus))} ondisconnect={disconnect} />
  {:else}
    <SettingsView {settings} folder={backupFolder} onchange={changeSettings} onrestore={restore} />
  {/if}
</main>

<style>
  header { display: flex; align-items: center; gap: 1rem; padding: 0.7rem 1.5rem; background: var(--surface); flex-wrap: wrap; }
  nav { display: flex; }
  nav button[aria-current] { background: var(--raised); font-weight: 600; }
  main { max-width: 1100px; margin: 0 auto; padding: 1.5rem; }
  .ok { color: var(--good); }
  .queued { margin-bottom: 1rem; }
  .theme { font-size: 1.1rem; line-height: 1; padding: 0.4rem 0.55rem; }
</style>
