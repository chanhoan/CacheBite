<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HostItem } from '../state/hostModel';
  import type { Level, ShelfCopy, SurfaceState } from '../state/usageModel';

  /**
   * The Full style (Shelf artboard): one glass widget, always on, Bite perched
   * on its top edge. One provider shows a big number with two bars; two or
   * three show a column each with two vertical capsules.
   */
  let {
    copy,
    host,
    state,
    lifted,
    loading,
    biteLeft,
    walking,
    walkingLeft,
    reducedMotion,
    bite,
  }: {
    copy: ShelfCopy;
    host: readonly HostItem[];
    state: SurfaceState;
    lifted: boolean;
    loading: boolean;
    /** Bite's offset from the widget's left edge (home zone 16…width-76). */
    biteLeft: number;
    walking: boolean;
    walkingLeft: boolean;
    reducedMotion: boolean;
    bite: Snippet;
  } = $props();

  /** Shelf `widthPx`: 220 / 240 / 360. */
  const WIDTH = [220, 240, 360] as const;
  const count = $derived(copy.columns.length);
  const single = $derived(count === 1 ? (copy.columns[0] ?? null) : null);
  const width = $derived(WIDTH[Math.min(3, Math.max(1, count)) - 1] ?? 360);
  const sev = (value: Level) => `var(--cb-sev-${value})`;
  const strong = (value: Level) => `var(--cb-strong-${value})`;
  const hostColor = (value: Level | null) =>
    value === 'warn' || value === 'critical' ? sev(value) : 'var(--cb-label)';
</script>

<div
  class="shelf"
  class:lifted
  class:resting={state === 'resting'}
  style:width="{width}px"
