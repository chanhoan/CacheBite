<script lang="ts">
  import type { Snippet } from 'svelte';
  import BiteSprite from './BiteSprite.svelte';
  import { GLOW } from './MinimalAmbient.svelte';
  import type { PetManifest } from '../assets/manifest';
  import type { Clip } from '../motion/biteMotion';
  import type { AmbientCopy } from '../state/usageModel';

  /**
   * Minimal → Tray only: Bite is off the desktop, so the popover arrives with
   * it. Minimal's glow and Bite sit above the usual popover, and the whole
   * surface grows out of the tray corner in one motion (a Dynamic Island) —
   * down from the macOS menu bar, up from the Windows taskbar. Bite is already
   * there as it opens and greets at once. Reduced motion shows it in place.
   */
  let {
    revealKey,
    edge,
    glow,
    manifest,
    assetBaseUrl,
    reducedMotion,
    onClose,
    closing = false,
    children,
  }: {
    /** Bumped on every tray open; replays the reveal and the greeting. */
    revealKey: number;
    /** Where the tray sits: the reveal grows away from it. */
    edge: 'top' | 'bottom';
    glow: AmbientCopy['glow'];
    manifest: PetManifest | null;
    assetBaseUrl: string;
    reducedMotion: boolean;
    onClose: () => void;
    /** Folding back into the island before the window hides. */
    closing?: boolean;
    children: Snippet;
  } = $props();

  let clip = $state<Clip>('idle');
  $effect(() => {
    if (revealKey > 0) clip = 'happy';
  });
</script>

{#key revealKey}
  <div
    class="reveal"
    class:animated={revealKey > 0 && !reducedMotion && !closing}
    class:closing={closing && !reducedMotion}
    class:from-bottom={edge === 'bottom'}
  >
    <div class="ambient">
      <button type="button" class="close" aria-label="Close" onclick={onClose}>
        <svg viewBox="0 0 24 24" aria-hidden="true"
          ><path d="M6 6l12 12M18 6L6 18"></path></svg
        >
      </button>
      <div class="glow" aria-hidden="true" style:background={GLOW[glow]}></div>
      <div class="bite" aria-hidden="true">
        <BiteSprite
          {clip}
          size={96}
          {manifest}
          {assetBaseUrl}
          {reducedMotion}
          onclipend={() => (clip = 'idle')}
        />
      </div>
    </div>
    {@render children()}
  </div>
{/key}

<style>
  .reveal {
    width: 340px;
    max-width: 100%;
    overflow: hidden;
    border-radius: 24px;
    background: var(--cb-pop-bg);
    filter: drop-shadow(0 18px 30px rgb(0 0 0 / 18%));
  }
  .ambient {
    position: relative;
    height: 120px;
  }
  .close {
    position: absolute;
    top: 14px;
    right: 14px;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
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
  .close:focus-visible {
    outline: 2px solid var(--cb-accent);
    outline-offset: 2px;
  }
  .glow {
    position: absolute;
    left: 50%;
    bottom: 8px;
    width: 240px;
    height: 36px;
    margin-left: -120px;
    border-radius: 50%;
  }
  .bite {
    position: absolute;
    left: 50%;
    bottom: 12px;
    margin-left: -48px;
  }
  /* One motion from the tray item's own rect (the popover's right edge sits
     16 / 18 px past the item: `window::TRAY_RIGHT_OVERHANG`) to the full
     surface — TrayOnly artboard: 420 ms spring open, 90 ms fade-in. */
  .animated {
    animation:
      from-top 420ms cubic-bezier(0.32, 1.18, 0.5, 1) both,
      fade-in 90ms ease both;
  }
  .animated.from-bottom {
    animation-name: from-bottom, fade-in;
  }
  @keyframes from-top {
    from {
      clip-path: inset(0 16px calc(100% - 22px) calc(100% - 78px) round 6px);
    }
    to {
      clip-path: inset(0 0 0 0 round 24px);
    }
  }
  @keyframes from-bottom {
    from {
      clip-path: inset(calc(100% - 32px) 18px 0 calc(100% - 85px) round 6px);
    }
    to {
      clip-path: inset(0 0 0 0 round 24px);
    }
  }
  /* Closing reverses the reveal into the island: 260 ms ease-in. */
  .closing {
    animation: to-top 260ms cubic-bezier(0.4, 0, 0.2, 1) both;
  }
  .closing.from-bottom {
    animation-name: to-bottom;
  }
  @keyframes to-top {
    to {
      clip-path: inset(0 16px calc(100% - 22px) calc(100% - 78px) round 6px);
      opacity: 0;
    }
  }
  @keyframes to-bottom {
    to {
      clip-path: inset(calc(100% - 32px) 18px 0 calc(100% - 85px) round 6px);
      opacity: 0;
    }
  }
  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }
</style>
