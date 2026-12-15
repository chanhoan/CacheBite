import type {
  AppGateway,
  AppSettings,
  HostMetricsWire,
  ProviderBackendStateWire,
} from './gateway';
import type {
  DesktopStyle,
  DisplayAs,
  MinimalMode,
  Provider,
  ProviderSelection,
  TrayExtra,
} from '../contracts/domain';

/**
 * Deterministic renderer fixture for unit tests and the renderer E2E.
 *
 * Every number comes from the design artifact's own scenarios (Island, Shelf
 * and Popover `renderVals`), so a fixture screen can be laid next to its
 * artboard and compared value for value. Query parameters pick the variant:
 *
 * - `providers=1|2|3` — how many are selected, in Claude, Codex, Antigravity order
 * - `order=codex,claude,...` — explicit provider selection order (overrides `providers`)
 * - `scenario=healthy|calm|mixed|offline|loading`
 * - `style=compact|full|minimal`, `displayAs=remaining|used`
 * - `update=up_to_date|available` — Settings version-row update status
 *
 * Defaults (`3`, `healthy`, `compact`, `remaining`) are the artifact's defaults.
 */
const MINUTE_MS = 60_000;
const FIXTURE_NOW_MS = Date.now();
const ORDER: readonly Provider[] = ['claude', 'codex', 'antigravity'];

type Scenario = 'healthy' | 'calm' | 'mixed' | 'offline' | 'loading';

const query = (): URLSearchParams =>
  new URLSearchParams(globalThis.location?.search ?? '');

const pick = <T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T,
): T => {
  const value = query().get(key);
  return allowed.includes(value as T) ? (value as T) : fallback;
};

const scenario = (): Scenario =>
  pick(
    'scenario',
    ['healthy', 'calm', 'mixed', 'offline', 'loading'],
    'healthy',
  );

const selectionSize = (): 1 | 2 | 3 => {
  const count = Number(query().get('providers'));
  return count === 1 || count === 2 ? count : 3;
};

const selectedOrder = (): ProviderSelection => {
  const raw = query().get('order');
  if (raw) {
    const parsed = raw
      .split(',')
      .filter((entry): entry is Provider => ORDER.includes(entry as Provider))
      .filter((entry, index, list) => list.indexOf(entry) === index);
    if (parsed.length > 0) return parsed as unknown as ProviderSelection;
  }
  return ORDER.slice(0, selectionSize()) as unknown as ProviderSelection;
};

const inMinutes = (minutes: number): string =>
  new Date(FIXTURE_NOW_MS + minutes * MINUTE_MS).toISOString();

const minutesAgo = (minutes: number): string =>
  new Date(FIXTURE_NOW_MS - minutes * MINUTE_MS).toISOString();

interface ProviderFigures {
  readonly plan: string | null;
  readonly session: number;
  readonly weekly: number;
  /** Minutes until each window resets: 5-hour, weekly. */
  readonly resets: readonly [number, number];
  readonly groups?: readonly string[];
}

/** The artifact's `all`/`base` arrays, per scenario. */
const figures = (provider: Provider, current: Scenario): ProviderFigures => {
  switch (provider) {
    case 'claude':
      return {
        plan: 'Max',
        session: current === 'mixed' ? 92 : current === 'calm' ? 44 : 64,
        weekly: current === 'mixed' ? 96 : current === 'calm' ? 52 : 81,
        resets: [72, 2 * 1440 + 240],
      };
    case 'codex':
      return {
        plan: 'Plus',
        session: 41,
        weekly: 58,
        resets: [220, 5 * 1440 + 60],
      };
    case 'antigravity':
      return {
        plan: null,
        session: 5,
        weekly: 28,
        resets: [161, 5 * 1440 + 240],
        groups: ['Gemini Models', 'Claude and GPT models'],
      };
  }
};

const withSnapshot = (
  provider: Provider,
  current: Scenario,
  capturedMinutesAgo: number,
  isCached: boolean,
): ProviderBackendStateWire => {
  const data = figures(provider, current);
  return {
    provider,
    revision: 1,
    snapshot: {
      provider,
      plan_type: data.plan,
      session: {
        used_percent: data.session,
        window_minutes: 300,
        resets_at: inMinutes(data.resets[0]),
      },
      weekly: {
        used_percent: data.weekly,
        window_minutes: 10_080,
        resets_at: inMinutes(data.resets[1]),
      },
      captured_at: minutesAgo(capturedMinutesAgo),
      source: provider === 'claude' ? 'oauth_api' : 'cli_rpc',
      is_cached: isCached,
      revision: 1,
      groups: data.groups ?? null,
    },
    failure_class: null,
    unavailable_reason: null,
    expired: false,
    reset_pending: false,
  };
};

const withoutSnapshot = (
  provider: Provider,
  revision: number,
  reason: ProviderBackendStateWire['unavailable_reason'],
): ProviderBackendStateWire => ({
  provider,
  revision,
  snapshot: null,
  failure_class: null,
  unavailable_reason: reason,
  expired: false,
  reset_pending: false,
});

