<script lang="ts">
  import { formatDuration } from './format';
  import type { Sample } from './ride';
  import { endWatts, positionAt, startWatts, totalSeconds, type Segment } from './workout';
  import { rampStops, ZONES, zoneOf } from './zones';

  interface Props {
    segments: Segment[];
    /** Measured power. The array grows during the ride, so its length serves as the version. */
    samples?: Sample[];
    sampleCount?: number;
    cursor?: number | null;
    selected?: Set<string>;
    onselect?: (id: string, additive: boolean) => void;
    height?: number;
    /** Colors blocks by power zone. Without it, all blocks are blue. */
    ftp?: number;
    /** Shows which color belongs to which zone */
    zoneLegend?: boolean;
  }
  let { segments, samples = [], sampleCount = 0, cursor = null, selected, onselect, height = 220, ftp, zoneLegend = false }: Props = $props();
  const uid = $props.id();

  const pad = { top: 10, right: 8, bottom: 24, left: 44 };
  let width = $state(800);
  let hover = $state<number | null>(null);
  let tipWidth = $state(0);

  const total = $derived(Math.max(1, totalSeconds(segments)));
  const measuredMax = $derived(sampleCount ? samples.reduce((m, s) => Math.max(m, s.power), 0) : 0);
  const peak = $derived(Math.max(100, measuredMax, ...segments.flatMap((s) => [startWatts(s), endWatts(s)])));
  const yStep = $derived(peak > 600 ? 200 : peak > 250 ? 100 : 50);
  const yMax = $derived(Math.ceil((peak * 1.05) / yStep) * yStep);
  const yTicks = $derived(Array.from({ length: yMax / yStep + 1 }, (_, i) => i * yStep));
  const xStep = $derived(
    [10, 30, 60, 120, 300, 600, 900, 1800, 3600].find((s) => (total / s) * 64 <= width - pad.left) ?? 7200,
  );
  const xTicks = $derived(Array.from({ length: Math.floor(total / xStep) + 1 }, (_, i) => i * xStep));

  const plotW = $derived(Math.max(10, width - pad.left - pad.right));
  const base = $derived(height - pad.bottom);
  const x = $derived((t: number) => pad.left + (t / total) * plotW);
  const y = $derived((w: number) => base - (w / yMax) * (base - pad.top));

  const blocks = $derived.by(() => {
    let t = 0;
    return segments.map((s) => {
      const x0 = x(t);
      t += s.seconds;
      // 2 px gap between blocks, while very short segments stay visible
      const x1 = Math.max(x0 + 1, x(t) - 2);
      const from = startWatts(s);
      const to = endWatts(s);
      // Ramps crossing a zone limit get a gradient with hard edges, in chart coordinates
      const stops = ftp && from !== to ? rampStops(from, to, ftp) : null;
      return {
        id: s.id,
        fill: !ftp ? 'var(--plan)' : stops && stops.length > 2 ? `url(#${uid}-${s.id})` : zoneOf(from, ftp).color,
        gradient: stops && stops.length > 2 ? { x0, x1: Math.max(x0 + 1, x(t)), stops } : null,
        hit: { x: x0, width: Math.max(1, x(t) - x0) },
        d: `M${x0},${base}L${x0},${y(startWatts(s))}L${x1},${y(endWatts(s))}L${x1},${base}Z`,
      };
    });
  });

  const line = $derived.by(() => {
    let d = '';
    let prev = -10;
    for (let i = 0; i < sampleCount; i++) {
      const s = samples[i]!;
      d += `${s.position - prev > 2 ? 'M' : 'L'}${x(s.position).toFixed(1)},${y(s.power).toFixed(1)}`;
      prev = s.position;
    }
    return d;
  });

  const tip = $derived.by(() => {
    if (hover === null) return null;
    const p = positionAt(segments, hover);
    if (!p) return null;
    const second = Math.floor(hover) + 1;
    const sample = sampleCount ? samples.find((s) => Math.round(s.position) === second) : undefined;
    const zone = ftp ? `${Math.round((p.watts / ftp) * 100)} % FTP · ${zoneOf(p.watts, ftp).name} ${zoneOf(p.watts, ftp).label}` : '';
    const cadence = p.segment.cadence;
    return { x: x(hover), watts: Math.round(p.watts), index: p.index, length: p.segment.seconds, zone, cadence, power: sample?.power };
  });

  function move(e: PointerEvent & { currentTarget: SVGSVGElement }) {
    const t = ((e.clientX - e.currentTarget.getBoundingClientRect().left - pad.left) / plotW) * total;
    hover = t >= 0 && t < total ? t : null;
  }
