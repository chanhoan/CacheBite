import type { Clip } from './biteMotion';

/**
 * The frame a clip shows `elapsedMs` after it started. Loops wrap; one-shot
 * clips hold their last frame and report `done` so the player can hand back
 * to the loop that was running.
 */
export function frameAt(
  frameCount: number,
  elapsedMs: number,
  frameDurationMs: number,
  oneShot: boolean,
): { readonly index: number; readonly done: boolean } {
  if (frameCount <= 0) return { index: 0, done: true };
  const tick = Math.max(
    0,
    Math.floor(elapsedMs / Math.max(1, frameDurationMs)),
  );
  if (!oneShot) return { index: tick % frameCount, done: false };
  return {
    index: Math.min(tick, frameCount - 1),
    done: tick >= frameCount,
  };
}

/**
 * The still frame shown under "reduce motion" (the Bite preview's `posters`):
 * a frame inside the clip that reads as that clip on its own.
 */
const STILL_INDEX: Readonly<Partial<Record<Clip, number>>> = {
  click: 2,
  happy: 5,
  nibble: 12,
};

export const stillIndex = (clip: Clip, frameCount: number): number =>
  Math.min(STILL_INDEX[clip] ?? 0, Math.max(0, frameCount - 1));