/** The backend state for one provider under the current scenario. */
export const fixtureProviderState = (
  provider: Provider,
): ProviderBackendStateWire => {
  const current = scenario();
  const count = selectionSize();
  // Revision 0 is the native "never collected" state: the renderer keeps the
  // provider in `loading`, which is what a first launch looks like.
  if (current === 'loading') return withoutSnapshot(provider, 0, null);
  if (current === 'offline')
    return {
      ...withSnapshot(provider, current, 24, true),
      failure_class: 'network',
    };
  if (current === 'mixed') {
    // Popover-Variants: with two providers Codex needs sign-in; with three it
    // is stale and Antigravity has no quota on this sign-in.
    if (provider === 'codex' && count === 2)
      return withoutSnapshot(provider, 1, 'not_signed_in');
    if (provider === 'codex') return withSnapshot(provider, current, 41, true);
    if (provider === 'antigravity')
      return withoutSnapshot(provider, 1, 'no_quota');
  }
  return withSnapshot(provider, current, 2, false);
};

const fixtureSettings = (): AppSettings => ({
  schemaVersion: 9,
  selectedProviders: selectedOrder(),
  selectedPetId: 'bite',
  bubblesEnabled: true,
  startAtLogin: false,
  notificationsEnabled: false,
  secondaryNotificationsEnabled: false,
  antigravityGroup: 'Gemini Models',
  displayAs: pick<DisplayAs>('displayAs', ['remaining', 'used'], 'remaining'),
  desktopStyle: pick<DesktopStyle>(
    'style',
    ['compact', 'full', 'minimal'],
    'compact',
  ),
  appearance: 'light',
  biteWander: true,
  minimalMode: pick<MinimalMode>(
    'minimal',
    ['desktop', 'tray_only'],
    'desktop',
  ),
  trayExtra: pick<TrayExtra>('extra', ['none', 'cpu', 'ram', 'disk'], 'none'),
  logicalPosition: { x: 0, y: 0 },
});

const GB = 1e9;

/** CPU 24 / RAM 77 / Disk 94 and two volumes, as on every artboard. */
const fixtureHost = (): HostMetricsWire => ({
  cpu: { used_percent: 24, level: 'normal' },
  ram: { used_percent: 77, level: 'warning' },
  disk: { used_percent: 93.75, level: 'danger' },
  volumes:
    query().get('window') === 'panel'
      ? [
          {
            volume_number: 1,
            used_percent: 93.75,
            level: 'danger',
            total_bytes: 512 * GB,
            available_bytes: 32 * GB,
          },
          {
            volume_number: 2,
            used_percent: 38,
            level: 'normal',
            total_bytes: 1000 * GB,
            available_bytes: 620 * GB,
          },
        ]
      : null,
});

export const rendererFixtureGateway: AppGateway = {
  getCollectorMode: async () => ({
    claude: 'fixture',
    codex: 'fixture',
    antigravity: 'fixture',
  }),
  getHostMetrics: async () => fixtureHost(),
  getProviderStates: async () => ({
    claude: fixtureProviderState('claude'),
    codex: fixtureProviderState('codex'),
    antigravity: fixtureProviderState('antigravity'),
  }),
  getSettings: async () => fixtureSettings(),
  listenProviderStates: async () => () => undefined,
  listenProviderRefreshing: async () => () => undefined,
  listenSettings: async () => () => undefined,
  getPetPackage: async () => ({
    manifest: {
      id: 'bite',
      displayName: 'Bite',
      defaultSize: { width: 128, height: 128 },
      animations: { idle: { type: 'image', source: 'idle.svg' } },
      states: {},
    },
    assetBaseUrl: 'asset://localhost/pets/bite/',
  }),
  getPlatformCapabilities: async () => ({
    os: 'windows',
    always_on_top: { status: 'available' },
    fullscreen_detection: { status: 'available' },
    autostart: { status: 'available' },
    hide_show_hotkey: { status: 'available' },
  }),
  updateSettings: async (settings) => settings,
  refreshProvider: async () => undefined,
  startDragging: async () => undefined,
  listenPositionMoved: async () => () => undefined,
  togglePanel: async () => 'shown',
  openPanel: async () => undefined,
  fitOverlay: async () => ({ horizontal: 'right', vertical: 'up' }),
  updateTray: async () => undefined,
  getTrayStatus: async () => ({
    title: '42%',
    extra: '',
    tooltip: 'Claude 5-hour · 42% used',
    busy: false,
  }),
  listenTrayStatus: async () => () => undefined,
  clickIsland: async () => undefined,
  listenPanelVisibility: async () => () => undefined,
  listenPanelOpened: async () => () => undefined,
  reanchorPanel: async () => undefined,
  listenPanelClosing: async () => () => undefined,
  listenTrayOpened: async () => () => undefined,
  showPetMenu: async () => undefined,
  resizePanel: async () => undefined,
  hidePanel: async () => undefined,
  quit: async () => undefined,
  getUpdateState: async () =>
    query().get('update') === 'available'
      ? {
          currentVersion: '0.2.0-beta.1',
          status: {
            status: 'available',
            version: '0.2.0-beta.2',
            notes: null,
          },
        }
      : {
          currentVersion: '2.0.0',
          status: { status: 'up_to_date' },
        },
  listenUpdateState: async () => () => undefined,
  checkForUpdate: async () => undefined,
  installUpdate: async () => undefined,
};
