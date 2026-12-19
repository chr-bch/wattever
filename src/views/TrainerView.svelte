<script lang="ts">
  import { onMount } from 'svelte';
  import { download } from '../lib/format';
  import { FtmsTrainer } from '../lib/ftms';
  import type { Reading, Trainer } from '../lib/trainer';

  interface Props {
    trainer: Trainer | null;
    connecting: boolean;
    error: string;
    onconnect: () => void;
    onsimulate: (speedup: number) => void;
    ondisconnect: () => void;
  }
  let { trainer, connecting, error, onconnect, onsimulate, ondisconnect }: Props = $props();

  const supported = 'bluetooth' in navigator;
  let reading = $state.raw<Reading | null>(null);
  let log = $state.raw<string[]>([]);
  let target = $state(100);
  let sent = $state<number | null>(null);

  onMount(() => {
    const timer = setInterval(() => {
      reading = trainer?.reading() ?? null;
      log = trainer instanceof FtmsTrainer ? trainer.log.slice(-200).reverse() : [];
    }, 250);
    return () => clearInterval(timer);
  });

  function send(watts: number) {
    if (!Number.isFinite(watts)) return;
    target = watts;
    sent = watts;
    trainer?.setTarget(watts);
  }
</script>

<div class="stack">
  <h1>Trainer</h1>
  {#if !trainer}
    <section class="card stack">
      <h2>Connect Kickr</h2>
      {#if supported}
        <p class="muted">Plug in the Kickr, pedal briefly, and close Zwift and the Wahoo app on all devices.</p>
        <div><button class="primary" disabled={connecting} onclick={onconnect}>{connecting ? 'Connecting …' : 'Connect'}</button></div>
      {:else}
        <p>⚠ This browser does not support Web Bluetooth.</p>
        <p class="muted">
          Use Chrome, Edge, Opera, Vivaldi or Brave. On Linux, enable
          <code>chrome://flags/#enable-experimental-web-platform-features</code> (with your browser's prefix, such as
          <code>vivaldi://</code>) and restart the browser. In Brave, also enable <code>brave://flags/#brave-web-bluetooth-api</code>.
        </p>
      {/if}
      {#if error}<p role="alert">⚠ {error}</p>{/if}
    </section>
    <section class="card stack">
      <h2>Try it without a trainer</h2>
      <p class="muted">The simulator pedals exactly what the workout asks for. With 30×, time runs faster.</p>
      <div class="row">
        <button onclick={() => onsimulate(1)}>Simulator</button>
        <button onclick={() => onsimulate(30)}>Simulator 30×</button>
      </div>
    </section>
  {:else}
    <section class="card stack">
      <div class="row">
        <h2>{trainer.name}</h2>
        <span class="spacer"></span>
        <button onclick={ondisconnect}>Disconnect</button>
      </div>
      <div class="stats">
        <div><b>{reading ? `${reading.power} W` : '–'}</b><span>Power</span></div>
        <div><b>{reading?.cadence != null ? Math.round(reading.cadence) : '–'}</b><span>rpm</span></div>
        <div><b>{sent === null ? '–' : `${sent} W`}</b><span>last target set</span></div>
      </div>
      <div class="row">
        {#each [100, 150, 200] as w}<button onclick={() => send(w)}>{w} W</button>{/each}
        <input type="number" min="0" max="1000" step="5" aria-label="Target power in watts" bind:value={target} />
        <button class="primary" onclick={() => send(target)}>Set target</button>
      </div>
      <p class="muted">Test: pedal steadily and switch between 100 and 150 W. The resistance should follow within a few seconds.</p>
    </section>
  {/if}
  {#if trainer instanceof FtmsTrainer}
    {@const t = trainer}
    <section class="card stack">
      <div class="row">
        <h2>Log</h2>
        <span class="spacer"></span>
        <button onclick={() => download('kickr-log.txt', t.log.join('\n'), 'text/plain')}>Download</button>
      </div>
      <pre>{log.join('\n')}</pre>
    </section>
  {/if}
</div>

<style>
  pre { margin: 0; max-height: 20rem; overflow: auto; font-size: 0.8rem; color: var(--muted); }
  input { width: 6rem; }
</style>
