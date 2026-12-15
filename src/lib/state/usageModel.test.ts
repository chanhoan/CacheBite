import { describe, expect, it } from 'vitest';
import type {
  FailureClass,
  Provider,
  ProviderSelection,
  UnavailableReason,
} from '../contracts/domain';
import type { ProviderState } from './engine';
import {
  ageLong,
  ageShort,
  ambientCopy,
  biteMood,
  buildRows,
  capsuleCopy,
  cardCopy,
  level,
  popoverCopy,
  primaryLimit,
  providerDots,
  providerHint,
  resetIn,
  shelfCopy,
  tightest,
  trayStatus,
  type ProviderInput,
} from './usageModel';

const NOW = Date.parse('2026-12-03T12:00:00Z');
const MIN = 60_000;
const at = (offsetMinutes: number) =>
  new Date(NOW + offsetMinutes * MIN).toISOString();

const active = (
  provider: Provider,
  session: number,
  weekly: number,
  options: {
    ageMinutes?: number;
    plan?: string | null;
    failure?: FailureClass | null;
  } = {},
): ProviderInput => ({
  state: {
    provider,
    revision: 1,
    status: 'loading',
    lastFailure: options.failure ?? null,
    resetWindows: new Set(),
    snapshot: {
      provider,
      planType: options.plan ?? null,
      session: { usedPercent: session, windowMinutes: 300, resetsAt: at(72) },
      weekly: {
        usedPercent: weekly,
        windowMinutes: 10_080,
        resetsAt: at(2 * 1440 + 240),
      },
      capturedAt: at(-(options.ageMinutes ?? 2)),
      source: 'oauth_api',
      isCached: false,
      revision: 1,
      groups: provider === 'antigravity' ? ['Gemini Models'] : null,
      failureClass: options.failure ?? null,
      unavailableReason: null,
    },
  },
  unavailableReason: null,
});

const withoutData = (
  provider: Provider,
  status: ProviderState['status'],
  reason: UnavailableReason | null = null,
): ProviderInput => ({
  state: {
    provider,
    revision: 1,
    snapshot: null,
    status,
    lastFailure: status === 'error' ? 'internal' : null,
    resetWindows: new Set(),
  },
  unavailableReason: reason,
});

/** The artifact's `healthy` scenario: Claude 64/81, Codex 41/58, Antigravity 5/28. */
const healthy: Record<Provider, ProviderInput> = {
  claude: active('claude', 64, 81, { plan: 'Max' }),
  codex: active('codex', 41, 58, { plan: 'Plus' }),
  antigravity: active('antigravity', 5, 28),
};
const ALL: ProviderSelection = ['claude', 'codex', 'antigravity'];

describe('severity and formatting', () => {
  it('warns at 70 % used and goes critical at 90 %', () => {
    expect([69, 70, 89, 90, 100].map(level)).toEqual([
      'ok',
      'warn',
      'warn',
      'critical',
      'critical',
    ]);
  });

  it('spells resets and ages the way the artboards do', () => {
    expect(resetIn(at(72), NOW)).toBe('1h 12m');
    expect(resetIn(at(2 * 1440 + 240), NOW)).toBe('2d 4h');
    expect(resetIn(at(12), NOW)).toBe('12m');
    expect(resetIn(at(0), NOW)).toBe('now');
    expect(resetIn(null, NOW)).toBe('—');
    expect(ageLong(2 * MIN)).toBe('2 min');
    expect(ageLong(90 * MIN)).toBe('1 hr');
    expect(ageShort(41 * MIN)).toBe('41m');
    expect(ageShort(0)).toBe('1m');
  });
});

