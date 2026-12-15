import {
  PROVIDER_DOT,
  PROVIDER_NAME,
  type DisplayAs,
  type Provider,
  type ProviderSelection,
  type UnavailableReason,
} from '../contracts/domain';
import {
  CLI_NAME,
  SIGN_IN_COMMAND,
  systemGuidance,
} from '../components/systemGuidance';
import { derivePetUiState, type ProviderState } from './engine';

/**
 * The one usage model every v2 surface reads: the Compact capsule and card, the
 * Full widget, the Minimal glow and tray, and the popover.
 *
 * Copy and rules are lifted from the design artifact's `renderVals` (Island,
 * Shelf, Ambient, Popover) and its States table. Colour always follows the
 * share *used*; the number follows the user's reading (`displayAs`).
 */

export type Level = 'ok' | 'warn' | 'critical';
export type WindowKey = 'session' | 'weekly';
export type RowStatus =
  | 'active'
  | 'stale'
  | 'offline'
  | 'auth'
  | 'no_quota'
  | 'not_installed'
  | 'error'
  | 'loading';

export interface UsageMeter {
  readonly window: WindowKey;
  readonly usedPercent: number;
  /** What the number shows: share left or share used. */
  readonly shownPercent: number;
  readonly level: Level;
  readonly resetsAt: string | null;
}

export interface UsageRow {
  readonly provider: Provider;
  readonly name: string;
  readonly dot: string;
  /** Plan name, or the Antigravity model group. */
  readonly meta: string | null;
  readonly status: RowStatus;
  readonly meters: readonly UsageMeter[];
  readonly worst: UsageMeter | null;
  readonly ageMs: number | null;
}

export interface Tightest {
  readonly provider: Provider;
  readonly name: string;
  readonly meter: UsageMeter;
}

/** What the backend last said about each provider, beside its engine state. */
export interface ProviderInput {
  readonly state: ProviderState;
  /** Kept because the engine folds `no_quota` and `not_installed` together. */
  readonly unavailableReason: UnavailableReason | null;
}

const MINUTE_MS = 60_000;

/** Island/Shelf/Popover `lvl`: ≥ 90 % used is critical, ≥ 70 % warns. */
export const level = (usedPercent: number): Level =>
  usedPercent >= 90 ? 'critical' : usedPercent >= 70 ? 'warn' : 'ok';

export const shown = (usedPercent: number, displayAs: DisplayAs): number =>
  displayAs === 'remaining' ? 100 - usedPercent : usedPercent;

/** `left` or `used`, the word that follows every number. */
export const readingWord = (displayAs: DisplayAs): string =>
  displayAs === 'remaining' ? 'left' : 'used';

/** `5-hour` / `weekly` as the titles spell them. */
export const windowName = (window: WindowKey): string =>
  window === 'session' ? '5-hour' : 'weekly';

/** `5-hour` / `Weekly` as the meter labels spell them. */
export const meterLabel = (window: WindowKey): string =>
  window === 'session' ? '5-hour' : 'Weekly';

const clampPercent = (value: number): number =>
  Math.round(Math.min(100, Math.max(0, value)));

