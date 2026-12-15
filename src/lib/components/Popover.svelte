<script lang="ts">
  import type { Snippet } from 'svelte';
  import HostSection from './HostSection.svelte';
  import type { HostItem, VolumeRow } from '../state/hostModel';
  import type { Level, PopoverCopy } from '../state/usageModel';

  /**
   * The one detail view for every style (Popover artboard): 340 wide, height
   * follows content. Closes only by ✕, double-clicking Bite, or the hotkey.
   */
  let {
    copy,
    host,
    volumes,
    bite,
    onClose,
    onRefresh,
    onSettings,
    embedded = false,
  }: {
    copy: PopoverCopy;
    host: readonly HostItem[];
    volumes: readonly VolumeRow[];
    bite: Snippet;
    onClose: () => void;
    onRefresh: () => void;
    onSettings: () => void;
    /**
     * Inside the tray-only reveal: Minimal's Bite already stands above, so the
     * header drops its own, and the shared surface carries the shadow.
     */
    embedded?: boolean;
  } = $props();

  const sev = (value: Level) => `var(--cb-sev-${value})`;
  const strong = (value: Level) => `var(--cb-strong-${value})`;
</script>

<div class="popover pop" class:embedded>
  <div class="header">
    {#if !embedded}{@render bite()}{/if}
    <div class="titles">
      <strong>{copy.title}</strong>
      <span class="secondary subtitle">{copy.subtitle}</span>
    </div>
    {#if !embedded}<button
        type="button"
        class="close"
        aria-label="Close"
        onclick={onClose}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18"></path>
        </svg>
      </button>{/if}
  </div>

  {#if copy.loading}
    {#each copy.tiles as tile (tile.provider)}
      <div class="skeleton" aria-hidden="true">
        <div class="sk-title"></div>
        <div class="sk-bar"></div>
        <div class="sk-bar"></div>
      </div>
    {/each}
  {:else}
    {#each copy.tiles as tile (tile.provider)}
      <section
        class="tile"
        aria-label="{tile.name} usage"
        style:opacity={tile.dimmed ? 0.55 : 1}
      >
        <div class="lead">
          <span class="name">
            <span
              class="dot"
              style:width="8px"
              style:height="8px"
              style:background={tile.dot}
            ></span>{tile.name}
          </span>
          {#if tile.big && tile.bigLabel}
            <span class="num big" style:color={strong(tile.big.level)}>
              {tile.big.shownPercent}%
            </span>
            <span class="secondary small nowrap">{tile.bigLabel}</span>
            {#if tile.status}<span class="secondary small nowrap">
                {tile.status}
              </span>{/if}
          {:else if tile.meta}
            <span class="secondary small">{tile.meta}</span>
          {/if}
        </div>
        {#if tile.big}
          <div class="meters">
            {#each tile.meters as meter (meter.window)}
              <div class="meter-block">
                <div class="meter-head">
                  <span class="secondary">{meter.label}</span>
                  <span class="num strong-text">{meter.text}</span>
                </div>
                <div class="meter bar">
                  <span
                    style:width="{meter.shownPercent}%"
                    style:background={sev(meter.level)}
                  ></span>
                </div>
                <span class="secondary reset">{meter.reset}</span>
              </div>
            {/each}
          </div>
        {:else}
          <div class="notes">
            {#if tile.note}<span class="note">{tile.note}</span>{/if}
            {#if tile.command}<code>{tile.command}</code>{/if}
          </div>
        {/if}
      </section>
    {/each}
  {/if}

  <HostSection items={host} {volumes} />

  <div class="actions">
    <button type="button" class="action" onclick={onRefresh}>
      <svg viewBox="0 0 24 24" aria-hidden="true" class="icon refresh">
        <path d="M20 12a8 8 0 1 1-2.34-5.66"></path><path d="M20 4v5h-5"></path>
      </svg>Refresh now
    </button>
    <button type="button" class="action" onclick={onSettings}>
      <svg viewBox="0 0 24 24" aria-hidden="true" class="icon gear">
        <circle cx="12" cy="12" r="3"></circle><path
          d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"
        ></path>
      </svg>Settings
    </button>
  </div>
</div>

<style>
  .popover {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 340px;
    max-width: 100%;
    padding: 14px;
    border-radius: 24px;
    font-family: var(--cb-font);
    color: var(--cb-label);
  }
  /* Tray only: one surface with Minimal's Bite above — no own rounding,
     border or shadow, and the ✕ lives at the surface's top. */
  .popover.embedded {
    padding-top: 4px;
    border: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
  }
  .secondary {
    color: var(--cb-secondary);
  }
  .nowrap {
    white-space: nowrap;
  }
  .header {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 2px 2px 2px 4px;
  }
  .titles {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    line-height: 1.3;
  }
  .titles strong {
    font-size: 14px;
  }
  .subtitle {
    font-size: 12px;
  }
  .close {
    display: flex;
    align-self: flex-start;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    flex-shrink: 0;
    border: 0;
    border-radius: 16px;
    background: var(--cb-chip);
    cursor: pointer;
  }
  .close svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: var(--cb-label);
    stroke-width: 2;
    stroke-linecap: round;
  }
  .skeleton {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px;
    border-radius: 16px;
    background: var(--cb-tile);
  }
  .sk-title {
    width: 40%;
    height: 12px;
    border-radius: 6px;
    background: var(--cb-track);
  }
  .sk-bar {
    height: 6px;
    border-radius: 3px;
    background: var(--cb-track);
  }
  .tile {
    display: grid;
    grid-template-columns: 104px minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    padding: 12px 14px;
    border-radius: 16px;
    background: var(--cb-tile);
  }
  .lead {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .name {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
  }
  .big {
    font-size: 24px;
    font-weight: 700;
    letter-spacing: -0.02em;
    white-space: nowrap;
  }
  .small {
    font-size: 11px;
  }
  .meters {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .meter-block {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .meter-head {
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    white-space: nowrap;
  }
  .strong-text {
    font-weight: 600;
  }
  .bar {
    height: 6px;
    border-radius: 3px;
  }
  .bar > span {
    border-radius: 3px;
  }
  .reset {
    font-size: 10px;
  }
  .notes {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .note {
    font-size: 12px;
    line-height: 1.45;
  }
  code {
    align-self: flex-start;
    padding: 3px 8px;
    border-radius: 6px;
    background: var(--cb-chip);
    font-family: var(--cb-mono);
    font-size: 11px;
  }
  .actions {
    display: flex;
    gap: 8px;
    padding-top: 2px;
  }
  .action {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 36px;
    border: 0;
    border-radius: 12px;
    background: var(--cb-chip);
    color: var(--cb-label);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
  }
  .action:focus-visible,
  .close:focus-visible {
    outline: 2px solid var(--cb-accent);
    outline-offset: 2px;
  }
  .icon {
    width: 15px;
    height: 15px;
    fill: none;
    stroke: currentColor;
    stroke-linecap: round;
  }
  .icon.refresh {
    stroke-width: 1.9;
    stroke-linejoin: round;
  }
  .icon.gear {
    stroke-width: 1.8;
  }
</style>