describe('rows', () => {
  it('keeps the selection order and finds the tightest limit', () => {
    const rows = buildRows(healthy, ALL, 'remaining', 'Gemini Models', NOW);
    expect(rows.map((row) => row.provider)).toEqual(ALL);
    expect(rows[2]?.meta).toBe('Gemini Models');
    // The group the numbers came from wins over the saved preference.
    const sampled = active('antigravity', 5, 28);
    const fallback = buildRows(
      {
        ...healthy,
        antigravity: {
          ...sampled,
          state: {
            ...sampled.state,
            snapshot: sampled.state.snapshot && {
              ...sampled.state.snapshot,
              group: 'Claude and GPT models',
            },
          },
        },
      },
      ['antigravity'],
      'remaining',
      'Gemini Models',
      NOW,
    );
    expect(fallback[0]?.meta).toBe('Claude and GPT models');
    expect(tightest(rows)).toMatchObject({
      provider: 'claude',
      meter: { window: 'weekly', usedPercent: 81, shownPercent: 19 },
    });
    expect(biteMood(rows)).toBe('warn');
  });

  it('prefers the weekly window on a tie and the earlier provider across a tie', () => {
    const rows = buildRows(
      {
        ...healthy,
        claude: active('claude', 50, 50),
        codex: active('codex', 50, 50),
      },
      ALL,
      'used',
      null,
      NOW,
    );
    expect(rows[0]?.worst?.window).toBe('weekly');
    expect(tightest(rows)?.provider).toBe('claude');
  });

  it('hides providers that are not installed but never empties the list', () => {
    const missing = withoutData('codex', 'unavailable', 'not_installed');
    expect(
      buildRows({ ...healthy, codex: missing }, ALL, 'used', null, NOW).map(
        (row) => row.provider,
      ),
    ).toEqual(['claude', 'antigravity']);
    expect(
      buildRows({ ...healthy, codex: missing }, ['codex'], 'used', null, NOW),
    ).toHaveLength(1);
  });

  it('tells no quota, sign-in, stale and offline apart', () => {
    const rows = buildRows(
      {
        claude: active('claude', 10, 20, { ageMinutes: 41 }),
        codex: withoutData('codex', 'auth_required'),
        antigravity: withoutData('antigravity', 'unavailable', 'no_quota'),
      },
      ALL,
      'used',
      null,
      NOW,
    );
    expect(rows.map((row) => row.status)).toEqual([
      'stale',
      'auth',
      'no_quota',
    ]);
    const offline = buildRows(
      { ...healthy, claude: active('claude', 10, 20, { failure: 'network' }) },
      ['claude'],
      'used',
      null,
      NOW,
    );
    expect(offline[0]?.status).toBe('offline');
    expect(offline[0]?.meters).toHaveLength(2);
  });

  it('sleeps with no data at all', () => {
    const rows = buildRows(
      { ...healthy, claude: withoutData('claude', 'loading') },
      ['claude'],
      'used',
      null,
      NOW,
    );
    expect(biteMood(rows)).toBe('sleep');
    expect(primaryLimit(rows)).toBeNull();
    expect(tightest(rows)).toBeNull();
  });

  it('pins primaryLimit and Bite mood to the top-most provider while tightest still scans all rows', () => {
    const rows = buildRows(
      healthy,
      ['codex', 'claude', 'antigravity'],
      'remaining',
      null,
      NOW,
    );
    expect(primaryLimit(rows)).toMatchObject({
      provider: 'codex',
      meter: { window: 'weekly', usedPercent: 58, shownPercent: 42 },
    });
    expect(tightest(rows)).toMatchObject({
      provider: 'claude',
      meter: { window: 'weekly', usedPercent: 81, shownPercent: 19 },
    });
    expect(biteMood(rows)).toBe('idle');
    expect(primaryLimit([])).toBeNull();
  });

  it('does not fall back from primaryLimit when the top-most provider has no numbers', () => {
    const rows = buildRows(
      { ...healthy, codex: withoutData('codex', 'auth_required') },
      ['codex', 'claude'],
      'remaining',
      null,
      NOW,
    );
    expect(primaryLimit(rows)).toBeNull();
    expect(biteMood(rows)).toBe('sleep');
    expect(tightest(rows)?.provider).toBe('claude');
  });
});