/** Time until a reset: `12m`, `1h 12m`, `2d 4h`, or `now`. */
export function resetIn(isoTimestamp: string | null, nowMs: number): string {
  const target = isoTimestamp === null ? Number.NaN : Date.parse(isoTimestamp);
  if (!Number.isFinite(target)) return '—';
  const minutes = Math.floor((target - nowMs) / MINUTE_MS);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/** `2 min`, `1 hr` — the popover and card spelling of an age. */
export function ageLong(ageMs: number): string {
  const minutes = Math.max(1, Math.floor(ageMs / MINUTE_MS));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr`;
}

/** `2m`, `1h` — the capsule and widget spelling of an age. */
export function ageShort(ageMs: number): string {
  const minutes = Math.max(1, Math.floor(ageMs / MINUTE_MS));
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h`;
}

/** One provider's state as the surfaces name it. */
export const providerStatus = (
  input: ProviderInput,
  nowMs: number,
): RowStatus => {
  const ui = derivePetUiState(input.state, nowMs);
  switch (ui.system) {
    case 'auth_required':
      return 'auth';
    case 'unavailable':
      return input.unavailableReason === 'no_quota'
        ? 'no_quota'
        : 'not_installed';
    case 'loading':
      return 'loading';
    case 'error':
      return 'error';
    case 'offline':
      return 'offline';
    case 'active':
      // The backend keeps the last snapshot through a network failure; that is
      // the popover's "You're offline", not merely stale numbers.
      if (input.state.snapshot?.failureClass === 'network') return 'offline';
      return ui.stale ? 'stale' : 'active';
  }
};

const hasNumbers = (status: RowStatus): boolean =>
  status === 'active' || status === 'stale' || status === 'offline';

/** The larger of the two windows; the weekly wins a tie (Popover/Shelf rule). */
const worstOf = (meters: readonly UsageMeter[]): UsageMeter | null =>
  meters.reduce<UsageMeter | null>(
    (worst, meter) =>
      worst === null || meter.usedPercent >= worst.usedPercent ? meter : worst,
    null,
  );

/**
 * One row per selected provider, in the user's order. A provider whose CLI is
 * not installed is left out (States table: "hidden"); if that would leave
 * nothing, the first selection stays so the surfaces always describe one.
 */
export function buildRows(
  inputs: Readonly<Record<Provider, ProviderInput>>,
  selection: ProviderSelection,
  displayAs: DisplayAs,
  antigravityGroup: string | null,
  nowMs: number,
): readonly UsageRow[] {
  const rows = selection.map((provider): UsageRow => {
    const input = inputs[provider];
    const snapshot = input.state.snapshot;
    const status = providerStatus(input, nowMs);
    const meters: UsageMeter[] = [];
    if (snapshot && hasNumbers(status)) {
      for (const window of ['session', 'weekly'] as const) {
        const reading = snapshot[window];
        if (!reading) continue;
        const usedPercent = clampPercent(reading.usedPercent);
        meters.push({
          window,
          usedPercent,
          shownPercent: shown(usedPercent, displayAs),
          level: level(usedPercent),
          resetsAt: reading.resetsAt,
        });
      }
    }
    const captured = snapshot ? Date.parse(snapshot.capturedAt) : Number.NaN;
    return {
      provider,
      name: PROVIDER_NAME[provider],
      dot: PROVIDER_DOT[provider],
      meta:
        provider === 'antigravity'
          ? // The sampled group, which can differ from the saved one.
            (snapshot?.group ??
            antigravityGroup ??
            snapshot?.groups?.[0] ??
            null)
          : (snapshot?.planType ?? null),
      status,
      meters,
      worst: worstOf(meters),
      ageMs: Number.isFinite(captured) ? Math.max(0, nowMs - captured) : null,
    };
  });
  const visible = rows.filter((row) => row.status !== 'not_installed');
  return visible.length > 0 ? visible : rows.slice(0, 1);
}

/** The tightest limit across every row with numbers; ties keep the earlier row. */
export function tightest(rows: readonly UsageRow[]): Tightest | null {
  return rows.reduce<Tightest | null>((best, row) => {
    if (!row.worst) return best;
    if (best && row.worst.usedPercent <= best.meter.usedPercent) return best;
    return { provider: row.provider, name: row.name, meter: row.worst };
  }, null);
}

/**
 * The top-most visible selected provider's worst window, or `null` when it
 * has no numbers yet. Never falls back to a lower-ranked provider.
 */
export function primaryLimit(rows: readonly UsageRow[]): Tightest | null {
  const first = rows[0];
  if (!first?.worst) return null;
  return { provider: first.provider, name: first.name, meter: first.worst };
}

/** Bite's mood: the top-most selected provider's worst window, or asleep with none. */
export function biteMood(
  rows: readonly UsageRow[],
): 'sleep' | 'idle' | 'warn' | 'critical' {
  const top = primaryLimit(rows);
  if (!top) return 'sleep';
  const used = top.meter.usedPercent;
  return used >= 90 ? 'critical' : used >= 70 ? 'warn' : 'idle';
}

/** The freshest age among rows with numbers, for "updated … ago". */
export function freshestAge(rows: readonly UsageRow[]): number | null {
  const ages = rows
    .filter((row) => row.worst && row.ageMs !== null)
    .map((row) => row.ageMs as number);
  return ages.length > 0 ? Math.min(...ages) : null;
}

/** What the overlay is doing right now, which overrides the resting copy. */
export type SurfaceState = 'normal' | 'refreshing' | 'reset' | 'resting';

/** The window that just reset, for the 4-second "full again" moment. */
export interface ResetMoment {
  readonly provider: Provider;
  readonly window: WindowKey;
}

const providerCount = (count: number): string =>
  `${count} ${count === 1 ? 'provider' : 'providers'}`;

const errorNote = (row: UsageRow): string | null =>
  row.status === 'error' ? systemGuidance('error', row.provider) : null;

// ---------------------------------------------------------------- Compact ---

export interface CapsuleCopy {
  /** `null` when there is no number: a spinner or a no-data note instead. */
  readonly value: string | null;
  /** Only while refreshing or checking; a no-data note has no spinner. */
  readonly spinner: boolean;
  /** States table: "Stale / offline → number dimmed". */
  readonly dimmed: boolean;
  readonly valueLevel: Level;
  readonly title: string;
  readonly sub: string | null;
  readonly aria: string;
}

/** One short word per no-data state, for the capsule and card title (E2). */
const SHORT_STATE: Partial<Record<RowStatus, string>> = {
  auth: 'Sign in needed',
  no_quota: 'No quota for this sign-in',
  not_installed: 'Not installed',
  offline: 'Offline',
  error: 'Could not fetch usage',
};

/** "Claude · Sign in needed" when the main provider has no numbers and is not loading. */
const primaryNoDataTitle = (first: UsageRow | undefined): string | null => {
  if (!first || first.status === 'loading') return null;
  const word = SHORT_STATE[first.status];
  return word ? `${first.name} · ${word}` : null;
};

/** "Claude · Sign in needed" when no provider has numbers and none is loading. */
const noDataTitle = (rows: readonly UsageRow[]): string | null => {
  if (rows.some((row) => row.status === 'loading')) return null;
  const first = rows[0];
  const word = first ? SHORT_STATE[first.status] : undefined;
  return first && word ? `${first.name} · ${word}` : null;
};

/** The Compact capsule at rest (Island `headValue`/`headTitle`/`headSub`). */
export function capsuleCopy(
  rows: readonly UsageRow[],
  displayAs: DisplayAs,
  state: SurfaceState,
  reset: ResetMoment | null,
  nowMs: number,
): CapsuleCopy {
  const first = rows[0];
  const top = primaryLimit(rows);
  const word = readingWord(displayAs);
  const dimmed = first?.status === 'stale' || first?.status === 'offline';
  const aria = top
    ? `Main limit: ${top.name} ${windowName(top.meter.window)}, ${top.meter.shownPercent} percent ${word}`
    : 'Checking your limits';
  if (state === 'refreshing')
    return {
      value: null,
      spinner: true,
      dimmed: false,
      valueLevel: 'ok',
      title: 'Refreshing…',
      sub: `Reading ${providerCount(rows.length)}`,
      aria,
    };
  if (state === 'reset' && reset)
    return {
      value: '100%',
      spinner: false,
      dimmed: false,
      valueLevel: 'ok',
      title: `${PROVIDER_NAME[reset.provider]} ${windowName(reset.window)} reset`,
      sub: 'full again · just now',
      aria,
    };
  if (!top) {
    const title = primaryNoDataTitle(first);
    return title
      ? {
          value: null,
          spinner: false,
          dimmed: false,
          valueLevel: 'ok',
          title,
          sub: 'Open for details',
          aria: title,
        }
      : {
          value: null,
          spinner: true,
          dimmed: false,
          valueLevel: 'ok',
          title: 'Checking…',
          sub: null,
          aria,
        };
  }
  const value = `${top.meter.shownPercent}%`;
  if (state === 'resting')
    return {
      value,
      spinner: false,
      dimmed,
      valueLevel: top.meter.level,
      title: 'All limits fine',
      sub: 'Bite is napping',
      aria,
    };
  return {
    value,
    spinner: false,
    dimmed,
    valueLevel: top.meter.level,
    title: `${top.name} · ${windowName(top.meter.window)}`,
    sub: `${word} · resets in ${resetIn(top.meter.resetsAt, nowMs)}`,
    aria,
  };
}

export interface CardRow {
  readonly provider: Provider;
  readonly name: string;
  readonly dot: string;
  readonly meta: string | null;
  readonly dimmed: boolean;
  readonly meters: readonly UsageMeter[];
  readonly note: string | null;
}

export interface CardCopy {
  readonly title: string;
  readonly subtitle: string;
  readonly rows: readonly CardRow[];
}

const CARD_NOTE: Partial<Record<RowStatus, string>> = {
  no_quota: 'No subscription quota for this sign-in',
  auth: 'Sign in needed',
  offline: 'Offline',
};

/** The Compact card (Island expanded). */
export function cardCopy(rows: readonly UsageRow[]): CardCopy {
  const top = tightest(rows);
  const used = top?.meter.usedPercent ?? 0;
  const lead = top ? `${top.name} ${windowName(top.meter.window)}` : '';
  const age = freshestAge(rows);
  const noData = top ? null : noDataTitle(rows);
  return {
    title:
      noData ??
      (used >= 90
        ? `${lead} is almost out`
        : used >= 70
          ? `${lead} is getting low`
          : 'Plenty left'),
    subtitle: `${providerCount(rows.length)} · updated ${ageLong(age ?? 0)} ago`,
    rows: rows.map((row) => ({
      provider: row.provider,
      name: row.name,
      dot: row.dot,
      meta:
        row.status === 'stale' && row.ageMs !== null
          ? `stale · ${ageShort(row.ageMs)}`
          : row.meta,
      dimmed: row.status === 'stale',
      meters: row.meters,
      note: CARD_NOTE[row.status] ?? errorNote(row),
    })),
  };
}

/** The capsule's dots: each provider's worst level, or `null` for no data. */
export const providerDots = (
  rows: readonly UsageRow[],
): readonly (Level | null)[] => rows.map((row) => row.worst?.level ?? null);

// ------------------------------------------------------------------- Full ---

export interface ShelfColumn {
  readonly provider: Provider;
  readonly name: string;
  readonly dot: string;
  readonly meta: string | null;
  readonly dimmed: boolean;
  readonly meters: readonly UsageMeter[];
  readonly big: UsageMeter | null;
  readonly bigLabel: string | null;
  readonly note: string | null;
}

export interface ShelfCopy {
  readonly columns: readonly ShelfColumn[];
  readonly banner: string | null;
  readonly bannerIsReset: boolean;
  readonly footer: string | null;
}

/** The Full widget (Shelf). */
export function shelfCopy(
  rows: readonly UsageRow[],
  displayAs: DisplayAs,
  state: SurfaceState,
  reset: ResetMoment | null,
): ShelfCopy {
  const word = readingWord(displayAs);
  const age = freshestAge(rows);
  const isReset = state === 'reset' && reset !== null;
  const banner =
    state === 'refreshing'
      ? 'Refreshing…'
      : isReset
        ? `${PROVIDER_NAME[reset.provider]} ${windowName(reset.window)} reset · full again`
        : state === 'resting'
          ? 'Bite is napping · all limits fine'
          : null;
  return {
    columns: rows.map((row) => ({
      provider: row.provider,
      name: row.name,
      dot: row.dot,
      meta: row.meta,
      // States table: "Stale / offline → column dimmed".
      dimmed: row.status === 'stale' || row.status === 'offline',
      meters: row.meters,
      big: row.worst,
      bigLabel: row.worst ? `${windowName(row.worst.window)} ${word}` : null,
      note:
        row.status === 'no_quota'
          ? 'No quota for this sign-in'
          : row.status === 'auth'
            ? `Sign in to ${row.name}`
            : errorNote(row),
    })),
    banner,
    bannerIsReset: isReset,
    footer:
      rows.length === 3 && age !== null ? `updated ${ageShort(age)} ago` : null,
  };
}

// ---------------------------------------------------------------- Minimal ---

export type Glow = 'none' | 'ok' | 'warn' | 'critical' | 'reset';

export interface AmbientCopy {
  readonly glow: Glow;
  readonly badge: string | null;
  readonly dimmed: boolean;
}

/** The Minimal glow and badge (Ambient, Style-Minimal captions). */
export function ambientCopy(
  rows: readonly UsageRow[],
  asleep: boolean,
  state: SurfaceState,
): AmbientCopy {
  const first = rows[0];
  const top = primaryLimit(rows);
  const dimmed = first?.status === 'stale' || first?.status === 'offline';
  if (state === 'reset') return { glow: 'reset', badge: 'Reset', dimmed };
  if (asleep || !top) return { glow: 'none', badge: null, dimmed };
  const used = top.meter.usedPercent;
  return {
    glow: used >= 90 ? 'critical' : used >= 70 ? 'warn' : 'ok',
    // "배지는 한도가 70% 이상 쓰였을 때만"
    badge: used >= 70 ? `${top.meter.shownPercent}%` : null,
    dimmed,
  };
}

/** The tray mirror: macOS menu-bar title and the tooltip (decision D2). */
export function trayStatus(
  rows: readonly UsageRow[],
  displayAs: DisplayAs,
  busy: boolean,
  /** The chosen host reading beside the number (Settings → Tray extra). */
  extra = '',
): {
  readonly title: string;
  readonly extra: string;
  readonly tooltip: string;
  readonly busy: boolean;
} {
  const top = primaryLimit(rows);
  if (!top) return { title: '', extra: '', tooltip: 'CacheBite', busy };
  const value = `${top.meter.shownPercent}%`;
  return {
    title: value,
    extra,
    tooltip: `${top.name} ${windowName(top.meter.window)} · ${value} ${readingWord(displayAs)}`,
    busy,
  };
}

// --------------------------------------------------------------- Settings ---

/**
 * The second line under each provider in Settings: "Connected · Max",
 * "Signed in with Google", or why it is not.
 */
export function providerHint(
  provider: Provider,
  status: RowStatus,
  plan: string | null,
): string {
  switch (status) {
    case 'active':
    case 'stale':
    case 'offline':
      if (provider === 'antigravity') return 'Signed in with Google';
      return plan ? `Connected · ${plan}` : 'Connected';
    case 'auth':
      return 'Sign in needed';
    case 'no_quota':
      return 'No quota for this sign-in';
    case 'not_installed':
      return 'Not installed';
    case 'loading':
      return 'Checking…';
    case 'error':
      return 'Could not fetch usage';
  }
}

// ---------------------------------------------------------------- Popover ---

export interface PopoverMeter extends UsageMeter {
  readonly label: string;
  readonly text: string;
  readonly reset: string;
}

export interface PopoverTile {
  readonly provider: Provider;
  readonly name: string;
  readonly dot: string;
  readonly meta: string | null;
  readonly dimmed: boolean;
  readonly big: UsageMeter | null;
  readonly bigLabel: string | null;
  /** `Offline` or `Stale · 41 min` under the big number. */
  readonly status: string | null;
  readonly meters: readonly PopoverMeter[];
  readonly note: string | null;
  readonly command: string | null;
}

export interface PopoverCopy {
  readonly loading: boolean;
  readonly title: string;
  readonly subtitle: string;
  readonly tiles: readonly PopoverTile[];
}

const popoverNote = (
  row: UsageRow,
): { note: string | null; command: string | null } => {
  switch (row.status) {
    case 'auth':
      return {
        note: `Sign in to the ${CLI_NAME[row.provider]} CLI`,
        command: SIGN_IN_COMMAND[row.provider],
      };
    case 'no_quota':
      return {
        note: 'No subscription quota on this sign-in. Use a Google account to see limits.',
        command: null,
      };
    default:
      return { note: errorNote(row), command: null };
  }
};

const popoverTitle = (
  rows: readonly UsageRow[],
  loading: boolean,
  offline: boolean,
  tiles: readonly PopoverTile[],
  nowMs: number,
): string => {
  const top = tightest(rows);
  if (loading) return 'Checking your limits…';
  if (offline) return 'You’re offline';
  if (!top) return tiles.find((tile) => tile.note)?.note ?? '';
  const lead = `${top.name} ${windowName(top.meter.window)}`;
  const used = top.meter.usedPercent;
  if (used >= 100)
    return `Limit reached · resets in ${resetIn(top.meter.resetsAt, nowMs)}`;
  if (used >= 90) return `${lead} is almost out`;
  if (used >= 70) return `${lead} is low`;
  return 'Plenty left everywhere';
};

/** The shared popover (Popover, Popover-Variants, States "Popover copy"). */
export function popoverCopy(
  rows: readonly UsageRow[],
  displayAs: DisplayAs,
  nowMs: number,
): PopoverCopy {
  const word = readingWord(displayAs);
  const loading = rows.every((row) => row.status === 'loading');
  const withData = rows.filter((row) => row.worst);
  const offline =
    withData.length > 0 && withData.every((row) => row.status === 'offline');
  const age = freshestAge(rows) ?? 0;
  const tiles = rows.map((row): PopoverTile => {
    const { note, command } = row.worst
      ? { note: null, command: null }
      : popoverNote(row);
    return {
      provider: row.provider,
      name: row.name,
      dot: row.dot,
      meta: row.meta,
      dimmed: row.status === 'stale' || row.status === 'offline',
      big: row.worst,
      bigLabel: row.worst ? `${windowName(row.worst.window)} ${word}` : null,
      status:
        row.status === 'offline'
          ? 'Offline'
          : row.status === 'stale' && row.ageMs !== null
            ? `Stale · ${ageLong(row.ageMs)}`
            : null,
      meters: row.meters.map((meter) => ({
        ...meter,
        label: meterLabel(meter.window),
        text: `${meter.shownPercent}% ${word}`,
        reset: `resets in ${resetIn(meter.resetsAt, nowMs)}`,
      })),
      note,
      command,
    };
  });
  return {
    loading,
    title: popoverTitle(rows, loading, offline, tiles, nowMs),
    subtitle: loading
      ? 'This takes a few seconds'
      : offline
        ? `Showing the last values · ${ageLong(age)} ago`
        : `Updated ${ageLong(age)} ago`,
    tiles,
  };
}
