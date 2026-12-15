import { DRAG_THRESHOLD_PX } from './petPointer';

export interface RowBand {
  readonly top: number;
  readonly bottom: number;
}

export interface ProviderDragState {
  readonly from: number;
  readonly to: number;
  readonly pointerId: number;
  readonly originY: number;
  readonly currentY: number;
  readonly dragging: boolean;
  readonly bands: readonly RowBand[];
}

export interface ReorderKeyInput {
  readonly key: string;
  readonly code?: string;
  readonly altKey: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
}

/**
 * Slot index (`0 .. bands.length - 1`) where the dragged row `from` lands
 * when the pointer is at `pointerY`. Counts how many other enabled rows have
 * a vertical midpoint above `pointerY`, which naturally clamps drags past the
 * top or bottom of the enabled rows.
 */
export function reorderTargetIndex(
  from: number,
  pointerY: number,
  bands: readonly RowBand[],
): number {
  if (
    bands.length < 2 ||
    from < 0 ||
    from >= bands.length ||
    !Number.isFinite(pointerY)
  )
    return from;
  let target = 0;
  for (let index = 0; index < bands.length; index += 1) {
    if (index === from) continue;
    const band = bands[index];
    if (!band || !Number.isFinite(band.top) || !Number.isFinite(band.bottom))
      continue;
    if (pointerY > (band.top + band.bottom) / 2) target += 1;
  }
  return target;
}

export function beginProviderDrag(
  from: number,
  pointerId: number,
  originY: number,
  bands: readonly RowBand[],
): ProviderDragState | null {
  if (
    bands.length < 2 ||
    from < 0 ||
    from >= bands.length ||
    !Number.isFinite(originY)
  )
    return null;
  return {
    from,
    to: from,
    pointerId,
    originY,
    currentY: originY,
    dragging: false,
    bands: bands.map((band) => ({ top: band.top, bottom: band.bottom })),
  };
}

export function updateProviderDrag(
  state: ProviderDragState,
  currentY: number,
): ProviderDragState {
  if (!Number.isFinite(currentY)) return state;
  const dragging =
    state.dragging || Math.abs(currentY - state.originY) >= DRAG_THRESHOLD_PX;
  const to = dragging
    ? reorderTargetIndex(state.from, currentY, state.bands)
    : state.from;
  return { ...state, currentY, dragging, to };
}

const isPureAlt = (event: ReorderKeyInput): boolean =>
  event.altKey && !event.ctrlKey && !event.metaKey;

/**
 * `-1` for Alt/Option+Up, `+1` for Alt/Option+Down, `0` otherwise.
 * Rejects `ctrlKey` (which Windows sets alongside `altKey` for `AltGr` and
 * `Ctrl+Alt+Arrow`) and `metaKey`.
 */
export function providerKeyDelta(event: ReorderKeyInput): -1 | 1 | 0 {
  if (!isPureAlt(event)) return 0;
  if (event.key === 'ArrowUp' || event.code === 'ArrowUp') return -1;
  if (event.key === 'ArrowDown' || event.code === 'ArrowDown') return 1;
  return 0;
}

/** True for `Alt + Left/Right`, which WebView2 otherwise treats as Back/Forward. */
export function isBrowserNavAltArrow(event: ReorderKeyInput): boolean {
  if (!isPureAlt(event)) return false;
  return (
    event.key === 'ArrowLeft' ||
    event.key === 'ArrowRight' ||
    event.code === 'ArrowLeft' ||
    event.code === 'ArrowRight'
  );
}
