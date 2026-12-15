import { describe, expect, it } from 'vitest';
import {
  beginProviderDrag,
  isBrowserNavAltArrow,
  providerKeyDelta,
  reorderTargetIndex,
  updateProviderDrag,
  type RowBand,
} from './providerReorder';

const THREE_ROWS: readonly RowBand[] = [
  { top: 0, bottom: 44 },
  { top: 44, bottom: 88 },
  { top: 88, bottom: 132 },
];

describe('provider reorder target math', () => {
  it('moves a row down across sibling midpoints', () => {
    expect(reorderTargetIndex(0, 65, THREE_ROWS)).toBe(0);
    expect(reorderTargetIndex(0, 67, THREE_ROWS)).toBe(1);
    expect(reorderTargetIndex(0, 111, THREE_ROWS)).toBe(2);
  });

  it('moves a row up across sibling midpoints', () => {
    expect(reorderTargetIndex(2, 67, THREE_ROWS)).toBe(2);
    expect(reorderTargetIndex(2, 65, THREE_ROWS)).toBe(1);
    expect(reorderTargetIndex(2, 21, THREE_ROWS)).toBe(0);
  });

  it('clamps drags above the first row or past the last enabled row', () => {
    expect(reorderTargetIndex(0, 500, THREE_ROWS)).toBe(2);
    expect(reorderTargetIndex(2, -100, THREE_ROWS)).toBe(0);
    expect(reorderTargetIndex(1, 21, THREE_ROWS)).toBe(0);
    expect(reorderTargetIndex(1, 66, THREE_ROWS)).toBe(1);
    expect(reorderTargetIndex(1, 120, THREE_ROWS)).toBe(2);
  });

  it('returns the starting index for empty, single, out-of-range, or non-finite input', () => {
    expect(reorderTargetIndex(0, 50, [])).toBe(0);
    expect(reorderTargetIndex(0, 50, [{ top: 0, bottom: 44 }])).toBe(0);
    expect(reorderTargetIndex(-1, 50, THREE_ROWS)).toBe(-1);
    expect(reorderTargetIndex(5, 50, THREE_ROWS)).toBe(5);
    expect(reorderTargetIndex(1, Number.NaN, THREE_ROWS)).toBe(1);
    expect(
      reorderTargetIndex(0, 100, [
        { top: 0, bottom: 44 },
        { top: Number.NaN, bottom: 88 },
        { top: 88, bottom: 132 },
      ]),
    ).toBe(0);
  });
});

describe('provider pointer drag state', () => {
  it('refuses to start a drag with fewer than two rows or invalid origin', () => {
    expect(beginProviderDrag(0, 1, 20, [{ top: 0, bottom: 44 }])).toBeNull();
    expect(beginProviderDrag(-1, 1, 20, THREE_ROWS)).toBeNull();
    expect(beginProviderDrag(3, 1, 20, THREE_ROWS)).toBeNull();
    expect(beginProviderDrag(0, 1, Number.NaN, THREE_ROWS)).toBeNull();
  });

  it('waits for the four-pixel threshold and updates target immutably', () => {
    const started = beginProviderDrag(2, 7, 110, THREE_ROWS);
    expect(started).not.toBeNull();

    const jitter = updateProviderDrag(started!, 106.1);
    expect(jitter.dragging).toBe(false);
    expect(jitter.to).toBe(2);

    const threshold = updateProviderDrag(jitter, 106);
    expect(threshold.dragging).toBe(true);
    expect(threshold.to).toBe(2);

    const movedToTop = updateProviderDrag(threshold, 10);
    expect(movedToTop.dragging).toBe(true);
    expect(movedToTop.to).toBe(0);
    expect(started?.to).toBe(2);
    expect(updateProviderDrag(movedToTop, Number.POSITIVE_INFINITY)).toBe(
      movedToTop,
    );
  });
});

describe('provider keyboard reorder mapping', () => {
  it('maps pure Alt/Option + ArrowUp/Down via key or code', () => {
    expect(providerKeyDelta({ key: 'ArrowUp', altKey: true })).toBe(-1);
    expect(providerKeyDelta({ key: 'ArrowDown', altKey: true })).toBe(1);
    expect(
      providerKeyDelta({ key: 'Unidentified', code: 'ArrowUp', altKey: true }),
    ).toBe(-1);
    expect(
      providerKeyDelta({
        key: 'Unidentified',
        code: 'ArrowDown',
        altKey: true,
      }),
    ).toBe(1);
  });

  it('ignores non-Alt presses, AltGr (Ctrl+Alt), Meta+Alt, and other keys', () => {
    expect(providerKeyDelta({ key: 'ArrowUp', altKey: false })).toBe(0);
    expect(
      providerKeyDelta({ key: 'ArrowUp', altKey: true, ctrlKey: true }),
    ).toBe(0);
    expect(
      providerKeyDelta({ key: 'ArrowDown', altKey: true, metaKey: true }),
    ).toBe(0);
    expect(providerKeyDelta({ key: 'ArrowLeft', altKey: true })).toBe(0);
    expect(providerKeyDelta({ key: 'Enter', altKey: true })).toBe(0);
  });

  it('identifies pure Alt + Left/Right browser navigation shortcuts', () => {
    expect(isBrowserNavAltArrow({ key: 'ArrowLeft', altKey: true })).toBe(true);
    expect(isBrowserNavAltArrow({ key: 'ArrowRight', altKey: true })).toBe(
      true,
    );
    expect(
      isBrowserNavAltArrow({
        key: 'Unidentified',
        code: 'ArrowLeft',
        altKey: true,
      }),
    ).toBe(true);
    expect(
      isBrowserNavAltArrow({ key: 'ArrowLeft', altKey: true, ctrlKey: true }),
    ).toBe(false);
    expect(isBrowserNavAltArrow({ key: 'ArrowUp', altKey: true })).toBe(false);
    expect(isBrowserNavAltArrow({ key: 'ArrowRight', altKey: false })).toBe(
      false,
    );
  });
});
