<script lang="ts">
  import type { PetManifest } from '../assets/manifest';
  import { resolveAnimationById } from '../assets/resolver';
  import { ONE_SHOT_CLIPS, type Clip } from '../motion/biteMotion';
  import { frameAt, stillIndex } from '../motion/clipPlayer';

  /**
   * Plays one of Bite's clips (Mascot artboard). Under "reduce motion" every
   * clip shows its still frame instead. One-shot clips (`click`, `happy`,
   * `nibble`) report their end through `onclipend` so the stage can hand back
   * to the loop that was running.
   */
  let {
    clip,
    size,
    manifest,
    assetBaseUrl,
    reducedMotion,
    onclipend,
  }: {
    clip: Clip;
    size: number;
    manifest: PetManifest | null;
    assetBaseUrl: string;
    reducedMotion: boolean;
    onclipend?: (clip: Clip) => void;
  } = $props();

  const frames = $derived.by((): readonly string[] => {
    if (!manifest) return [];
    try {
      const resolved = resolveAnimationById(manifest, assetBaseUrl, clip);
      return resolved.type === 'image' ? [resolved.source] : resolved.sources;
    } catch {
      return [];
    }
  });
  const frameDurationMs = $derived.by(() => {
    const animation = manifest?.animations[clip] ?? manifest?.animations.idle;
    return animation?.type === 'frames' ? animation.frameDurationMs : 83;
  });

  let index = $state(0);

  $effect(() => {
    const count = frames.length;
    const current = clip;
    const duration = frameDurationMs;
    if (reducedMotion || count <= 1) {
      index = stillIndex(current, count);
      if (ONE_SHOT_CLIPS.has(current)) {
        // A still one-shot still has to end, or the stage would wait forever.
        const timer = setTimeout(() => onclipend?.(current), count * duration);
        return () => clearTimeout(timer);
      }
      return;
    }
    index = 0;
    let tick = 0;
    const oneShot = ONE_SHOT_CLIPS.has(current);
    const timer = setInterval(() => {
      tick += 1;
      const next = frameAt(count, tick * duration, duration, oneShot);
      index = next.index;
      if (next.done) {
        clearInterval(timer);
        onclipend?.(current);
      }
    }, duration);
    return () => clearInterval(timer);
  });
</script>

<div
  class="bite"
  role="img"
  aria-label="Bite, {clip}"
  style:width="{size}px"
  style:height="{size}px"
>
  {#if frames.length > 0}
    <img
      alt=""
      src={frames[Math.min(index, frames.length - 1)]}
      draggable="false"
    />
  {/if}
</div>

<style>
  .bite {
    flex-shrink: 0;
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
    pointer-events: none;
    user-select: none;
  }
</style>
