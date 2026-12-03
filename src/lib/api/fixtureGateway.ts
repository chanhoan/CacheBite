import type { AppGateway, ProviderBackendStateWire } from './gateway';
import type { Provider } from '../contracts/domain';

const FIXTURE_NOW_MS = Date.now();
const FIXTURE_CAPTURED_AT = new Date(FIXTURE_NOW_MS).toISOString();
const FIXTURE_WEEKLY_RESET_AT = new Date(
  FIXTURE_NOW_MS + (6 * 24 * 60 + 22 * 60 + 10) * 60_000,
).toISOString();

const provider = (name: 'claude' | 'codex'): ProviderBackendStateWire => ({
  provider: name,
  revision: 1,
  snapshot: {
    provider: name,
    plan_type: 'Fixture Pro',
    session: {
      used_percent: name === 'claude' ? 91 : 22,
      window_minutes: 300,
      resets_at: null,
    },
    weekly: {
      used_percent: 48,
      window_minutes: 10_080,
      resets_at: FIXTURE_WEEKLY_RESET_AT,
    },
    captured_at: FIXTURE_CAPTURED_AT,
    source: name === 'claude' ? 'oauth_api' : 'cli_rpc',
    is_cached: false,
    revision: 1,
  },
  failure_class: null,
  unavailable_reason: null,
  expired: false,
  reset_pending: false,
});

/**
 * An unconnected provider: no snapshot, only `not_installed`. The renderer
 * derives `unavailable` from that, which is what makes the panel drop its
 * column — the single-column layout has no other way to be reached.
 */
const disconnected = (name: Provider): ProviderBackendStateWire => ({
  provider: name,
  revision: 1,
  snapshot: null,
  failure_class: null,
  unavailable_reason: 'not_installed',
  expired: false,
  reset_pending: false,
});

export const rendererFixtureGateway: AppGateway = {
  getCollectorMode: async () => ({
    claude: 'fixture',
    codex: 'fixture',
    antigravity: 'fixture',
  }),
  getHostMetrics: async () => {
    const disk = { used_percent: 93.75, level: 'danger' } as const;
    const isPanel =
      new URLSearchParams(window.location.search).get('window') === 'panel';
    return {
      cpu: { used_percent: 24, level: 'normal' },
      ram: { used_percent: 77, level: 'warning' },
      disk,
      volumes: isPanel
        ? [
            {
              ...disk,
              volume_number: 1,
              total_bytes: 512 * 2 ** 30,
              available_bytes: 32 * 2 ** 30,
            },
          ]
        : null,
    };
  },
  getProviderStates: async () => ({
    claude: provider('claude'),
    // Opened only by `?panel=single`. The default keeps both providers
    // connected so every spec written against the two-column panel stays on it.
    codex:
      new URLSearchParams(window.location.search).get('panel') === 'single'
        ? disconnected('codex')
        : provider('codex'),
    antigravity: disconnected('antigravity'),
  }),
  getSettings: async () => ({
    schemaVersion: 7,
    selectedPetId: 'fixture-pet',
    bubblesEnabled: true,
    startAtLogin: false,
    notificationsEnabled: false,
    secondaryNotificationsEnabled: false,
    // Opt-in via `?ring=double`, the same query-parameter channel the toast
    // layout spec uses below. Defaulting to one provider keeps every existing
    // spec on the layout it was written against; the double-ring specs are the
    // only place a real engine ever evaluates `offset-path`, the satellite's
    // placement, or the z-order that carries the perspective — none of which
    // jsdom computes.
    selectedProviders:
      new URLSearchParams(window.location.search).get('ring') === 'double'
        ? ['claude', 'codex']
        : ['claude'],
    antigravityGroup: null,
    displayAs: 'used',
    logicalPosition: { x: 0, y: 0 },
  }),
  listenProviderStates: async (next) => {
    if (new URLSearchParams(window.location.search).get('toast') === 'layout') {
      queueMicrotask(() => {
        const exhausted = provider('claude');
        const snapshot = exhausted.snapshot;

        if (!snapshot || !snapshot.session) {
          return;
        }

        next({
          ...exhausted,
          revision: 2,
          snapshot: {
            ...snapshot,
            revision: 2,
            session: {
              ...snapshot.session,
              used_percent: 100,
            },
          },
        });
      });
    }
    return () => undefined;
  },
  listenSettings: async () => () => undefined,
  getPetPackage: async () => ({
    manifest: {
      id: 'fixture-pet',
      displayName: 'Fixture Pet',
      defaultSize: { width: 160, height: 160 },
      animations: { idle: { type: 'image', source: 'idle.svg' } },
      states: {},
    },
    assetBaseUrl: 'asset://localhost/pets/fixture-pet/',
  }),
  listPetPackages: async () => [
    { id: 'fixture-pet', displayName: 'Fixture Pet' },
  ],
  getPlatformCapabilities: async () => ({
    os: 'linux',
    always_on_top: { status: 'available' },
    fullscreen_detection: { status: 'available' },
    autostart: { status: 'available' },
    hide_show_hotkey: { status: 'available' },
  }),
  updateSettings: async (settings) => settings,
  getHistory: async () => ({
    claude: [
      {
        capturedAt: '2026-07-17T00:00:00Z',
        session: { usedPercent: 91, startsNewSegment: false },
        weekly: null,
      },
    ],
    codex: [],
    antigravity: [],
  }),
  refreshProvider: async () => undefined,
  startDragging: async () => undefined,
  listenPositionMoved: async () => () => undefined,
  togglePanel: async () => 'shown',
  showPetMenu: async () => undefined,
  resizePanel: async () => undefined,
  hidePanel: async () => undefined,
  quit: async () => undefined,
  getUpdateState: async () => ({
    currentVersion: '0.1.0-fixture',
    status: { status: 'up_to_date' },
  }),
  listenUpdateState: async () => () => undefined,
  checkForUpdate: async () => undefined,
  installUpdate: async () => undefined,
};
