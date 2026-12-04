import type { DesktopStyle } from '../contracts/domain';

/**
 * How Bite picks its next clip and where it may walk (States & motion
 * artboard, PRD Phase 5 requirements 4 and 5). Pure: randomness is injected,
 * so the rules are pinned by tests rather than by watching the pet.
 */

export type Clip =
  | 'idle'
  | 'walk_left'
  | 'walk_right'
  | 'sit'
  | 'sleep'
  | 'click'
  | 'drag'
  | 'warn'
  | 'critical'
  | 'happy'
  | 'nibble';

export type WalkClip = 'walk_left' | 'walk_right';

/** Clips that play once and hand back to the loop that was running. */
export const ONE_SHOT_CLIPS: ReadonlySet<Clip> = new Set([
  'click',
  'happy',
  'nibble',
]);

/** "every 8–20 s pick at random: idle 35%, sit 15%, sleep 15%, …" */
export const RANDOM_WEIGHTS = {
  idle: 35,
  sit: 15,
  sleep: 15,
  walk_left: 10,
  walk_right: 10,
  nibble: 10,
  happy: 5,
} as const satisfies Partial<Record<Clip, number>>;

export const PICK_INTERVAL_MS = { min: 8_000, max: 20_000 } as const;
/** "No input for 5 min → sleep until the pointer moves." */
export const IDLE_SLEEP_MS = 5 * 60_000;
/** The Bite preview's walking pace (0.065 px/ms). */
export const WALK_SPEED_PX_PER_MS = 0.065;
/** Below this much room a walk would barely move: it leaves the draw. */
export const MIN_WALK_PX = 8;
/** "warn loops, with an occasional sit" — the sit weight from the random draw. */
export const WARN_SIT_CHANCE = 0.15;

/** Where Bite may stand, as a range of its offset in pixels. */
export interface HomeZone {
  readonly min: number;
  readonly max: number;
}

/** Bite's size per style (Island 52, Shelf 60, Ambient 76). */
export const BITE_SIZE: Readonly<Record<DesktopStyle, number>> = {
  compact: 52,
  full: 60,
  minimal: 76,
};

/**
 * The home zone per style:
 * - Compact: next to the capsule — the gap grows from 2 px to 34 px.
 * - Full: along the widget's top edge, 16 px in from either corner.
 * - Minimal: inside the 240 px glow, 12 px in from either end.
 */
export function homeZone(style: DesktopStyle, widgetWidth: number): HomeZone {
  switch (style) {
    case 'compact':
      return { min: 0, max: 32 };
    case 'full':
      return { min: 16, max: Math.max(16, widgetWidth - 16 - BITE_SIZE.full) };
    case 'minimal':
      return { min: 12, max: 240 - 12 - BITE_SIZE.minimal };
  }
}

export interface MotionContext {
  readonly mood: 'sleep' | 'idle' | 'warn' | 'critical';
  readonly refreshing: boolean;
  readonly justReset: boolean;
  readonly interacting: 'click' | 'drag' | null;
  readonly idleMs: number;
  /** Settings → Let Bite wander. */
  readonly wander: boolean;
  readonly reducedMotion: boolean;
  readonly position: number;
  readonly zone: HomeZone;
}

const room = (position: number, clip: WalkClip, zone: HomeZone): number =>
  clip === 'walk_left' ? position - zone.min : zone.max - position;

/**
 * The next clip, by the artboard's rules in order: your gesture, then a
 * critical or warning limit, then a refresh or a reset, then five idle minutes,
 * then a weighted draw.
 *
 * In the draw the two walks share their 20 % by where Bite stands — the further
 * from an edge, the likelier the walk toward it — so random walks pull back to
 * the middle and a walk toward a wall it is already against never comes up.
 */
export function pickNextClip(ctx: MotionContext, random: () => number): Clip {
  if (ctx.interacting) return ctx.interacting;
  if (ctx.mood === 'critical') return 'critical';
  if (ctx.mood === 'warn') return random() < WARN_SIT_CHANCE ? 'sit' : 'warn';
  if (ctx.refreshing) return 'nibble';
  if (ctx.justReset) return 'happy';
  // No usage yet (first launch): "First launch · Bite: sleep" (States table).
  if (ctx.mood === 'sleep') return 'sleep';
  if (ctx.idleMs >= IDLE_SLEEP_MS) return 'sleep';
  const span = ctx.zone.max - ctx.zone.min;
  const leftShare = span > 0 ? (ctx.position - ctx.zone.min) / span : 0.5;
  const walkTotal = RANDOM_WEIGHTS.walk_left + RANDOM_WEIGHTS.walk_right;
  const canWalk = ctx.wander && !ctx.reducedMotion;
  const walkWeight = (clip: WalkClip, share: number) =>
    canWalk && room(ctx.position, clip, ctx.zone) >= MIN_WALK_PX
      ? walkTotal * share
      : 0;
  const weights: readonly [Clip, number][] = [
    ['idle', RANDOM_WEIGHTS.idle],
    ['sit', RANDOM_WEIGHTS.sit],
    ['sleep', RANDOM_WEIGHTS.sleep],
    ['walk_left', walkWeight('walk_left', leftShare)],
    ['walk_right', walkWeight('walk_right', 1 - leftShare)],
    ['nibble', RANDOM_WEIGHTS.nibble],
    ['happy', RANDOM_WEIGHTS.happy],
  ];
  const total = weights.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * total;
  for (const [clip, weight] of weights) {
    if (roll < weight) return clip;
    roll -= weight;
  }
  return 'idle';
}

/**
 * Where a walk ends: at least `MIN_WALK_PX` away and never past the zone, so a
 * walk always moves and never plays in place. Call only for a walk
 * `pickNextClip` returned — it guarantees the room.
 */
export function walkTarget(
  position: number,
  clip: WalkClip,
  zone: HomeZone,
  random: () => number,
): number {
  const available = room(position, clip, zone);
  const distance =
    available <= MIN_WALK_PX
      ? available
      : MIN_WALK_PX + random() * (available - MIN_WALK_PX);
  const target =
    clip === 'walk_left' ? position - distance : position + distance;
  return Math.min(zone.max, Math.max(zone.min, target));
}

/** The pause before the next pick: 8–20 s. */
export const nextPickDelay = (random: () => number): number =>
  PICK_INTERVAL_MS.min +
  random() * (PICK_INTERVAL_MS.max - PICK_INTERVAL_MS.min);

/** Thresholds whose upward crossing opens the Compact card (decision D1). */
export const AUTO_OPEN_THRESHOLDS = [80, 90] as const;
/** How long an alert keeps the card open. */
export const AUTO_OPEN_MS = 6_000;

/**
 * Whether the tightest limit just rose past 80 % or past 90 % used. A crossing
 * needs a previous reading: a limit that is already high at launch is shown by
 * the capsule's colour, not by springing the card open.
 */
export function autoOpenCrossed(
  previousUsed: number | null,
  nextUsed: number | null,
): boolean {
  if (previousUsed === null || nextUsed === null) return false;
  return AUTO_OPEN_THRESHOLDS.some(
    (threshold) => previousUsed < threshold && nextUsed >= threshold,
  );
}