describe('Compact copy', () => {
  const rows = buildRows(healthy, ALL, 'remaining', null, NOW);

  it('shows the main provider share left, its window and its reset', () => {
    expect(capsuleCopy(rows, 'remaining', 'normal', null, NOW)).toEqual({
      value: '19%',
      spinner: false,
      dimmed: false,
      valueLevel: 'warn',
      title: 'Claude · weekly',
      sub: 'left · resets in 2d 4h',
      aria: 'Main limit: Claude weekly, 19 percent left',
    });
    expect(providerDots(rows)).toEqual(['warn', 'ok', 'ok']);
  });

  it('pins the capsule to the top-most provider even when a lower provider is tighter', () => {
    const codexFirst = buildRows(
      healthy,
      ['codex', 'claude'],
      'remaining',
      null,
      NOW,
    );
    expect(capsuleCopy(codexFirst, 'remaining', 'normal', null, NOW)).toEqual({
      value: '42%',
      spinner: false,
      dimmed: false,
      valueLevel: 'ok',
      title: 'Codex · weekly',
      sub: 'left · resets in 2d 4h',
      aria: 'Main limit: Codex weekly, 42 percent left',
    });
    // Expanded card and popover headers still warn on the tightest provider overall.
    expect(cardCopy(codexFirst).title).toBe('Claude weekly is getting low');
    expect(popoverCopy(codexFirst, 'remaining', NOW).title).toBe(
      'Claude weekly is low',
    );
  });

  it('shows the top-most provider no-data state without falling back to lower providers', () => {
    const authPrimary = buildRows(
      { ...healthy, codex: withoutData('codex', 'auth_required') },
      ['codex', 'claude'],
      'remaining',
      null,
      NOW,
    );
    expect(
      capsuleCopy(authPrimary, 'remaining', 'normal', null, NOW),
    ).toMatchObject({
      value: null,
      spinner: false,
      title: 'Codex · Sign in needed',
      sub: 'Open for details',
      aria: 'Codex · Sign in needed',
    });

    const authPrimaryWhileSecondLoads = buildRows(
      {
        ...healthy,
        codex: withoutData('codex', 'auth_required'),
        claude: withoutData('claude', 'loading'),
      },
      ['codex', 'claude'],
      'remaining',
      null,
      NOW,
    );
    expect(
      capsuleCopy(
        authPrimaryWhileSecondLoads,
        'remaining',
        'normal',
        null,
        NOW,
      ),
    ).toMatchObject({
      value: null,
      spinner: false,
      title: 'Codex · Sign in needed',
    });

    const loadingPrimary = buildRows(
      { ...healthy, codex: withoutData('codex', 'loading') },
      ['codex', 'claude'],
      'remaining',
      null,
      NOW,
    );
    expect(
      capsuleCopy(loadingPrimary, 'remaining', 'normal', null, NOW),
    ).toMatchObject({
      value: null,
      spinner: true,
      title: 'Checking…',
    });
  });

  it('swaps in the refreshing, reset, resting and checking lines', () => {
    expect(
      capsuleCopy(rows, 'remaining', 'refreshing', null, NOW),
    ).toMatchObject({
      value: null,
      spinner: true,
      title: 'Refreshing…',
      sub: 'Reading 3 providers',
    });
    expect(
      capsuleCopy(
        rows,
        'remaining',
        'reset',
        { provider: 'claude', window: 'session' },
        NOW,
      ),
    ).toMatchObject({
      value: '100%',
      valueLevel: 'ok',
      title: 'Claude 5-hour reset',
      sub: 'full again · just now',
    });
    expect(capsuleCopy(rows, 'remaining', 'resting', null, NOW)).toMatchObject({
      title: 'All limits fine',
      sub: 'Bite is napping',
    });
    expect(capsuleCopy([], 'remaining', 'normal', null, NOW)).toMatchObject({
      value: null,
      spinner: true,
      title: 'Checking…',
    });
  });

  it('names the first provider when no provider has numbers (E2)', () => {
    const signedOut = buildRows(
      {
        claude: withoutData('claude', 'auth_required'),
        codex: withoutData('codex', 'auth_required'),
        antigravity: withoutData('antigravity', 'unavailable', 'no_quota'),
      },
      ALL,
      'remaining',
      null,
      NOW,
    );
    expect(
      capsuleCopy(signedOut, 'remaining', 'normal', null, NOW),
    ).toMatchObject({
      value: null,
      spinner: false,
      title: 'Claude · Sign in needed',
      sub: 'Open for details',
      aria: 'Claude · Sign in needed',
    });
    expect(cardCopy(signedOut).title).toBe('Claude · Sign in needed');
    expect(
      capsuleCopy(signedOut, 'remaining', 'refreshing', null, NOW).spinner,
    ).toBe(true);

    const noQuotaFirst = buildRows(
      {
        claude: withoutData('claude', 'auth_required'),
        codex: withoutData('codex', 'auth_required'),
        antigravity: withoutData('antigravity', 'unavailable', 'no_quota'),
      },
      ['antigravity', 'claude'],
      'remaining',
      null,
      NOW,
    );
    expect(
      capsuleCopy(noQuotaFirst, 'remaining', 'normal', null, NOW).title,
    ).toBe('Antigravity · No quota for this sign-in');
  });

  it('says the CLI is missing when no selected CLI is installed', () => {
    const missing = buildRows(
      {
        claude: withoutData('claude', 'unavailable', 'not_installed'),
        codex: withoutData('codex', 'unavailable', 'not_installed'),
        antigravity: withoutData('antigravity', 'unavailable', 'not_installed'),
      },
      ['claude', 'codex'],
      'remaining',
      null,
      NOW,
    );
    expect(
      capsuleCopy(missing, 'remaining', 'normal', null, NOW),
    ).toMatchObject({
      spinner: false,
      title: 'Claude · Not installed',
      sub: 'Open for details',
    });
    expect(cardCopy(missing).title).toBe('Claude · Not installed');
  });

  it('keeps checking while any provider is still loading', () => {
    const firstRun = buildRows(
      {
        claude: withoutData('claude', 'loading'),
        codex: withoutData('codex', 'auth_required'),
        antigravity: withoutData('antigravity', 'loading'),
      },
      ALL,
      'remaining',
      null,
      NOW,
    );
    expect(
      capsuleCopy(firstRun, 'remaining', 'normal', null, NOW),
    ).toMatchObject({ spinner: true, title: 'Checking…' });
    expect(cardCopy(firstRun).title).toBe('Plenty left');
  });

  it('titles the card by the tightest limit and notes each state', () => {
    expect(cardCopy(rows)).toMatchObject({
      title: 'Claude weekly is getting low',
      subtitle: '3 providers · updated 2 min ago',
    });
    const mixed = buildRows(
      {
        claude: active('claude', 92, 96),
        codex: active('codex', 41, 58, { ageMinutes: 41 }),
        antigravity: withoutData('antigravity', 'unavailable', 'no_quota'),
      },
      ALL,
      'remaining',
      null,
      NOW,
    );
    const card = cardCopy(mixed);
    expect(card.title).toBe('Claude weekly is almost out');
    expect(card.rows[1]).toMatchObject({ meta: 'stale · 41m', dimmed: true });
    expect(card.rows[2]?.note).toBe('No subscription quota for this sign-in');
    expect(
      cardCopy(buildRows(healthy, ['codex'], 'used', null, NOW)).title,
    ).toBe('Plenty left');
  });
});

