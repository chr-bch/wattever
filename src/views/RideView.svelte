<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { Backup } from '../lib/backup';
  import { cadenceHint } from '../lib/cadence';
  import { log } from '../lib/log';
  import type { VoiceCommand } from '../lib/voice/commands';
  import type { VoiceListener, VoiceStatus } from '../lib/voice/listener';
  import { put } from '../lib/db';
  import { formatDuration, formatKm, formatKmh } from '../lib/format';
  import { Player, type Snapshot } from '../lib/player';
  import Profile from '../lib/Profile.svelte';
  import type { Ride } from '../lib/ride';
  import type { Settings } from '../lib/settings';
  import { SimulatedTrainer } from '../lib/simulator';
  import type { Trainer } from '../lib/trainer';
  import { endWatts, startWatts, totalSeconds, type Workout } from '../lib/workout';

  interface Props {
    workout: Workout;
    trainer: Trainer;
    settings: Settings;
    backup: Backup;
    /** null if nothing was recorded */
    onfinish: (ride: Ride | null) => void;
  }
  let { workout, trainer, settings, backup, onfinish }: Props = $props();

  const player = untrack(() => new Player(workout, trainer, settings));
  let snap = $state.raw<Snapshot>(player.tick());
  let sampleCount = $state(0);
  let sound = $state(untrack(() => settings.sound));
  let pedaling = $state(true);
  let saveError = $state('');
  let voice = $state.raw<VoiceStatus | null>(null);
  /** Last recognized command, shown briefly as confirmation */
  let heard = $state('');
  let heardTimer: ReturnType<typeof setTimeout> | undefined;
  /** At most this much is lost if the browser or computer crashes */
  const SAVE_EVERY_SECONDS = 5;
  let savedAt = 0;
  let done = false;

  const total = $derived(totalSeconds(workout.segments));
  const next = $derived(snap.current ? workout.segments[snap.current.index + 1] : undefined);
  const targetCadence = $derived(snap.current?.segment.cadence);
  /** Keeps the cadence card in place for the whole ride, so the layout does not jump */
  const hasCadence = $derived(workout.segments.some((s) => s.cadence));
  const hint = $derived(snap.phase === 'running' ? cadenceHint(targetCadence, snap.cadence) : null);
  const banner = $derived(
    snap.phase === 'paused'
      ? 'Paused'
      : snap.phase === 'waiting'
        ? { start: 'Start pedaling to begin', idle: 'Stopped. Pedal to continue', disconnected: 'Connection lost, reconnecting …' }[
            trainer.status === 'connected' && snap.reason === 'disconnected' ? 'idle' : snap.reason
          ]
        : '',
  );

  const audio = new AudioContext();
  function beep(frequency: number, seconds: number) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.2, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + seconds);
    osc.connect(gain).connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + seconds);
  }

  async function save() {
    if (!player.ride.samples.length) return;
    void backup.save('rides', player.ride);
    try {
      await put('rides', player.ride);
      saveError = '';
    } catch (e) {
      saveError = `Saving failed: ${(e as Error).message}`;
      log.add('error', saveError);
    }
  }

  async function finish() {
    if (done) return;
    done = true;
    if (snap.phase !== 'finished') player.finish();
    await save();
    onfinish(player.ride.samples.length ? player.ride : null);
  }

  function refresh() {
    if (done) return;
    const before = snap;
    snap = player.tick();
    sampleCount = player.ride.samples.length;
    if (snap.phase === 'finished') {
      if (sound) beep(880, 0.8);
      void finish();
      return;
    }
    if (sound && snap.phase === 'running' && snap.current && before.current) {
      const left = Math.ceil(snap.current.remaining);
      if (snap.current.index !== before.current.index) beep(880, 0.5);
      else if (left <= 3 && left !== Math.ceil(before.current.remaining)) beep(440, 0.15);
    }
    // Save right away when the ride stops, for example on a pause or a lost connection
    const stopped = before.phase === 'running' && snap.phase !== 'running';
    if (stopped || Math.abs(sampleCount - savedAt) >= SAVE_EVERY_SECONDS) {
      savedAt = sampleCount;
      void save();
    }
  }

  function act(action: () => void) {
    action();
    refresh();
  }

  const VOICE_ACTIONS: Record<VoiceCommand, [string, () => void]> = {
    pause: ['Pause', () => player.pause()],
    resume: ['Resume', () => player.resume()],
    skip: ['Skip segment', () => player.skip()],
    harder: ['+5 W', () => player.adjust(5)],
    easier: ['−5 W', () => player.adjust(-5)],
  };
  function onVoice(command: VoiceCommand) {
    if (done) return;
    const [label, action] = VOICE_ACTIONS[command];
    log.add('voice', `Heard: ${label}`);
    act(action);
    beep(660, 0.12);
    heard = label;
    clearTimeout(heardTimer);
    heardTimer = setTimeout(() => (heard = ''), 2500);
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement) return;
    if (e.key === ' ') {
      e.preventDefault();
      act(() => player.togglePause());
    } else if (e.key === '+') act(() => player.adjust(5));
    else if (e.key === '-') act(() => player.adjust(-5));
  }

  onMount(() => {
    let listener: VoiceListener | null = null;
    let closed = false;
    const language = settings.voice;
    if (language !== 'off') {
      // Loaded only when needed: the recognizer is large
      void import('../lib/voice/listener').then(({ VoiceListener }) => {
        if (closed) return;
        listener = new VoiceListener(language, onVoice, (s) => {
          voice = s;
          log.add('voice', s.state === 'error' ? s.message : s.state === 'listening' ? 'Listening' : 'Loading speech model');
        });
        void listener.start();
      });
    }
    // Lets automated tests feed recognized text without a microphone
    const feed = (e: Event) => listener?.heard((e as CustomEvent<string>).detail);
    window.addEventListener('wattever:voice', feed);

    const worker = new Worker(new URL('../lib/ticker.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = refresh;

    let lock: WakeLockSentinel | undefined;
    const keepAwake = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        lock = await navigator.wakeLock.request('screen');
      } catch {
        // Not available everywhere; the ride continues without it.
      }
    };
    void keepAwake();
    document.addEventListener('visibilitychange', keepAwake);
    const leave = () => void save();
    window.addEventListener('pagehide', leave);
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => {
      closed = true;
      listener?.stop();
      clearTimeout(heardTimer);
      window.removeEventListener('wattever:voice', feed);
      worker.terminate();
      void lock?.release();
      void audio.close();
      document.removeEventListener('visibilitychange', keepAwake);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('beforeunload', warn);
    };
  });
