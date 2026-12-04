<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HostItem } from '../state/hostModel';
  import type {
    CapsuleCopy,
    CardCopy,
    Level,
    SurfaceState,
  } from '../state/usageModel';

  /**
   * The Compact style (Island artboard): Bite beside a glass capsule that
   * names the tightest limit, opening into a card on hover, a click or an
   * alert. The capsule sits on Bite's screen-centre side (Placement rule 5);
   * Bite's own cell is 32 px wider than Bite so walking never resizes the
   * window.
   */
  let {
    capsule,
    card,
    dots,
    host,
    expanded,
    state,
    lifted,
    biteSide,
    alignEnd,
    walkOffset,
    walking,
    reducedMotion,
    bite,
    onCardClick,
  }: {
    capsule: CapsuleCopy;
    card: CardCopy;
    dots: readonly (Level | null)[];
    host: readonly HostItem[];
    expanded: boolean;
    state: SurfaceState;
    lifted: boolean;
    /** Which side of the capsule Bite stands on. */
    biteSide: 'left' | 'right';
    /** Bite at the bottom of a card that grew upward. */
    alignEnd: boolean;
    /** 0–32: how far Bite has walked away from the capsule. */
    walkOffset: number;
    walking: boolean;
    reducedMotion: boolean;
    bite: Snippet;
    onCardClick: () => void;
  } = $props();

  const sev = (value: Level | null) =>
    value === null ? 'var(--cb-nodata)' : `var(--cb-sev-${value})`;
  const strong = (value: Level) => `var(--cb-strong-${value})`;
  /** The trail sits on the side Bite is walking away from. */
  const trailSide = $derived(biteSide === 'left' ? 'right' : 'left');
</script>

<div
  class="island"
  class:lifted
  class:resting={state === 'resting'}
  style:flex-direction={biteSide === 'left' ? 'row' : 'row-reverse'}
  style:align-items={expanded
    ? alignEnd
      ? 'flex-end'
      : 'flex-start'
    : 'center'}