describe('stale and offline dimming (States table)', () => {
  it('dims the capsule number when the tightest limit is stale or offline', () => {
    const fresh = buildRows(healthy, ['claude'], 'remaining', null, NOW);
    expect(capsuleCopy(fresh, 'remaining', 'normal', null, NOW).dimmed).toBe(
      false,
    );
    for (const options of [
      { ageMinutes: 41 },
      { failure: 'network' as const },
    ]) {
      const rows = buildRows(
        { ...healthy, claude: active('claude', 64, 81, options) },
        ['claude'],
        'remaining',
        null,
        NOW,
      );
      expect(capsuleCopy(rows, 'remaining', 'normal', null, NOW).dimmed).toBe(
        true,
      );
    }
  });

  it('ignores stale or offline lower providers when dimming the main capsule and Minimal glow', () => {
    const rows = buildRows(
      {
        ...healthy,
        claude: active('claude', 64, 81, { ageMinutes: 41 }),
      },
      ['codex', 'claude'],
      'remaining',
      null,
      NOW,
    );
    expect(capsuleCopy(rows, 'remaining', 'normal', null, NOW).dimmed).toBe(
      false,
    );
    expect(ambientCopy(rows, false, 'normal')).toEqual({
      glow: 'ok',
      badge: null,
      dimmed: false,
    });
  });

  it('dims a Full column that is stale or offline', () => {
    const rows = buildRows(
      {
        ...healthy,
        codex: active('codex', 41, 58, { ageMinutes: 41 }),
        antigravity: active('antigravity', 5, 28, { failure: 'network' }),
      },
      ALL,
      'remaining',
      null,
      NOW,
    );
    expect(
      shelfCopy(rows, 'remaining', 'normal', null).columns.map(
        (column) => column.dimmed,
      ),
    ).toEqual([false, true, true]);
  });
});