</script>

<svelte:window {onkeydown} />

<div class="stack">
  <div class="row">
    <h1>{workout.name}</h1>
    <span class="muted">{trainer.name}</span>
    <span class="spacer"></span>
    {#if trainer instanceof SimulatedTrainer}
      <label class="row"><input type="checkbox" bind:checked={pedaling} onchange={() => (trainer.pedaling = pedaling)} /> Simulator pedals</label>
    {/if}
    <label class="row"><input type="checkbox" bind:checked={sound} /> Sound</label>
  </div>
  {#if voice}
    <p class="voice muted" role="status">
      {#if heard}<strong>🎤 {heard}</strong>
      {:else if voice.state === 'loading'}🎤 Loading voice control …
      {:else if voice.state === 'listening'}🎤 Listening
      {:else if voice.state === 'error'}⚠ {voice.message}{/if}
    </p>
  {/if}

  <div class="banner" class:active={banner} role="status">{banner}</div>
  {#if saveError}<p role="alert">⚠ {saveError}</p>{/if}

  <div class="hero">
    <div class="card"><span>Target</span><b>{snap.target}<small> W</small></b></div>
    <div class="card"><span>Power</span><b>{snap.power}<small> W</small></b></div>
    <div class="card"><span>Segment ends in</span><b>{formatDuration(Math.ceil(snap.current?.remaining ?? 0))}</b></div>
    {#if hasCadence}
      <div class="card cadence {hint ?? ''}" role="status">
        <span>Cadence · {targetCadence ? `target ${targetCadence} rpm` : 'no target'}</span>
        <b>{snap.cadence === null ? '–' : Math.round(snap.cadence)}<small> rpm</small></b>
        <strong>
          {#if hint === 'faster' && targetCadence}▲ Pedal faster, {targetCadence - Math.round(snap.cadence ?? 0)} rpm more
          {:else if hint === 'slower' && targetCadence}▼ Pedal slower, {Math.round(snap.cadence ?? 0) - targetCadence} rpm less
          {:else if hint === 'ok'}✓ On target
          {:else}&nbsp;{/if}
        </strong>
      </div>
    {/if}
  </div>

  <div class="card">
    <Profile segments={workout.segments} samples={player.ride.samples} {sampleCount} cursor={snap.position} height={200} ftp={settings.ftp} />
    <p class="muted next">
      {#if next}
        Next: {startWatts(next)}{next.type === 'ramp' ? ` → ${endWatts(next)}` : ''} W, {formatDuration(next.seconds)}{next.cadence ? `, ${next.cadence} rpm` : ''}
      {:else}
        Last segment
      {/if}
    </p>
  </div>

  <div class="card stats">
    <div><b>{snap.cadence === null ? '–' : Math.round(snap.cadence)}</b><span>rpm</span></div>
    <div><b>{formatKmh(snap.speed)}</b><span>km/h</span></div>
    <div><b>{formatKm(snap.distance, 2)}</b><span>km</span></div>
    <div><b>{formatDuration(Math.floor(snap.elapsed))}</b><span>elapsed</span></div>
    <div><b>{formatDuration(Math.ceil(total - snap.position))}</b><span>remaining</span></div>
  </div>

  <div class="row controls">
    <button class="primary" onclick={() => act(() => player.togglePause())}>{snap.phase === 'paused' ? 'Resume' : 'Pause'}</button>
    <button onclick={() => act(() => player.adjust(-5))}>−5 W</button>
    <button onclick={() => act(() => player.adjust(5))}>+5 W</button>
    {#if snap.offset}<span class="muted">{snap.offset > 0 ? '+' : ''}{snap.offset} W adjusted</span>{/if}
    <span class="spacer"></span>
    <button onclick={() => act(() => player.skip())}>Skip segment</button>
    <button onclick={() => confirm('End the ride?') && finish()}>End ride</button>
  </div>
</div>

<style>
  .hero { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 1rem; }
  .hero .card { display: grid; }
  .hero span { color: var(--muted); }
  .hero b { font-size: clamp(3.5rem, 9vw, 6.5rem); line-height: 1.05; font-weight: 650; }
  .hero small { font-size: 0.35em; font-weight: 500; color: var(--muted); }
  .banner { min-height: 2.75rem; display: grid; place-items: center; border-radius: 8px; font-weight: 600; }
  .banner.active { background: var(--raised); border: 1px solid var(--warning); }
  .next { margin-top: 0.5rem; }
  .voice { min-height: 1.5rem; }
  .voice strong { color: var(--good); }
  .cadence strong { font-size: 1.15rem; min-height: 1.6rem; }
  .cadence.faster, .cadence.slower { box-shadow: inset 0 0 0 2px var(--warning); }
  .cadence.faster strong, .cadence.slower strong { color: var(--warning); }
  .cadence.ok { box-shadow: inset 0 0 0 2px var(--good); }
  .cadence.ok strong { color: var(--good); }
  .controls button { padding: 0.8rem 1.3rem; font-size: 1.1rem; }
</style>
