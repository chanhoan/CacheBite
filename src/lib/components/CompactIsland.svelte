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
   * names the main limit, opening into a card on hover, a click or an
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
    cardPhase = expanded ? 'open' : 'closed',
    state: surfaceState,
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
    cardPhase?: 'closed' | 'opening' | 'open' | 'closing';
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

  let capsuleEl = $state<HTMLElement | null>(null);
  let cardBodyEl = $state<HTMLElement | null>(null);
  let capsuleSize = $state({ width: 200, height: 44 });
  let cardHeight = $state(0);

  $effect(() => {
    const el = capsuleEl;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        capsuleSize = {
          width: rect.width,
          height: rect.height,
        };
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  });

  $effect(() => {
    const el = cardBodyEl;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.height > 0) {
        cardHeight = Math.ceil(rect.height) + 1;
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  });

  const morph = $derived(cardHeight > 0 && !reducedMotion);
</script>

{#snippet capsuleInner()}
  {#if capsule.spinner}
    <span class="spinner" class:spinning={!reducedMotion} aria-hidden="true"
    ></span>
  {:else if capsule.value !== null}
    <span
      class="num head-value"
      class:dimmed={capsule.dimmed}
      style:color={surfaceState === 'reset'
        ? 'var(--cb-sev-ok)'
        : strong(capsule.valueLevel)}
    >
      {capsule.value}
    </span>
  {/if}
  <div class="capsule-text">
    <span class="capsule-title">{capsule.title}</span>
    {#if capsule.sub}<span class="secondary capsule-sub">
        {capsule.sub}
      </span>{/if}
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
{/snippet}

<div
  class="island"
  class:expanded
  class:lifted
  class:resting={surfaceState === 'resting'}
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
        <span class="trail" aria-hidden="true" style="{trailSide}: -30px">
          · · ·
        </span>
      {/if}
    </div>
  </div>

  {#if expanded}
    <div
      class="card-stage"
      class:morph
      class:align-end={alignEnd}
      class:align-right={biteSide === 'right'}
      style:height={morph ? `${cardHeight}px` : undefined}
      style:--cap-w="{Math.min(300, capsuleSize.width)}px"
      style:--cap-h="{capsuleSize.height}px"
      style:--card-h="{cardHeight}px"
      style:--pill-y="{alignEnd ? -4 : 4}px"
      style:--body-shift-y="{alignEnd ? 10 : -10}px"
      style:--body-close-y="{alignEnd ? 6 : -6}px"
    >
      <section
        class="card glass"
        class:morph
        class:opening={cardPhase === 'opening'}
        class:shown={cardPhase === 'open'}
        class:closing={cardPhase === 'closing'}
        class:reduced={reducedMotion}
        aria-label="Usage"
      >
        {#if morph}
          <div class="morph-capsule" aria-hidden="true">
            {@render capsuleInner()}
          </div>
        {/if}
        <div bind:this={cardBodyEl} class="card-body">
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
                {#if row.meta}<span class="secondary meta">
                    {row.meta}
                  </span>{/if}
              </div>
              {#each row.meters as meter (meter.window)}
                <div class="meter-row">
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
        </div>
      </section>
    </div>
  {:else}
    <div
      class="surface-slot"
      style:justify-content={biteSide === 'left' ? 'flex-start' : 'flex-end'}
    >
      <div
        bind:this={capsuleEl}
        class="capsule glass"
        role="group"
        aria-label={capsule.aria}
      >
        {@render capsuleInner()}
      </div>
    </div>
  {/if}
</div>

<style>
  .island {
    display: inline-flex;
    gap: 2px;
    font-family: var(--cb-font);
    color: var(--cb-label);
    pointer-events: none;
  }
  .island.expanded {
    pointer-events: auto;
  }
  .island.resting {
    opacity: 0.72;
  }
  .island.lifted {
    transform: translateY(-10px);
    filter: drop-shadow(0 14px 18px rgb(0 0 0 / 22%));
  }
  /* Keep the 84 px cell width constant across collapsed and expanded states so
     `window.x` and Bite's X coordinate never shift horizontally during morph.
     Bite still parks 2 px from the card (`walkOffset = 0`), keeping the visible
     Bite + card span at 52 + 2 + 300 = 354 px. */
  .bite-cell {
    display: flex;
    width: 84px;
    flex-shrink: 0;
  }
  .bite-slot {
    position: relative;
    pointer-events: auto;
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
  .head-value.dimmed {
    opacity: 0.45;
  }
  /* Reserves the 300 px horizontal slot while collapsed so expanding/collapsing
     never changes `window.width` or `window.x` on either side of the screen. */
  .surface-slot {
    display: flex;
    align-items: center;
    width: 300px;
    flex-shrink: 0;
    pointer-events: none;
  }
  .capsule {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 44px;
    padding: 0 14px 0 12px;
    border-radius: 22px;
    pointer-events: auto;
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
  .card-stage {
    position: relative;
    width: 300px;
    flex-shrink: 0;
  }
  .card {
    position: relative;
    width: 300px;
    overflow: hidden;
    border-radius: 24px;
    pointer-events: auto;
    opacity: 0;
    transition: opacity 150ms ease;
  }
  .card.opening {
    transition: none;
  }
  .card.shown {
    opacity: 1;
    transition: opacity 180ms ease;
  }
  /* Continuous capsule-to-card morph inside the already-resized transparent window. */
  .card.morph {
    position: absolute;
    top: 0;
    left: 0;
    width: var(--cap-w, 200px);
    height: var(--cap-h, 44px);
    border-radius: 22px;
    opacity: 1;
    transform: translateY(var(--pill-y, 4px));
    transition:
      width 220ms cubic-bezier(0.32, 0.72, 0, 1),
      height 220ms cubic-bezier(0.32, 0.72, 0, 1),
      border-radius 220ms cubic-bezier(0.32, 0.72, 0, 1),
      transform 220ms cubic-bezier(0.32, 0.72, 0, 1);
    will-change: width, height, border-radius, transform;
  }
  .card-stage.align-end .card.morph {
    top: auto;
    bottom: 0;
  }
  .card-stage.align-right .card.morph {
    left: auto;
    right: 0;
  }
  .card.morph.opening {
    transition: none;
  }
  .card.morph.shown {
    width: 300px;
    height: var(--card-h, auto);
    border-radius: 24px;
    transform: translateY(0);
    transition:
      width 320ms cubic-bezier(0.2, 0.9, 0.25, 1),
      height 320ms cubic-bezier(0.2, 0.9, 0.25, 1),
      border-radius 320ms cubic-bezier(0.2, 0.9, 0.25, 1),
      transform 320ms cubic-bezier(0.2, 0.9, 0.25, 1);
  }
  .morph-capsule {
    position: absolute;
    top: 0;
    left: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    width: calc(var(--cap-w, 200px) - 1px);
    height: calc(var(--cap-h, 44px) - 1px);
    padding: 0 14px 0 12px;
    pointer-events: none;
    opacity: 1;
    transition: opacity 130ms ease-out 90ms;
  }
  .card-stage.align-end .morph-capsule {
    top: auto;
    bottom: 0;
  }
  .card-stage.align-right .morph-capsule {
    left: auto;
    right: 0;
  }
  .card.morph.opening .morph-capsule {
    opacity: 1;
    transition: none;
  }
  .card.morph.shown .morph-capsule {
    opacity: 0;
    transition: opacity 110ms ease-out;
  }
  .card-body {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 14px;
    width: 100%;
    padding: 18px;
  }
  /* Fixed width keeps text and meters from reflowing while `.card` stretches. */
  .card.morph .card-body {
    position: absolute;
    top: 0;
    left: 0;
    width: 299px;
    opacity: 0;
    transform: translateY(var(--body-close-y, -6px));
    transition:
      opacity 100ms ease-in,
      transform 140ms ease-in;
    will-change: opacity, transform;
  }
  .card-stage.align-end .card.morph .card-body {
    top: auto;
    bottom: 0;
  }
  .card-stage.align-right .card.morph .card-body {
    left: auto;
    right: 0;
  }
  .card.morph.opening .card-body {
    opacity: 0;
    transform: translateY(var(--body-shift-y, -10px));
    transition: none;
  }
  .card.morph.shown .card-body {
    opacity: 1;
    transform: translateY(0);
    transition:
      opacity 220ms cubic-bezier(0.22, 1, 0.36, 1) 70ms,
      transform 300ms cubic-bezier(0.22, 1, 0.36, 1) 40ms;
  }
  .card.reduced {
    transform: none;
    transition: opacity 150ms ease;
  }
  .card.reduced.opening {
    transform: none;
    transition: none;
  }
  .card.reduced.shown {
    opacity: 1;
    transform: none;
    transition: opacity 180ms ease;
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
</style>