describe('Full copy', () => {
  it('labels the big number and shows the footer only with three providers', () => {
    const three = shelfCopy(
      buildRows(healthy, ALL, 'remaining', null, NOW),
      'remaining',
      'normal',
      null,
    );
    expect(three.columns[0]).toMatchObject({ bigLabel: 'weekly left' });
    expect(three.footer).toBe('updated 2m ago');
    expect(
      shelfCopy(
        buildRows(healthy, ['claude'], 'used', null, NOW),
        'used',
        'normal',
        null,
      ).footer,
    ).toBeNull();
  });

  it('notes sign-in and no quota, and carries the banner states', () => {
    const rows = buildRows(
      {
        ...healthy,
        codex: withoutData('codex', 'auth_required'),
        antigravity: withoutData('antigravity', 'unavailable', 'no_quota'),
      },
      ALL,
      'remaining',
      null,
      NOW,
    );
    const copy = shelfCopy(rows, 'remaining', 'refreshing', null);
    expect(copy.columns.map((column) => column.note)).toEqual([
      null,
      'Sign in to Codex',
      'No quota for this sign-in',
    ]);
    expect(copy.banner).toBe('Refreshing…');
    const reset = shelfCopy(rows, 'remaining', 'reset', {
      provider: 'claude',
      window: 'session',
    });
    expect(reset).toMatchObject({
      banner: 'Claude 5-hour reset · full again',
      bannerIsReset: true,
    });
    expect(shelfCopy(rows, 'remaining', 'resting', null).banner).toBe(
      'Bite is napping · all limits fine',
    );
  });
});

describe('Minimal copy', () => {
  it('badges only from 70 % used and colours the glow by the tightest limit', () => {
    const warn = buildRows(healthy, ALL, 'remaining', null, NOW);
    expect(ambientCopy(warn, false, 'normal')).toEqual({
      glow: 'warn',
      badge: '19%',
      dimmed: false,
    });
    const calm = buildRows(healthy, ['codex'], 'remaining', null, NOW);
    expect(ambientCopy(calm, false, 'normal')).toMatchObject({
      glow: 'ok',
      badge: null,
    });
    expect(ambientCopy(calm, true, 'normal').glow).toBe('none');
    expect(ambientCopy(calm, false, 'reset')).toMatchObject({
      glow: 'reset',
      badge: 'Reset',
    });
  });

  it('mirrors the top-most provider into Minimal glow, badge, and tray without falling back', () => {
    const codexFirst = buildRows(
      healthy,
      ['codex', 'claude'],
      'remaining',
      null,
      NOW,
    );
    expect(ambientCopy(codexFirst, false, 'normal')).toEqual({
      glow: 'ok',
      badge: null,
      dimmed: false,
    });
    expect(trayStatus(codexFirst, 'remaining', true)).toEqual({
      title: '42%',
      extra: '',
      tooltip: 'Codex weekly · 42% left',
      busy: true,
    });
    // The tray extra rides beside the number; the tooltip stays as it was.
    expect(trayStatus(codexFirst, 'remaining', false, '23%')).toEqual({
      title: '42%',
      extra: '23%',
      tooltip: 'Codex weekly · 42% left',
      busy: false,
    });

    const missingPrimary = buildRows(
      { ...healthy, codex: withoutData('codex', 'auth_required') },
      ['codex', 'claude'],
      'remaining',
      null,
      NOW,
    );
    expect(ambientCopy(missingPrimary, false, 'normal')).toEqual({
      glow: 'none',
      badge: null,
      dimmed: false,
    });
    expect(trayStatus(missingPrimary, 'remaining', false)).toEqual({
      title: '',
      extra: '',
      tooltip: 'CacheBite',
      busy: false,
    });
    expect(trayStatus([], 'remaining', false)).toEqual({
      title: '',
      extra: '',
      tooltip: 'CacheBite',
      busy: false,
    });
  });
});

