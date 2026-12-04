import { describe, expect, it } from 'vitest';
import {
  IDLE_SLEEP_MS,
  MIN_WALK_PX,
  autoOpenCrossed,
  homeZone,
  nextPickDelay,
  pickNextClip,
  walkTarget,
  type MotionContext,
} from './biteMotion';

/** Deterministic LCG so the 1,000-step walk is reproducible. */
const seeded = (seed: number) => {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 2 ** 32;
    return state / 2 ** 32;
  };
};

const zone = homeZone('minimal', 240);
const base: MotionContext = {
  mood: 'idle',
  refreshing: false,
  justReset: false,
  interacting: null,
  idleMs: 0,
  wander: true,
  reducedMotion: false,
  position: (zone.min + zone.max) / 2,
  zone,
};

const draws = (ctx: MotionContext, count: number, seed = 1) => {
  const random = seeded(seed);
  return Array.from({ length: count }, () => pickNextClip(ctx, random));
};

describe('home zones', () => {
  it('matches each style’s range', () => {
    expect(homeZone('minimal', 240)).toEqual({ min: 12, max: 152 });
    expect(homeZone('full', 360)).toEqual({ min: 16, max: 284 });
    expect(homeZone('compact', 0)).toEqual({ min: 0, max: 32 });
  });
});

describe('clip choice', () => {
  it('follows the artboard’s priority order', () => {
    expect(
      pickNextClip(
        { ...base, interacting: 'drag', mood: 'critical' },
        Math.random,
      ),
    ).toBe('drag');
    expect(
      pickNextClip(
        { ...base, mood: 'critical', refreshing: true },
        Math.random,
      ),
    ).toBe('critical');
    expect(pickNextClip({ ...base, mood: 'warn' }, () => 0.5)).toBe('warn');
    expect(pickNextClip({ ...base, mood: 'warn' }, () => 0.1)).toBe('sit');
    expect(
      pickNextClip({ ...base, refreshing: true, justReset: true }, Math.random),
    ).toBe('nibble');
    expect(pickNextClip({ ...base, justReset: true }, Math.random)).toBe(
      'happy',
    );
    expect(pickNextClip({ ...base, idleMs: IDLE_SLEEP_MS }, Math.random)).toBe(
      'sleep',
    );
    // No data yet (first launch) keeps Bite asleep, but a refresh still nibbles.
    expect(pickNextClip({ ...base, mood: 'sleep' }, Math.random)).toBe('sleep');
    expect(
      pickNextClip({ ...base, mood: 'sleep', refreshing: true }, Math.random),
    ).toBe('nibble');
  });

  it('never draws a walk toward the edge Bite stands against', () => {
    const atLeft = draws({ ...base, position: zone.min }, 10_000);
    const atRight = draws({ ...base, position: zone.max }, 10_000);
    expect(atLeft).not.toContain('walk_left');
    expect(atRight).not.toContain('walk_right');
    expect(atLeft).toContain('walk_right');
    expect(atRight).toContain('walk_left');
  });

  it('weights walks toward the middle', () => {
    const nearLeft = draws({ ...base, position: zone.min + 20 }, 10_000);
    const right = nearLeft.filter((clip) => clip === 'walk_right').length;
    const left = nearLeft.filter((clip) => clip === 'walk_left').length;
    expect(right).toBeGreaterThan(left * 3);
  });

  it('keeps Bite still when wandering is off or motion is reduced', () => {
    for (const ctx of [
      { ...base, wander: false },
      { ...base, reducedMotion: true },
    ]) {
      const clips = draws(ctx, 5_000);
      expect(clips).not.toContain('walk_left');
      expect(clips).not.toContain('walk_right');
    }
  });

  it('draws roughly the artboard’s weights from the middle', () => {
    const clips = draws(base, 20_000, 7);
    const share = (clip: string) =>
      clips.filter((entry) => entry === clip).length / clips.length;
    expect(share('idle')).toBeCloseTo(0.35, 1);
    expect(share('happy')).toBeCloseTo(0.05, 1);
    expect(share('walk_left') + share('walk_right')).toBeCloseTo(0.2, 1);
  });
});

describe('walking', () => {
  it('always moves, and never past the zone, over 1,000 random steps', () => {
    for (const style of ['minimal', 'full', 'compact'] as const) {
      const homes = homeZone(style, 360);
      const random = seeded(42);
      let position = homes.min;
      for (let step = 0; step < 1_000; step += 1) {
        const clip = pickNextClip({ ...base, zone: homes, position }, random);
        if (clip !== 'walk_left' && clip !== 'walk_right') continue;
        const target = walkTarget(position, clip, homes, random);
        expect(Math.abs(target - position)).toBeGreaterThanOrEqual(MIN_WALK_PX);
        expect(target).toBeGreaterThanOrEqual(homes.min);
        expect(target).toBeLessThanOrEqual(homes.max);
        position = target;
      }
    }
  });

  it('cuts a walk to the room that is left', () => {
    expect(walkTarget(zone.min + 10, 'walk_left', zone, () => 1)).toBe(
      zone.min,
    );
    expect(walkTarget(zone.max - 5, 'walk_right', zone, () => 1)).toBe(
      zone.max,
    );
  });

  it('waits 8 to 20 seconds between picks', () => {
    expect(nextPickDelay(() => 0)).toBe(8_000);
    expect(nextPickDelay(() => 1)).toBe(20_000);
  });
});

describe('Compact auto-open (D1)', () => {
  it('opens on each upward crossing of 80 % and 90 %', () => {
    expect(autoOpenCrossed(79, 81)).toBe(true);
    expect(autoOpenCrossed(81, 85)).toBe(false);
    expect(autoOpenCrossed(85, 91)).toBe(true);
    expect(autoOpenCrossed(null, 95)).toBe(false);
    expect(autoOpenCrossed(95, 60)).toBe(false);
    expect(autoOpenCrossed(60, null)).toBe(false);
  });
});