>
  <div
    class="bite-cell"
    class:expanded
    style:justify-content={biteSide === 'left' ? 'flex-end' : 'flex-start'}
  >
    <div
      class="bite-slot"
      class:animated={!reducedMotion}
      style:transform="translateX({biteSide === 'left'
        ? -walkOffset
        : walkOffset}px)"
    >
      {@render bite()}
      {#if walking}
        <span class="trail" aria-hidden="true" style="{trailSide}: -30px"
          >· · ·</span
        >
      {/if}
    </div>
  </div>

  {#if expanded}
    <section
      class="card glass"
      class:grow={!reducedMotion}
      class:fade={reducedMotion}
      style:transform-origin="{biteSide}
      {alignEnd ? 'bottom' : 'top'}"
      aria-label="Usage"
    >
      <button
        type="button"
        class="card-hit"
        aria-label="Open details"
        onclick={onCardClick}
      ></button>
      <div class="head">
        <h2>{card.title}</h2>
        <span class="secondary sub">{card.subtitle}</span>
      </div>
      {#each card.rows as row (row.provider)}
        <div class="row" style:opacity={row.dimmed ? 0.45 : 1}>
          <div class="row-head">
            <span
              class="dot"
              style:width="8px"
              style:height="8px"
              style:background={row.dot}
            ></span>
            <span class="name">{row.name}</span>
            {#if row.meta}<span class="secondary meta">{row.meta}</span>{/if}
          </div>
          {#each row.meters as meter (meter.window)}
            <div class="meter-row">
              <span class="secondary label"
                >{meter.window === 'session' ? '5-hour' : 'Weekly'}</span
              >
              <div class="meter bar">
                <span
                  style:width="{meter.shownPercent}%"
                  style:background={sev(meter.level)}
                ></span>
              </div>
              <span class="num value">{meter.shownPercent}%</span>
            </div>
          {/each}
          {#if row.note}<span class="secondary note">{row.note}</span>{/if}
        </div>
      {/each}
      <div class="hair"></div>
      <div class="host">
        {#each host as item (item.label)}
          <div class="host-item">
            <div class="host-head">
              <span class="secondary host-label">{item.label}</span>
              <span class="num host-value">{item.text}</span>
            </div>
            <div class="meter host-bar">
              <span
                style:width="{item.widthPercent}%"
                style:background={sev(item.level ?? 'ok')}
              ></span>
            </div>
          </div>
        {/each}
      </div>
    </section>
  {:else}
    <div class="capsule glass" role="group" aria-label={capsule.aria}>
      {#if capsule.spinner}
        <span class="spinner" class:spinning={!reducedMotion} aria-hidden="true"
        ></span>
      {:else if capsule.value !== null}
        <span
          class="num head-value"
          class:dimmed={capsule.dimmed}
          style:color={state === 'reset'
            ? 'var(--cb-sev-ok)'
            : strong(capsule.valueLevel)}>{capsule.value}</span
        >
      {/if}
      <div class="capsule-text">
        <span class="capsule-title">{capsule.title}</span>
        {#if capsule.sub}<span class="secondary capsule-sub">{capsule.sub}</span
          >{/if}
      </div>
      {#if dots.length > 1}
        <div class="dots" aria-hidden="true">
          {#each dots as dot, index (index)}
            <span
              class="dot"
              style:width="8px"
              style:height="8px"
              style:background={sev(dot)}
            ></span>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .island {
    display: inline-flex;
    gap: 2px;
    font-family: var(--cb-font);
    color: var(--cb-label);
  }
  .island.resting {
    opacity: 0.72;
  }
  .island.lifted {
    transform: translateY(-10px);
    filter: drop-shadow(0 14px 18px rgb(0 0 0 / 22%));
  }
  /* The card has no walking room: Bite sits 2 px from it (Island 52 + 2 + 300). */
  .bite-cell.expanded {
    width: 52px;
  }
  .head-value.dimmed {
    opacity: 0.45;
  }
  .bite-cell {
    display: flex;
    width: 84px;
    flex-shrink: 0;
  }
  .bite-slot {
    position: relative;
  }
  .bite-slot.animated {
    transition: transform var(--walk-ms, 0ms) linear;
  }
  .trail {
    position: absolute;
    top: 22px;
    font-size: 12px;
    letter-spacing: 2px;
    color: var(--cb-secondary);
  }
  .secondary {
    color: var(--cb-secondary);
  }
  .capsule {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 44px;
    padding: 0 14px 0 12px;
    border-radius: 22px;
  }
  .head-value {
    font-size: 20px;
    font-weight: 700;
    letter-spacing: -0.02em;
    white-space: nowrap;
  }
  .spinner {
    width: 18px;
    height: 18px;
    border: 2px solid var(--cb-track);
    border-top-color: var(--cb-label);
    border-radius: 50%;
  }
  .spinner.spinning {
    animation: spin 0.9s linear infinite;
  }
  .capsule-text {
    display: flex;
    flex-direction: column;
    line-height: 1.2;
  }
  .capsule-title {
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
  }
  .capsule-sub {
    font-size: 11px;
    white-space: nowrap;
  }
  .dots {
    display: flex;
    gap: 4px;
    padding-left: 8px;
    border-left: 0.5px solid var(--cb-hair);
  }
  .card {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 14px;
    width: 300px;
    padding: 18px;
    border-radius: 24px;
  }
  .card.grow {
    animation: grow 220ms cubic-bezier(0.16, 1, 0.3, 1);
  }
  .card.fade {
    animation: fade 180ms ease;
  }
  .card-hit {
    position: absolute;
    inset: 0;
    border: 0;
    border-radius: 24px;
    background: transparent;
    cursor: pointer;
  }
  .head {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }
  .sub {
    font-size: 12px;
  }
  .row {
    display: flex;
    flex-direction: column;
    gap: 6px;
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
  .meter-row {
    display: grid;
    grid-template-columns: 46px minmax(0, 1fr) 40px;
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
  .hair {
    height: 0.5px;
    background: var(--cb-hair);
  }
  .host {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }
  .host-item {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .host-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
  }
  .host-label {
    font-size: 11px;
  }
  .host-value {
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
  }
  .host-bar {
    height: 4px;
    border-radius: 2px;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @keyframes grow {
    from {
      opacity: 0;
      transform: scale(0.92);
    }
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
</style>