</script>

<div class="profile">
  {#if sampleCount || (zoneLegend && ftp)}
    <div class="legend">
      {#if zoneLegend && ftp}
        {#each ZONES as z, i}
          <span><i style:background={z.color}></i>{z.name} {i ? `${ZONES[i - 1]!.upTo + 1}` : '0'}{z.upTo === Infinity ? '+ %' : `–${z.upTo} %`}</span>
        {/each}
      {:else}
        <span><i style="background: var(--plan)"></i>Planned</span>
      {/if}
      {#if sampleCount}<span><i class="line"></i>Measured</span>{/if}
    </div>
  {/if}
  <div class="plot" bind:clientWidth={width}>
    <svg
      {width}
      {height}
      role="img"
      aria-label="Power profile in watts over time"
      onpointermove={move}
      onpointerleave={() => (hover = null)}
    >
      {#each yTicks as w}
        <line x1={pad.left} x2={width - pad.right} y1={y(w)} y2={y(w)} stroke={w ? 'var(--grid)' : 'var(--axis)'} />
        <text x={pad.left - 8} y={y(w) + 4} text-anchor="end">{w}{w === yMax ? ' W' : ''}</text>
      {/each}
      {#each xTicks as t}
        <text x={x(t)} y={height - 6} text-anchor={t === 0 ? 'start' : t === total ? 'end' : 'middle'}>{formatDuration(t)}</text>
      {/each}
      <defs>
        {#each blocks as b (b.id)}
          {#if b.gradient}
            <linearGradient id="{uid}-{b.id}" gradientUnits="userSpaceOnUse" x1={b.gradient.x0} x2={b.gradient.x1} y1="0" y2="0">
              {#each b.gradient.stops as stop}<stop offset={stop.offset} style:stop-color={stop.color} />{/each}
            </linearGradient>
          {/if}
        {/each}
      </defs>
      {#each blocks as b (b.id)}
        <path d={b.d} fill={b.fill} opacity={sampleCount || (selected?.size && !selected.has(b.id)) ? 0.5 : 1} />
        {#if onselect}
          <!-- The table below offers the same selection by keyboard -->
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <rect
            class="hit"
            x={b.hit.x}
            width={b.hit.width}
            y={pad.top}
            height={base - pad.top}
            onclick={(e) => onselect(b.id, e.shiftKey || e.ctrlKey || e.metaKey)}
          />
        {/if}
      {/each}
      {#if line}<path d={line} fill="none" stroke="var(--actual)" stroke-width="2" stroke-linejoin="round" />{/if}
      {#if cursor !== null}
        <line x1={x(cursor)} x2={x(cursor)} y1={pad.top} y2={base} stroke="var(--ink)" stroke-width="2" />
      {/if}
      {#if tip}
        <line class="cross" x1={tip.x} x2={tip.x} y1={pad.top} y2={base} stroke="var(--muted)" />
      {/if}
    </svg>
    {#if tip && hover !== null}
      <!-- Keep the whole tooltip inside the chart, also at the edges -->
      <div class="tip" bind:clientWidth={tipWidth} style:left="{Math.min(Math.max(tip.x, tipWidth / 2 + 2), width - tipWidth / 2 - 2)}px">
        <b>{tip.watts} W</b>{#if tip.power !== undefined}&nbsp;· measured <b>{tip.power} W</b>{/if}
        {#if tip.zone}&nbsp;· {tip.zone}{/if}
        {#if tip.cadence}<div>Target cadence <b>{tip.cadence} rpm</b></div>{/if}
        <div class="muted">Segment {tip.index + 1} · length {formatDuration(tip.length)} · at {formatDuration(hover)}</div>
      </div>
    {/if}
  </div>
</div>

<style>
  .plot { position: relative; min-width: 0; overflow: hidden; }
  svg { display: block; }
  text { fill: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
  .hit { fill: transparent; cursor: pointer; }
  .cross { pointer-events: none; }
  .tip {
    position: absolute;
    top: 4px;
    transform: translateX(-50%);
    background: var(--raised);
    border: 1px solid var(--axis);
    border-radius: 6px;
    padding: 0.3rem 0.6rem;
    font-size: 0.85rem;
    white-space: nowrap;
    pointer-events: none;
  }
  .legend { display: flex; gap: 1rem; font-size: 0.85rem; color: var(--muted); margin-bottom: 0.4rem; }
  .legend i { display: inline-block; width: 12px; height: 12px; border-radius: 3px; margin-right: 0.4rem; vertical-align: -1px; }
  .legend i.line { height: 2px; vertical-align: 4px; background: var(--actual); }
</style>
