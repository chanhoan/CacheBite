<script lang="ts" module>
  import type { AmbientCopy } from '../state/usageModel';

  /** Minimal's glow per severity; the tray-only reveal reuses it. */
  export const GLOW: Readonly<Record<AmbientCopy['glow'], string>> = {
    none: 'transparent',
    ok: 'radial-gradient(ellipse at center, rgb(52 199 89 / 38%) 0, transparent 70%)',
    warn: 'radial-gradient(ellipse at center, rgb(255 149 0 / 48%) 0, transparent 70%)',
    critical:
      'radial-gradient(ellipse at center, rgb(255 59 48 / 50%) 0, transparent 70%)',
    reset:
      'radial-gradient(ellipse at center, rgb(52 199 89 / 60%) 0, transparent 72%)',
  };
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * The Minimal style (Ambient artboard): only Bite on the desktop, standing
   * in a glow that is both its severity colour and its home zone. The number
   * itself lives in the tray / menu bar.
   */
  let {
    copy,
    lifted,
    biteLeft,
    walking,
    walkingLeft,
    reducedMotion,
    aria,
    bite,
  }: {
    copy: AmbientCopy;
    lifted: boolean;
    /** Bite's left edge inside the 240 px glow (12…152). */
    biteLeft: number;
    walking: boolean;
    walkingLeft: boolean;
    reducedMotion: boolean;
    aria: string;
    bite: Snippet;
  } = $props();

  const BADGE: Readonly<Record<AmbientCopy['glow'], string>> = {
    none: '#6e6e73',
    ok: 'var(--cb-badge-ok)',
    warn: 'var(--cb-badge-warn)',
    critical: 'var(--cb-badge-critical)',
    reset: 'var(--cb-badge-ok)',
  };
</script>

<div class="ambient" role="group" aria-label={aria}>
  <div
    class="glow"
    aria-hidden="true"
    style:background={GLOW[copy.glow]}
    style:opacity={lifted ? 0.35 : copy.dimmed ? 0.5 : 1}
  ></div>
  {#if walking}
    <span
      class="trail"
      aria-hidden="true"
      style:left="{walkingLeft ? biteLeft + 78 : biteLeft - 30}px"
    >
      · · ·
    </span>
  {/if}
  <div
    class="bite-slot"
    class:animated={!reducedMotion}
    class:lifted
    style:transform="translateX({biteLeft}px){lifted
      ? ' translateY(-14px)'
      : ''}"
  >
    {@render bite()}
  </div>
  {#if copy.badge}
    <span
      class="badge num"
      style:left="{biteLeft + 58}px"
      style:background={BADGE[copy.glow]}
    >
      {copy.badge}
    </span>
  {/if}
</div>

<style>
  .ambient {
    position: relative;
    width: 240px;
    height: 120px;
    font-family: var(--cb-font);
  }
  .glow {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    height: 36px;
    border-radius: 50%;
  }
  .trail {
    position: absolute;
    bottom: 26px;
    font-size: 12px;
    letter-spacing: 3px;
    color: var(--cb-trail);
  }
  .bite-slot {
    position: absolute;
    bottom: 6px;
    left: 0;
  }
  .bite-slot.animated {
    transition: transform var(--walk-ms, 0ms) linear;
  }
  .bite-slot.lifted {
    filter: drop-shadow(0 16px 14px rgb(0 0 0 / 22%));
  }
  .badge {
    position: absolute;
    top: 4px;
    padding: 2px 7px;
    border-radius: 10px;
    color: #ffffff;
    font-size: 11px;
    font-weight: 700;
    white-space: nowrap;
  }
</style>
