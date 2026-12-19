<script lang="ts">
  import { onMount } from 'svelte';
  import icon from './assets/icon.png';
  import { Backup } from './lib/backup';
  import { getAll, put, remove } from './lib/db';
  import { FtmsTrainer } from './lib/ftms';
  import { log } from './lib/log';
  import { parsePath, title, toPath, type Route, type SettingsTab } from './lib/route';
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

  type View = Exclude<Route, { name: 'ride' }> | { name: 'ride'; workout: Workout; trainer: Trainer };

  /** A ride cannot survive a reload, because the trainer has to be connected again. */
  const fromPath = (path: string): View => {
    const route = parsePath(path);
    return route.name === 'ride' ? { name: 'workouts' } : route;
  };
  const initial = fromPath(location.pathname);
  history.replaceState(null, '', toPath(initial));
  let view = $state.raw<View>(initial);

  /** Shows a page and puts its address in the address bar. */
  function show(next: View, replace = false) {
    view = next;
    const path = toPath(next);
    if (path === location.pathname) return;
    if (replace) history.replaceState(null, '', path);
    else history.pushState(null, '', path);
  }

  function onpopstate() {
    // Back and forward must not end a ride by accident; Stop ends it
    if (view.name === 'ride') return history.pushState(null, '', toPath(view));
    view = fromPath(location.pathname);
    if (view.name !== 'trainer') queued = null;
    history.replaceState(null, '', toPath(view));
  }

  // Links to deleted workouts or rides lead to the list
  $effect(() => {
    if (!loaded) return;
    const id = view.name === 'edit' || view.name === 'summary' ? view.id : null;
    if (view.name === 'edit' && !workouts.some((w) => w.id === id)) show({ name: 'workouts' }, true);
    if (view.name === 'summary' && !rides.some((r) => r.id === id)) show({ name: 'rides' }, true);
  });

  $effect(() => {
    const workout = view.name === 'edit' ? workouts.find((w) => w.id === (view as { id: string }).id) : undefined;
    document.title = title(view, workout?.name);
  });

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

  const nav: [View, string][] = [
    [{ name: 'workouts' }, 'Workouts'],
    [{ name: 'rides' }, 'Rides'],
    [{ name: 'trainer' }, 'Trainer'],
    [{ name: 'settings', tab: 'rider' }, 'Settings'],
  ];

  /** Real links, so they can be opened in a new tab or copied; a plain click stays in the app. */
  function follow(e: MouseEvent, target: View) {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(target);
  }

  const stored = (action: Promise<unknown>) =>
    action.catch((e: Error) => {
      storageError = `Saving failed: ${e.message}`;
      log.add('error', storageError);
    });

  const backup = new Backup((error) => {
    if (error) log.add('backup', `Backup failed: ${error}`);
    else if (backupError) log.add('backup', 'Backup works again');
    backupError = error;
    backupFolder = backup.folder;
  });

  /** Brings back items that only exist in the backup folder. Returns how many. */
  async function restore(): Promise<number> {
    const found = await backup.missing(workouts, rides);
    await Promise.all([...found.workouts.map((w) => put('workouts', w)), ...found.rides.map((r) => put('rides', r))]);
    workouts = [...workouts, ...found.workouts];
    rides = [...rides, ...found.rides];
    const count = found.workouts.length + found.rides.length;
    if (count) log.add('backup', `Restored ${found.workouts.length} workouts and ${found.rides.length} rides from ${backup.folder}`);
    return count;
  }

  /** After switching the data folder, copy everything there. */
  async function folderChanged(folder: string): Promise<string> {
    log.add('app', `Data folder changed to ${folder}`);
    backupFolder = folder;
    await backup.sync(workouts, rides);
    return backupError;
  }

  onMount(() => {
    log.add('app', 'App started');
    const failed = (e: ErrorEvent | PromiseRejectionEvent) => {
      const reason = 'reason' in e ? e.reason : (e.error ?? e.message);
      log.add('error', reason instanceof Error ? reason.message : String(reason));
    };
    window.addEventListener('error', failed);
    window.addEventListener('unhandledrejection', failed);
    void load();
    // Ask the browser not to evict the database when disk space runs low
    void navigator.storage?.persist?.();
    const retry = setInterval(() => {
      if (loaded && (backupError || backup.hasPending)) void backup.sync(workouts, rides);
    }, 30_000);
    return () => {
      clearInterval(retry);
      window.removeEventListener('error', failed);
      window.removeEventListener('unhandledrejection', failed);
    };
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
      log.add('error', storageError);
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
  function ride(w: Workout, t: Trainer): View {
    log.add('app', `Ride started: ${w.name} on ${t.name}`);
    return { name: 'ride', workout: inWatts(w, settings.ftp), trainer: t };
  }

  function use(t: Trainer) {
    if (t instanceof SimulatedTrainer) log.add('trainer', `Simulator started: ${t.name}`);
    trainer = t;
    syncStatus();
    if (queued) {
      show(ride(queued, t));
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
      log.add('trainer', connectError);
    } finally {
      connecting = false;
    }
  }
  function disconnect() {
    if (trainer) log.add('trainer', `Disconnected from ${trainer.name}`);
    trainer?.disconnect();
    trainer = null;
    syncStatus();
  }

  function start(w: Workout) {
    if (trainer) show(ride(w, trainer));
    else {
      queued = w;
      show({ name: 'trainer' });
    }
  }
  function finished(ride: Ride | null) {
    trainer?.setTarget(EASY_WATTS);
    if (!ride) {
      show({ name: 'workouts' }, true);
      return;
    }
    log.add('app', `Ride finished: ${ride.workout.name}, ${ride.samples.length} s recorded`);
    rides = [...rides.filter((r) => r.id !== ride.id), ride];
    void stored(put('rides', ride));
    // The ride page is gone for good, so it is not kept in the history
    show({ name: 'summary', id: ride.id }, true);
  }
  function go(target: View) {
    if (target.name !== 'trainer') queued = null;
    show(target);
  }
</script>

{#if view.name !== 'ride'}
  <header>
    <strong class="brand"><img src={icon} alt="" width="28" height="28" />Wattever</strong>
    <nav>
      {#each nav as [target, label]}
        <a class="ghost" href={toPath(target)} aria-current={view.name === target.name ? 'page' : undefined} onclick={(e) => follow(e, target)}>{label}</a>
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

<svelte:window {onpopstate} />

<main>
  {#if storageError}<p role="alert">⚠ {storageError}</p>{/if}
  {#if backupError}<p role="alert">⚠ Backup to disk failed, retrying: {backupError}. Is the Wattever server still running?</p>{/if}
  {#if !loaded}
    <p class="muted">Loading …</p>
  {:else if view.name === 'workouts'}
    <WorkoutList {workouts} {rides} {settings} onsave={saveWorkout} onremove={removeWorkout} onedit={(id) => show({ name: 'edit', id })} onstart={start} />
  {:else if view.name === 'edit'}
    {@const id = view.id}
    {@const workout = workouts.find((w) => w.id === id)}
    {#if workout}
      <Editor {workout} {settings} onsave={saveWorkout} onback={() => go({ name: 'workouts' })} onstart={start} />
    {/if}
  {:else if view.name === 'ride'}
    <RideView workout={view.workout} trainer={view.trainer} {settings} {backup} onfinish={finished} />
  {:else if view.name === 'rides'}
    <RideList {rides} onopen={(id) => show({ name: 'summary', id })} onremove={removeRide} />
  {:else if view.name === 'summary'}
    {@const id = view.id}
    {@const ride = rides.find((r) => r.id === id)}
    {#if ride}<RideSummary {ride} folder={backupFolder} ftp={settings.ftp} onback={() => go({ name: 'rides' })} />{/if}
  {:else if view.name === 'trainer'}
    {#if queued}<p class="queued">“{queued.name}” starts as soon as a trainer is connected.</p>{/if}
    <TrainerView {trainer} {connecting} error={connectError} onconnect={connect} onsimulate={(n) => use(new SimulatedTrainer(n, syncStatus))} ondisconnect={disconnect} />
  {:else if view.name === 'settings'}
    <SettingsView tab={view.tab} ontab={(tab: SettingsTab) => show({ name: 'settings', tab })} {settings} folder={backupFolder} {backupError} onchange={changeSettings} onrestore={restore} onfolder={folderChanged} />
  {/if}
</main>

<style>
  header { display: flex; align-items: center; gap: 1rem; padding: 0.7rem 1.5rem; background: var(--surface); flex-wrap: wrap; }
  .brand { display: flex; align-items: center; gap: 0.5rem; }
  .brand img { border-radius: 6px; }
  nav { display: flex; }
  nav a { color: inherit; text-decoration: none; border-radius: 8px; padding: 0.45rem 0.85rem; border: 1px solid transparent; }
  nav a:hover { background: var(--raised); }
  nav a[aria-current] { background: var(--raised); font-weight: 600; }
  main { max-width: 1100px; margin: 0 auto; padding: 1.5rem; }
  .ok { color: var(--good); }
  .queued { margin-bottom: 1rem; }
  .theme { font-size: 1.1rem; line-height: 1; padding: 0.4rem 0.55rem; }
</style>