>
  <div
    class="bite-slot"
    class:animated={!reducedMotion}
    style:transform="translateX({biteLeft}px)"
  >
    {@render bite()}
  </div>
  {#if walking}
    <span
      class="trail"
      aria-hidden="true"
      style:left="{walkingLeft ? biteLeft + 68 : biteLeft - 28}px"
    >
      · · ·
    </span>
  {/if}
  <section class="glass panel" aria-label="Usage">
    {#if single}
      {@const column = single}
      <div class="single">
        <div class="row-head">
          <span
            class="dot"
            style:width="8px"
            style:height="8px"
            style:background={column.dot}
          ></span>
          <span class="name">{column.name}</span>
          {#if column.meta}<span class="secondary meta">
              {column.meta}
            </span>{/if}
        </div>
        {#if column.big && column.bigLabel}
          <div class="big-line">
            <span class="num big" style:color={strong(column.big.level)}>
              {column.big.shownPercent}%
            </span>
            <span class="secondary big-label">{column.bigLabel}</span>
          </div>
          {#each column.meters as meter (meter.window)}
            <div class="bar-row">
              <span class="secondary label">
                {meter.window === 'session' ? '5-hour' : 'Weekly'}
              </span>
              <div class="meter bar">
                <span
                  style:width="{meter.shownPercent}%"
                  style:background={sev(meter.level)}
                ></span>
              </div>
              <span class="num value">{meter.shownPercent}%</span>
            </div>
          {/each}
        {:else if loading}
          <div class="skeleton-bar" aria-hidden="true"></div>
          <div class="skeleton-bar" aria-hidden="true"></div>
        {/if}
        {#if column.note}<span class="secondary note">{column.note}</span>{/if}
      </div>
    {:else}
      <div
        class="columns"
        style:grid-template-columns="repeat({count}, minmax(0, 1fr))"
      >
        {#each copy.columns as column (column.provider)}
          <div class="column" style:opacity={column.dimmed ? 0.45 : 1}>
            <span class="column-name">
              <span
                class="dot"
                style:width="7px"
                style:height="7px"
                style:background={column.dot}
              ></span>{column.name}
            </span>
            {#if column.meters.length > 0}
              <div class="caps">
                {#each column.meters as meter (meter.window)}
                  <div class="cap">
                    <div class="meter vertical">
                      <span
                        style:height="{meter.shownPercent}%"
                        style:background={sev(meter.level)}
                      ></span>
                    </div>
                    <span class="num value">{meter.shownPercent}%</span>
                    <span class="secondary short">
                      {meter.window === 'session' ? '5H' : 'WK'}
                    </span>
                  </div>
                {/each}
              </div>
            {:else if column.note}
              <div class="column-note secondary">{column.note}</div>
            {:else}
              <div class="caps" aria-hidden="true">
                <div class="meter vertical"></div>
                <div class="meter vertical"></div>
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
    <div class="hair"></div>
    {#if copy.banner}
      <div
        class="banner"
        style:color={copy.bannerIsReset
          ? 'var(--cb-sev-ok)'
          : 'var(--cb-secondary)'}
      >
        {copy.banner}
      </div>
    {/if}
    <div class="footer secondary">
      {#each host as item (item.label)}
        <span class="num">
          {item.label}
          <strong style:color={hostColor(item.level)}>{item.text}</strong>
        </span>
      {/each}
      {#if copy.footer}<span>{copy.footer}</span>{/if}
    </div>
  </section>
</div>

<style>
  .shelf {
    position: relative;
    padding-top: 44px;
    font-family: var(--cb-font);
    color: var(--cb-label);
  }
  .shelf.resting {
    opacity: 0.78;
  }
  .shelf.lifted {
    transform: translateY(-10px);
    filter: drop-shadow(0 16px 20px rgb(0 0 0 / 30%));
  }
  .bite-slot {
    position: absolute;
    top: 0;
    left: 0;
    z-index: 1;
  }
  .bite-slot.animated {
    transition: transform var(--walk-ms, 0ms) linear;
  }
  .trail {
    position: absolute;
    top: 30px;
    font-size: 12px;
    letter-spacing: 3px;
    color: var(--cb-secondary);
  }
  .secondary {
    color: var(--cb-secondary);
  }
  .panel {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px 16px 12px;
    border-radius: 24px;
  }
  .single {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .row-head {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .name {
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
  }
  .meta {
    margin-left: auto;
    font-size: 11px;
    white-space: nowrap;
  }
  .big-line {
    display: flex;
    align-items: baseline;
    gap: 6px;
  }
  .big {
    font-size: 34px;
    font-weight: 700;
    letter-spacing: -0.03em;
    white-space: nowrap;
  }
  .big-label {
    font-size: 12px;
    white-space: nowrap;
  }
  .bar-row {
    display: grid;
    grid-template-columns: 48px minmax(0, 1fr) 36px;
    align-items: center;
    gap: 8px;
  }
  .label {
    font-size: 11px;
    white-space: nowrap;
  }
  .bar {
    height: 6px;
    border-radius: 3px;
  }
  .bar > span {
    border-radius: 3px;
  }
  .value {
    font-size: 12px;
    font-weight: 600;
    text-align: right;
    white-space: nowrap;
  }
  .note {
    font-size: 12px;
  }
  .skeleton-bar {
    height: 6px;
    border-radius: 3px;
    background: var(--cb-track);
  }
  .columns {
    display: grid;
    gap: 10px;
  }
  .column {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }
  .column-name {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
  }
  .caps {
    display: flex;
    align-items: flex-end;
    gap: 8px;
  }
  .cap {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
  }
  .vertical {
    position: relative;
    width: 16px;
    height: 72px;
    border-radius: 8px;
  }
  .vertical > span {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
  }
  .short {
    font-size: 9px;
  }
  .column-note {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 104px;
    font-size: 11px;
    line-height: 1.35;
    text-align: center;
  }
  .hair {
    height: 0.5px;
    background: var(--cb-hair);
  }
  .banner {
    font-size: 12px;
    font-weight: 600;
  }
  .footer {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    font-size: 11px;
    white-space: nowrap;
  }
</style>