describe('popover copy', () => {
  it('matches the healthy single-provider artboard', () => {
    const copy = popoverCopy(
      buildRows(healthy, ['claude'], 'remaining', null, NOW),
      'remaining',
      NOW,
    );
    expect(copy).toMatchObject({
      loading: false,
      title: 'Claude weekly is low',
      subtitle: 'Updated 2 min ago',
    });
    expect(copy.tiles[0]).toMatchObject({
      bigLabel: 'weekly left',
      big: { shownPercent: 19 },
    });
    expect(
      copy.tiles[0]?.meters.map((meter) => [
        meter.label,
        meter.text,
        meter.reset,
      ]),
    ).toEqual([
      ['5-hour', '36% left', 'resets in 1h 12m'],
      ['Weekly', '19% left', 'resets in 2d 4h'],
    ]);
  });

  it('gives sign-in its command and no quota its explanation', () => {
    const copy = popoverCopy(
      buildRows(
        {
          claude: active('claude', 92, 96),
          codex: withoutData('codex', 'auth_required'),
          antigravity: withoutData('antigravity', 'unavailable', 'no_quota'),
        },
        ALL,
        'remaining',
        null,
        NOW,
      ),
      'remaining',
      NOW,
    );
    expect(copy.title).toBe('Claude weekly is almost out');
    expect(copy.tiles[1]).toMatchObject({
      note: 'Sign in to the Codex CLI',
      command: 'codex login',
    });
    expect(copy.tiles[2]?.note).toBe(
      'No subscription quota on this sign-in. Use a Google account to see limits.',
    );
  });

  it('covers loading, offline, stale, a reached limit and no data', () => {
    const loading = popoverCopy(
      buildRows(
        {
          claude: withoutData('claude', 'loading'),
          codex: withoutData('codex', 'loading'),
          antigravity: withoutData('antigravity', 'loading'),
        },
        ALL,
        'remaining',
        null,
        NOW,
      ),
      'remaining',
      NOW,
    );
    expect(loading).toMatchObject({
      loading: true,
      title: 'Checking your limits…',
      subtitle: 'This takes a few seconds',
    });
    const offlineRows = buildRows(
      {
        claude: active('claude', 10, 20, {
          failure: 'network',
          ageMinutes: 24,
        }),
        codex: active('codex', 10, 20, { failure: 'network', ageMinutes: 24 }),
        antigravity: healthy.antigravity,
      },
      ['claude', 'codex'],
      'remaining',
      null,
      NOW,
    );
    const offline = popoverCopy(offlineRows, 'remaining', NOW);
    expect(offline).toMatchObject({
      title: 'You’re offline',
      subtitle: 'Showing the last values · 24 min ago',
    });
    expect(offline.tiles[0]).toMatchObject({ status: 'Offline', dimmed: true });
    const stale = popoverCopy(
      buildRows(
        { ...healthy, codex: active('codex', 41, 58, { ageMinutes: 41 }) },
        ['codex'],
        'remaining',
        null,
        NOW,
      ),
      'remaining',
      NOW,
    );
    expect(stale.tiles[0]?.status).toBe('Stale · 41 min');
    expect(
      popoverCopy(
        buildRows(
          { ...healthy, claude: active('claude', 100, 40) },
          ['claude'],
          'used',
          null,
          NOW,
        ),
        'used',
        NOW,
      ).title,
    ).toBe('Limit reached · resets in 1h 12m');
    expect(
      popoverCopy(
        buildRows(
          { ...healthy, codex: withoutData('codex', 'auth_required') },
          ['codex'],
          'used',
          null,
          NOW,
        ),
        'used',
        NOW,
      ).title,
    ).toBe('Sign in to the Codex CLI');
    expect(
      popoverCopy(
        buildRows(
          { ...healthy, codex: withoutData('codex', 'error') },
          ['codex'],
          'used',
          null,
          NOW,
        ),
        'used',
        NOW,
      ).tiles[0]?.note,
    ).toBe('Could not fetch usage. Retrying shortly.');
  });
});

describe('settings hints', () => {
  it('names each provider’s state the way the Settings artboard does', () => {
    expect(providerHint('claude', 'active', 'Max')).toBe('Connected · Max');
    expect(providerHint('codex', 'stale', null)).toBe('Connected');
    expect(providerHint('antigravity', 'active', 'Gemini Models')).toBe(
      'Signed in with Google',
    );
    expect(providerHint('codex', 'auth', null)).toBe('Sign in needed');
    expect(providerHint('antigravity', 'no_quota', null)).toBe(
      'No quota for this sign-in',
    );
    expect(providerHint('codex', 'not_installed', null)).toBe('Not installed');
    expect(providerHint('claude', 'loading', null)).toBe('Checking…');
    expect(providerHint('claude', 'error', null)).toBe('Could not fetch usage');
  });
});
