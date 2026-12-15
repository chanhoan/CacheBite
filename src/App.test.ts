import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.svelte';
import type {
  AppGateway,
  AppSettings,
  ProviderBackendStateWire,
  UpdateStateWire,
} from './lib/api/gateway';
import type { NotificationAdapter } from './lib/interaction/notificationPolicy';

const MIN = 60_000;
const inMinutes = (minutes: number) =>
  new Date(Date.now() + minutes * MIN).toISOString();

const active = (
  provider: ProviderBackendStateWire['provider'],
  revision = 1,
  session = provider === 'claude' ? 64 : 41,
  weekly = provider === 'claude' ? 81 : 58,
  capturedAt = new Date().toISOString(),
): ProviderBackendStateWire => ({
  provider,
  revision,
  snapshot: {
    provider,
    plan_type: provider === 'claude' ? 'Max' : 'Plus',
    session: {
      used_percent: session,
      window_minutes: 300,
      resets_at: inMinutes(72),
    },
    weekly: {
      used_percent: weekly,
      window_minutes: 10_080,
      resets_at: inMinutes(2 * 1440 + 240),
    },
    captured_at: capturedAt,
    source: provider === 'claude' ? 'oauth_api' : 'cli_rpc',
    is_cached: false,
    revision,
    groups: provider === 'antigravity' ? ['Gemini Models', 'Other'] : null,
  },
  failure_class: null,
  unavailable_reason: null,
  expired: false,
  reset_pending: false,
});

const noSnapshot = (
  provider: ProviderBackendStateWire['provider'],
  reason: ProviderBackendStateWire['unavailable_reason'],
): ProviderBackendStateWire => ({
  provider,
  revision: 1,
  snapshot: null,
  failure_class: null,
  unavailable_reason: reason,
  expired: false,
  reset_pending: false,
});

/** The last `tray-opened` subscriber, so a test can fire the native event. */
let trayOpened: (() => void) | undefined;
/** The last `panel-closing` subscriber. */
let panelClosing: (() => void) | undefined;
/** The last `panel-opened` subscriber. */
let panelOpened:
  | ((opened: {
      horizontal: 'left' | 'right';
      vertical: 'up' | 'down';
    }) => void)
  | undefined;

const baseSettings: AppSettings = {
  schemaVersion: 9,
  selectedProviders: ['claude'],
  selectedPetId: 'bite',
  bubblesEnabled: true,
  startAtLogin: false,
  notificationsEnabled: false,
  secondaryNotificationsEnabled: false,
  antigravityGroup: null,
  displayAs: 'remaining',
  desktopStyle: 'compact',
  appearance: 'auto',
  biteWander: true,
  minimalMode: 'desktop',
  trayExtra: 'none',
  logicalPosition: { x: 0, y: 0 },
};

// jsdom has no `PointerEvent`, so gestures are driven with plain events that
// carry the fields the overlay reads. `buttons` defaults to a held primary
// button so `pointerButtonsReleased` never passes for the wrong reason.
const pointerEvent = (
  type: string,
  x: number,
  y: number,
  buttons = 1,
  button = 0,
  pointerId = 1,
) => {
  const event = new Event(type, { bubbles: true });
  Object.defineProperties(event, {
    clientX: { value: x },
    clientY: { value: y },
    buttons: { value: buttons },
    button: { value: button },
    pointerId: { value: pointerId },
  });
  return event;
};

const fixture = (settings: Partial<AppSettings> = {}) => {
  // A fresh render subscribes again; never fire an earlier test's listener.
  trayOpened = undefined;
  panelOpened = undefined;
  panelClosing = undefined;
  let listener: (state: ProviderBackendStateWire) => void = () => undefined;
  let settingsListener: (settings: AppSettings) => void = () => undefined;
  let updateListener: (state: UpdateStateWire) => void = () => undefined;
  let refreshingListener: (
    provider: 'claude' | 'codex' | 'antigravity',
  ) => void = () => undefined;
  const gateway: AppGateway = {
    getHostMetrics: vi.fn(async () => ({
      cpu: { used_percent: 24, level: 'normal' as const },
      ram: { used_percent: 77, level: 'warning' as const },
      disk: { used_percent: 94, level: 'danger' as const },
      volumes: [
        {
          volume_number: 1,
          used_percent: 94,
          level: 'danger' as const,
          total_bytes: 512e9,
          available_bytes: 32e9,
        },
      ],
    })),
    getCollectorMode: vi.fn().mockResolvedValue({
      claude: 'fixture',
      codex: 'fixture',
      antigravity: 'fixture',
    }),
    getProviderStates: vi.fn(async () => ({
      claude: active('claude'),
      codex: active('codex'),
      antigravity: noSnapshot('antigravity', 'not_installed'),
    })),
    listenProviderStates: vi.fn(async (next) => {
      listener = next;
      return () => undefined;
    }),
    listenProviderRefreshing: vi.fn(async (next) => {
      refreshingListener = next;
      return () => undefined;
    }),
    getSettings: vi.fn(async () => ({ ...baseSettings, ...settings })),
    listenSettings: vi.fn(async (next) => {
      settingsListener = next;
      return () => undefined;
    }),
    getPetPackage: vi.fn(async () => ({
      manifest: {
        id: 'bite',
        displayName: 'Bite',
        defaultSize: { width: 128, height: 128 },
        animations: {
          idle: { type: 'image', source: 'idle.png' },
          click: {
            type: 'frames',
            frames: ['click-0.png', 'click-1.png'],
            frameDurationMs: 83,
          },
          drag: { type: 'image', source: 'drag.png' },
          warn: { type: 'image', source: 'warn.png' },
        },
        states: {},
      },
      assetBaseUrl: 'asset://localhost/pets/bite/',
    })),
    getPlatformCapabilities: vi.fn(async () => ({
      os: 'windows' as const,
      always_on_top: { status: 'available' as const },
      fullscreen_detection: { status: 'available' as const },
      autostart: { status: 'available' as const },
      hide_show_hotkey: { status: 'available' as const },
    })),
    updateSettings: vi.fn(async (next) => next),
    refreshProvider: vi.fn(async () => undefined),
    startDragging: vi.fn(async () => undefined),
    listenPositionMoved: vi.fn(async () => () => undefined),
    togglePanel: vi.fn(async () => 'shown' as const),
    openPanel: vi.fn(async () => undefined),
    fitOverlay: vi.fn(async () => ({
      horizontal: 'right' as const,
      vertical: 'up' as const,
    })),
    updateTray: vi.fn(async () => undefined),
    getTrayStatus: vi.fn(async () => ({
      title: '',
      extra: '',
      tooltip: 'CacheBite',
      busy: false,
    })),
    listenTrayStatus: vi.fn(async () => () => undefined),
    clickIsland: vi.fn(async () => undefined),
    listenPanelVisibility: vi.fn(async () => () => undefined),
    listenPanelOpened: vi.fn(async (next) => {
      panelOpened = next;
      return () => undefined;
    }),
    reanchorPanel: vi.fn(async () => undefined),
    listenPanelClosing: vi.fn(async (next: () => void) => {
      panelClosing = next;
      return () => undefined;
    }),
    listenTrayOpened: vi.fn(async (next: () => void) => {
      trayOpened = next;
      return () => undefined;
    }),
    showPetMenu: vi.fn(async () => undefined),
    resizePanel: vi.fn(async () => undefined),
    hidePanel: vi.fn(async () => undefined),
    quit: vi.fn(async () => undefined),
    getUpdateState: vi.fn(async () => ({
      currentVersion: '2.0.0',
      status: { status: 'up_to_date' as const },
    })),
    listenUpdateState: vi.fn(async (next) => {
      updateListener = next;
      return () => undefined;
    }),
    checkForUpdate: vi.fn(async () => undefined),
    installUpdate: vi.fn(async () => undefined),
  };
  return {
    gateway,
    emit: (state: ProviderBackendStateWire) => listener(state),
    emitSettings: (next: AppSettings) => settingsListener(next),
    emitUpdate: (state: UpdateStateWire) => updateListener(state),
    emitRefreshing: (provider: 'claude' | 'codex' | 'antigravity') =>
      refreshingListener(provider),
  };
};

const notifications: NotificationAdapter = {
  capability: vi.fn(async () => ({ status: 'available' as const })),
  permission: vi.fn(async () => 'granted' as const),
  requestPermission: vi.fn(async () => 'granted' as const),
  send: vi.fn(async () => undefined),
};

const renderApp = (
  gateway: AppGateway,
  adapter: NotificationAdapter = notifications,
) => render(App, { props: { gateway, notificationAdapter: adapter } });

const asPanel = () => window.history.replaceState({}, '', '/?window=panel');
const capsule = () => screen.findByRole('group', { name: /Main limit/ });
const bite = () =>
  screen.findByRole('button', { name: /Bite\. Click for details/ });
const openSettings = async () => {
  await screen.findByRole('button', { name: 'Settings' });
  await fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
};
/** Settings is split into Style / Providers / General pages. */
const showSettingsTab = (name: 'Style' | 'Providers' | 'General') =>
  fireEvent.click(
    within(screen.getByRole('tablist', { name: 'Settings section' })).getByRole(
      'tab',
      { name },
    ),
  );

describe('overlay window', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    window.history.replaceState({}, '', '/');
    document.documentElement.removeAttribute('data-theme');
  });

  it('hydrates the Compact capsule with the main limit and host summary', async () => {
    const { gateway } = fixture({ selectedProviders: ['claude', 'codex'] });
    renderApp(gateway);

    expect((await capsule()).getAttribute('aria-label')).toBe(
      'Main limit: Claude weekly, 19 percent left',
    );
    expect(screen.getByText('19%')).toBeTruthy();
    expect(screen.getByText('Claude · weekly')).toBeTruthy();
    expect(
      screen
        .getByLabelText('CacheBite')
        .getAttribute('data-collector-mode-claude'),
    ).toBe('fixture');
    expect(gateway.updateSettings).not.toHaveBeenCalled();
    await waitFor(() => expect(gateway.getHostMetrics).toHaveBeenCalled());
  });

  it('keeps the card open across a brief pointer gap and closes after leaving', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { gateway } = fixture({ selectedProviders: ['claude', 'codex'] });
    renderApp(gateway);
    await capsule();
    const stage = document.querySelector('.stage') as HTMLElement;

    await fireEvent.pointerEnter(stage);
    expect(
      await screen.findByText('Claude weekly is getting low'),
    ).toBeTruthy();
    expect(screen.getByText('RAM')).toBeTruthy();

    await fireEvent.pointerLeave(stage);
    await vi.advanceTimersByTimeAsync(150);
    await fireEvent.pointerEnter(stage);
    await vi.advanceTimersByTimeAsync(400);
    expect(screen.queryByText('Claude weekly is getting low')).toBeTruthy();

    await fireEvent.pointerLeave(stage);
    await vi.advanceTimersByTimeAsync(250);
    expect(screen.queryByText('Claude weekly is getting low')).toBeTruthy();
    await vi.advanceTimersByTimeAsync(150);
    await waitFor(() =>
      expect(screen.queryByText('Claude weekly is getting low')).toBeNull(),
    );
  });

  it('reveals the Compact card only after fit_overlay settles and reverses mid-close on re-enter', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let resolveFit!: (placement: {
      horizontal: 'right' | 'left';
      vertical: 'up' | 'down';
    }) => void;
    const { gateway } = fixture({ selectedProviders: ['claude', 'codex'] });
    vi.mocked(gateway.fitOverlay).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFit = resolve;
        }),
    );
    renderApp(gateway);
    await capsule();
    const stage = document.querySelector('.stage') as HTMLElement;
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 354,
      bottom: 330,
      width: 354,
      height: 330,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    await fireEvent.pointerEnter(stage);
    const card = await screen.findByLabelText('Usage');
    expect(card.classList).toContain('opening');
    expect(card.classList).not.toContain('shown');

    await waitFor(() => expect(gateway.fitOverlay).toHaveBeenCalledTimes(1));
    resolveFit({ horizontal: 'left', vertical: 'down' });
    // Placement flipped, so the card waits for the relayout fit too before revealing.
    await waitFor(() => expect(gateway.fitOverlay).toHaveBeenCalledTimes(2));
    expect(card.classList).toContain('opening');
    expect(card.classList).not.toContain('shown');
    resolveFit({ horizontal: 'left', vertical: 'down' });
    await vi.advanceTimersByTimeAsync(80);
    await waitFor(() => expect(card.classList).toContain('shown'));
    expect(card.classList).not.toContain('opening');
    const main = screen.getByLabelText('CacheBite');
    expect(main.style.justifyContent).toBe('flex-end');
    expect(main.style.alignItems).toBe('flex-start');

    // Leaving past the 200 ms grace enters the 150 ms close fade; re-entering
    // mid-close restores `.shown` without unmounting the card.
    await fireEvent.pointerLeave(stage);
    await vi.advanceTimersByTimeAsync(240);
    expect(card.classList).not.toContain('shown');
    expect(screen.queryByLabelText('Usage')).toBe(card);

    await fireEvent.pointerEnter(stage);
    await waitFor(() => expect(card.classList).toContain('shown'));
    await vi.advanceTimersByTimeAsync(200);
    expect(screen.queryByLabelText('Usage')).toBe(card);
  });

  it('opens the card for six seconds when the tightest limit passes 80 %', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { gateway, emit } = fixture();
    vi.mocked(gateway.getProviderStates).mockResolvedValue({
      claude: active('claude', 1, 20, 30),
      codex: active('codex'),
      antigravity: noSnapshot('antigravity', 'not_installed'),
    });
    renderApp(gateway);
    await capsule();
    await waitFor(() =>
      expect(gateway.listenProviderStates).toHaveBeenCalled(),
    );

    emit(active('claude', 2, 20, 82));
    expect(
      await screen.findByText('Claude weekly is getting low'),
    ).toBeTruthy();
    await vi.advanceTimersByTimeAsync(6_100);
    await waitFor(() =>
      expect(screen.queryByText('Claude weekly is getting low')).toBeNull(),
    );
  });

  it('pins the card on a single click and toggles the panel on a double-click', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { gateway } = fixture();
    renderApp(gateway);
    const target = await bite();

    await fireEvent(target, pointerEvent('pointerdown', 10, 10));
    await fireEvent(target, pointerEvent('pointerup', 10, 10, 0));
    await vi.advanceTimersByTimeAsync(350);
    expect(
      await screen.findByText('Claude weekly is getting low'),
    ).toBeTruthy();
    expect(gateway.togglePanel).not.toHaveBeenCalled();

    await fireEvent(target, pointerEvent('pointerdown', 10, 10));
    await fireEvent(target, pointerEvent('pointerup', 10, 10, 0));
    await fireEvent(target, pointerEvent('pointerdown', 10, 10));
    await fireEvent(target, pointerEvent('pointerup', 10, 10, 0));
    await vi.advanceTimersByTimeAsync(350);
    expect(gateway.togglePanel).toHaveBeenCalledOnce();
    // The double-click's own first click must not also unpin the card.
    expect(screen.getByText('Claude weekly is getting low')).toBeTruthy();
  });

  it('opens the popover on a single click in the Full style', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { gateway } = fixture({ desktopStyle: 'full' });
    renderApp(gateway);
    const target = await bite();

    await fireEvent(target, pointerEvent('pointerdown', 10, 10));
    await fireEvent(target, pointerEvent('pointerup', 10, 10, 0));
    await vi.advanceTimersByTimeAsync(350);

    expect(gateway.openPanel).toHaveBeenCalledOnce();
    expect(screen.getByText('weekly left')).toBeTruthy();
  });

  it('shows a refresh started in the popover as Bite nibbling and the spinner', async () => {
    const { gateway, emit, emitRefreshing } = fixture({
      selectedProviders: ['codex'],
    });
    renderApp(gateway);
    await capsule();
    await waitFor(() =>
      expect(gateway.listenProviderRefreshing).toHaveBeenCalled(),
    );

    emitRefreshing('codex');

    expect(await screen.findByText('Refreshing…')).toBeTruthy();
    expect(screen.getByText('Reading 1 provider')).toBeTruthy();
    expect(document.querySelector('.stage')?.getAttribute('data-clip')).toBe(
      'nibble',
    );

    emit(active('codex', 2));
    await waitFor(() => expect(screen.queryByText('Refreshing…')).toBeNull());
  });

  it('starts with Bite asleep and the capsule checking until usage arrives', async () => {
    const { gateway, emit } = fixture();
    vi.mocked(gateway.getProviderStates).mockResolvedValue({
      claude: { ...noSnapshot('claude', null), revision: 0 },
      codex: { ...noSnapshot('codex', null), revision: 0 },
      antigravity: noSnapshot('antigravity', 'not_installed'),
    });
    renderApp(gateway);
    expect(await screen.findByText('Checking…')).toBeTruthy();
    expect(screen.queryByText('Bite is napping')).toBeNull();
    expect(document.querySelector('.stage')?.getAttribute('data-clip')).toBe(
      'sleep',
    );
    // Moving the pointer does not wake Bite while there is nothing to show.
    await fireEvent.pointerMove(
      document.querySelector('.stage') as HTMLElement,
    );
    expect(document.querySelector('.stage')?.getAttribute('data-clip')).toBe(
      'sleep',
    );
    await waitFor(() =>
      expect(gateway.listenProviderStates).toHaveBeenCalled(),
    );

    emit(active('claude', 1, 20, 30));

    await waitFor(() =>
      expect(document.querySelector('.stage')?.getAttribute('data-clip')).toBe(
        'idle',
      ),
    );
  });

  it('names the first provider instead of checking when none can be read', async () => {
    const { gateway } = fixture();
    vi.mocked(gateway.getProviderStates).mockResolvedValue({
      claude: noSnapshot('claude', 'not_signed_in'),
      codex: noSnapshot('codex', 'not_signed_in'),
      antigravity: noSnapshot('antigravity', 'not_installed'),
    });
    renderApp(gateway);
    expect(
      await screen.findByRole('group', { name: 'Claude · Sign in needed' }),
    ).toBeTruthy();
    expect(screen.getByText('Open for details')).toBeTruthy();
    expect(screen.queryByText('Checking…')).toBeNull();
    expect(document.querySelector('.capsule .spinner')).toBeNull();
  });

  it('dims the capsule number and drops the walking room when the card opens', async () => {
    const { gateway } = fixture();
    vi.mocked(gateway.getProviderStates).mockResolvedValue({
      claude: {
        ...active('claude'),
        failure_class: 'network',
      },
      codex: active('codex'),
      antigravity: noSnapshot('antigravity', 'not_installed'),
    });
    renderApp(gateway);
    await capsule();
    expect(document.querySelector('.head-value.dimmed')).not.toBeNull();
    expect(document.querySelector('.bite-cell.expanded')).toBeNull();

    await fireEvent.pointerEnter(
      document.querySelector('.stage') as HTMLElement,
    );
    await screen.findByRole('button', { name: 'Open details' });
    expect(document.querySelector('.bite-cell.expanded')).not.toBeNull();
  });

  it('opens the panel from the Compact card', async () => {
    const { gateway } = fixture();
    renderApp(gateway);
    await capsule();
    await fireEvent.pointerEnter(
      document.querySelector('.stage') as HTMLElement,
    );
    await fireEvent.click(
      await screen.findByRole('button', { name: 'Open details' }),
    );
    expect(gateway.openPanel).toHaveBeenCalledOnce();
  });

  it('pins Compact, Minimal, tray, and Bite mood to the top-most provider while keeping card header and auto-open on tightest', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { gateway, emit, emitSettings } = fixture({
      selectedProviders: ['codex', 'claude'],
    });
    vi.mocked(gateway.getProviderStates).mockResolvedValue({
      claude: active('claude', 1, 20, 30),
      codex: active('codex', 1, 41, 58),
      antigravity: noSnapshot('antigravity', 'not_installed'),
    });
    renderApp(gateway);

    expect((await capsule()).getAttribute('aria-label')).toBe(
      'Main limit: Codex weekly, 42 percent left',
    );
    expect(document.querySelector('.stage')?.getAttribute('data-clip')).toBe(
      'idle',
    );
    await waitFor(() =>
      expect(gateway.listenProviderStates).toHaveBeenCalled(),
    );

    // Claude (2nd provider) crosses 80%: card still auto-opens for D1 while Bite stays idle.
    emit(active('claude', 2, 64, 82));
    expect(
      await screen.findByText('Claude weekly is getting low'),
    ).toBeTruthy();
    expect(document.querySelector('.stage')?.getAttribute('data-clip')).toBe(
      'idle',
    );
    await vi.advanceTimersByTimeAsync(6_100);
    await waitFor(() =>
      expect(screen.queryByText('Claude weekly is getting low')).toBeNull(),
    );
    expect((await capsule()).getAttribute('aria-label')).toBe(
      'Main limit: Codex weekly, 42 percent left',
    );

    // Reordering Claude to the top immediately switches Compact capsule & Bite mood.
    emitSettings({
      ...baseSettings,
      selectedProviders: ['claude', 'codex'],
    });
    await waitFor(() =>
      expect(
        document.querySelector('.capsule')?.getAttribute('aria-label'),
      ).toBe('Main limit: Claude weekly, 18 percent left'),
    );
    expect(document.querySelector('.stage')?.getAttribute('data-clip')).toBe(
      'warn',
    );
    cleanup();
    vi.useRealTimers();

    // Minimal mirrors the top-most provider to glow, badge, mood, and tray.
    const minimal = fixture({
      desktopStyle: 'minimal',
      selectedProviders: ['codex', 'claude'],
    });
    renderApp(minimal.gateway);
    expect(
      await screen.findByRole('group', { name: 'Bite, idle' }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(minimal.gateway.updateTray).toHaveBeenCalledWith({
        title: '42%',
        extra: '',
        tooltip: 'Codex weekly · 42% left',
        busy: false,
      }),
    );
    cleanup();

    // When the top-most provider has no data, Compact does not fall back to the 2nd provider.
    const missingTop = fixture({ selectedProviders: ['codex', 'claude'] });
    vi.mocked(missingTop.gateway.getProviderStates).mockResolvedValue({
      claude: active('claude'),
      codex: noSnapshot('codex', 'not_signed_in'),
      antigravity: noSnapshot('antigravity', 'not_installed'),
    });
    renderApp(missingTop.gateway);
    expect(
      await screen.findByRole('group', { name: 'Codex · Sign in needed' }),
    ).toBeTruthy();
    expect(document.querySelector('.stage')?.getAttribute('data-clip')).toBe(
      'sleep',
    );
  });

  it('greets a tray open with the happy clip', async () => {
    // Calm data: warn and critical clips outrank a greeting, as after a reset.
    const minimal = fixture({
      desktopStyle: 'minimal',
      selectedProviders: ['codex', 'claude'],
    });
    renderApp(minimal.gateway);
    await screen.findByRole('group', { name: 'Bite, idle' });
    await waitFor(() => expect(trayOpened).toBeTypeOf('function'));

    trayOpened?.();

    await waitFor(() =>
      expect(document.querySelector('.stage')?.getAttribute('data-clip')).toBe(
        'happy',
      ),
    );
    expect(document.querySelector('.hop-wrap.hop')).toBeTruthy();
  });

  it('mirrors the main limit to the tray only in the Minimal style', async () => {
    const minimal = fixture({ desktopStyle: 'minimal' });
    renderApp(minimal.gateway);
    expect(
      await screen.findByRole('group', { name: /Bite, warn, 19%/ }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(minimal.gateway.updateTray).toHaveBeenCalledWith({
        title: '19%',
        extra: '',
        tooltip: 'Claude weekly · 19% left',
        busy: false,
      }),
    );
    cleanup();

    // Tray extra puts the chosen host reading beside the number.
    const withCpu = fixture({ desktopStyle: 'minimal', trayExtra: 'cpu' });
    renderApp(withCpu.gateway);
    await waitFor(() =>
      expect(withCpu.gateway.updateTray).toHaveBeenLastCalledWith({
        title: '19%',
        extra: '24%',
        tooltip: 'Claude weekly · 19% left',
        busy: false,
      }),
    );
    cleanup();

    const compact = fixture();
    renderApp(compact.gateway);
    await capsule();
    expect(compact.gateway.updateTray).not.toHaveBeenCalled();
  });

  it('follows a style and appearance change from another window', async () => {
    const { gateway, emitSettings } = fixture();
    renderApp(gateway);
    await capsule();
    await waitFor(() => expect(gateway.listenSettings).toHaveBeenCalled());

    emitSettings({ ...baseSettings, desktopStyle: 'full', appearance: 'dark' });

    expect(await screen.findByText('weekly left')).toBeTruthy();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('starts native dragging once and lifts Bite while dragging', async () => {
    const { gateway } = fixture();
    renderApp(gateway);
    const target = await bite();

    await fireEvent(target, pointerEvent('pointerdown', 10, 10));
    await fireEvent(target, pointerEvent('pointermove', 20, 10));
    await fireEvent(target, pointerEvent('pointermove', 30, 10));

    expect(gateway.startDragging).toHaveBeenCalledOnce();
    expect(document.querySelector('.stage')?.getAttribute('data-clip')).toBe(
      'drag',
    );
    expect(document.querySelector('.island.lifted')).not.toBeNull();
  });

  it('saves window moves only while the user drags, plus a short settle', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { gateway } = fixture();
    renderApp(gateway);
    const target = await bite();
    await waitFor(() => expect(gateway.listenPositionMoved).toHaveBeenCalled());
    const isUserMove = vi.mocked(gateway.listenPositionMoved).mock
      .calls[0]?.[2] as () => boolean;
    // A layout move, e.g. the Compact card growing upward.
    expect(isUserMove()).toBe(false);

    await fireEvent(target, pointerEvent('pointerdown', 10, 10));
    await fireEvent(target, pointerEvent('pointermove', 30, 10));
    expect(isUserMove()).toBe(true);

    await fireEvent(window, new Event('blur'));
    expect(isUserMove()).toBe(true);
    await vi.advanceTimersByTimeAsync(1_001);
    expect(isUserMove()).toBe(false);
    vi.useRealTimers();
  });

  it('releases the drag when the OS swallows pointerup, on blur, or on the next press', async () => {
    const { gateway } = fixture();
    renderApp(gateway);
    const target = await bite();
    const stage = () => document.querySelector('.stage');
    const drag = async () => {
      await fireEvent(target, pointerEvent('pointerdown', 10, 10));
      await fireEvent(target, pointerEvent('pointermove', 30, 10));
      expect(stage()?.getAttribute('data-clip')).toBe('drag');
    };

    await drag();
    await fireEvent(window, pointerEvent('pointermove', 30, 10, 0));
    expect(stage()?.getAttribute('data-clip')).not.toBe('drag');

    await drag();
    await fireEvent(window, new Event('blur'));
    expect(stage()?.getAttribute('data-clip')).not.toBe('drag');

    await drag();
    await fireEvent(target, pointerEvent('pointerdown', 10, 10, 2, 2));
    expect(stage()?.getAttribute('data-clip')).not.toBe('drag');
  });

  it('requests the native menu on right-click without opening a drag', async () => {
    const { gateway } = fixture();
    renderApp(gateway);
    const target = await bite();

    await fireEvent(target, pointerEvent('pointerdown', 10, 10, 2, 2));
    await fireEvent(target, pointerEvent('pointermove', 40, 10, 2));
    await fireEvent.contextMenu(target);

    expect(gateway.showPetMenu).toHaveBeenCalledOnce();
    expect(gateway.startDragging).not.toHaveBeenCalled();
  });

  it('reports its measured size so the window grows toward the screen', async () => {
    let notify = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          notify = () => callback([], this as unknown as ResizeObserver);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const { gateway } = fixture();
    vi.mocked(gateway.fitOverlay).mockResolvedValue({
      horizontal: 'left',
      vertical: 'down',
    });
    renderApp(gateway);
    await capsule();
    const stage = document.querySelector('.stage') as HTMLElement;
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 300,
      bottom: 52,
      width: 299.4,
      height: 51.2,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    notify();

    await waitFor(() =>
      expect(gateway.fitOverlay).toHaveBeenCalledWith(
        { width: 300, height: 52 },
        expect.objectContaining({ width: expect.any(Number) }),
        false,
      ),
    );
    // The content grew left, so Bite now stands on the capsule's right.
    await waitFor(() =>
      expect(
        (document.querySelector('.island') as HTMLElement).style.flexDirection,
      ).toBe('row-reverse'),
    );
    // Same window size, Bite on the other side: measured again so the native
    // side keeps Bite where it was dropped. Only once — no ping-pong.
    await waitFor(() =>
      expect(gateway.fitOverlay).toHaveBeenLastCalledWith(
        { width: 300, height: 52 },
        expect.any(Object),
        true,
      ),
    );
    expect(
      vi.mocked(gateway.fitOverlay).mock.calls.filter((call) => call[2]),
    ).toHaveLength(1);
  });

  it('shows a diagnostic for an invalid pet package and still renders usage', async () => {
    const { gateway } = fixture();
    vi.mocked(gateway.getPetPackage).mockResolvedValue({
      manifest: { id: '../bad' },
      assetBaseUrl: 'asset://localhost/pets/bad/',
    });
    renderApp(gateway);
    expect(await screen.findByText('Pet package unavailable')).toBeTruthy();
    expect(await capsule()).toBeTruthy();
  });

  it('retires the speech bubble once its deadline passes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { gateway, emit } = fixture();
    vi.mocked(gateway.getProviderStates).mockResolvedValue({
      claude: active('claude', 1, 91, 40),
      codex: active('codex'),
      antigravity: noSnapshot('antigravity', 'not_installed'),
    });
    renderApp(gateway);
    await capsule();
    await waitFor(() =>
      expect(gateway.listenProviderStates).toHaveBeenCalled(),
    );

    emit(active('claude', 2, 100, 40));
    expect(
      await screen.findByRole('button', { name: '5-hour usage is exhausted' }),
    ).toBeTruthy();
    await vi.advanceTimersByTimeAsync(8_100);
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: '5-hour usage is exhausted' }),
      ).toBeNull(),
    );
  });

  it('shows a fixed diagnostic when position persistence fails', async () => {
    const { gateway } = fixture();
    let reportFailure!: (failure: 'position_save_failed') => void;
    vi.mocked(gateway.listenPositionMoved).mockImplementation(
      async (_next, failure) => {
        reportFailure = failure!;
        return () => undefined;
      },
    );
    renderApp(gateway);
    await capsule();
    await waitFor(() => expect(gateway.listenPositionMoved).toHaveBeenCalled());

    reportFailure('position_save_failed');

    expect(
      await screen.findByText('Window position could not be saved'),
    ).toBeTruthy();
  });
});

describe('startup and listeners', () => {
  afterEach(() => {
    cleanup();
    window.history.replaceState({}, '', '/');
  });

  it('retries a startup read rejected while native setup is still running', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { gateway } = fixture();
    vi.mocked(gateway.getProviderStates)
      .mockRejectedValueOnce(new Error('state not managed yet'))
      .mockRejectedValueOnce(new Error('state not managed yet'));
    renderApp(gateway);

    await vi.advanceTimersByTimeAsync(700);
    expect(await capsule()).toBeTruthy();
    expect(screen.queryByText('CacheBite could not start')).toBeNull();
    expect(gateway.getProviderStates).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });

  it('renders a retry action when startup keeps failing and recovers on retry', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { gateway } = fixture();
    const states = vi.mocked(gateway.getProviderStates);
    const working = states.getMockImplementation();
    states.mockRejectedValue(new Error('native startup failed'));
    renderApp(gateway);

    await vi.advanceTimersByTimeAsync(10 * 300 + 100);
    expect(await screen.findByText('CacheBite could not start')).toBeTruthy();
    expect(states).toHaveBeenCalledTimes(11);
    vi.useRealTimers();
    if (working) states.mockImplementation(working);
    await fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await capsule()).toBeTruthy();
  });

  it('becomes ready even when a listener never resolves', async () => {
    const { gateway } = fixture();
    vi.mocked(gateway.listenProviderStates).mockImplementation(
      () => new Promise(() => undefined),
    );
    renderApp(gateway);
    expect(await capsule()).toBeTruthy();
    expect(screen.queryByText('CacheBite is starting')).toBeNull();
  });

  it('cleans the provider listener when position registration fails', async () => {
    const { gateway } = fixture();
    const providerCleanup = vi.fn(() => {
      throw new Error('cleanup failed');
    });
    vi.mocked(gateway.listenProviderStates).mockResolvedValue(providerCleanup);
    vi.mocked(gateway.listenPositionMoved).mockRejectedValue(
      new Error('position listener failed'),
    );
    renderApp(gateway);
    expect(await capsule()).toBeTruthy();
    await waitFor(() => expect(providerCleanup).toHaveBeenCalledOnce());
  });

  it('cleans a listener that resolves after unmount', async () => {
    const { gateway } = fixture();
    let resolveListener!: (cleanup: () => void) => void;
    vi.mocked(gateway.listenProviderStates).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveListener = resolve;
        }),
    );
    const view = renderApp(gateway);
    await waitFor(() =>
      expect(gateway.listenProviderStates).toHaveBeenCalled(),
    );
    view.unmount();
    const lateCleanup = vi.fn();

    resolveListener(lateCleanup);

    await waitFor(() => expect(lateCleanup).toHaveBeenCalledOnce());
  });

  it('runs every cleanup on unmount even when one throws', async () => {
    const { gateway } = fixture();
    const providerCleanup = vi.fn(() => {
      throw new Error('provider cleanup failed');
    });
    const positionCleanup = vi.fn();
    vi.mocked(gateway.listenProviderStates).mockResolvedValue(providerCleanup);
    vi.mocked(gateway.listenPositionMoved).mockResolvedValue(positionCleanup);
    const view = renderApp(gateway);
    await capsule();
    await waitFor(() => expect(gateway.listenPositionMoved).toHaveBeenCalled());

    view.unmount();

    expect(providerCleanup).toHaveBeenCalledOnce();
    expect(positionCleanup).toHaveBeenCalledOnce();
  });
});

describe('popover window', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    window.history.replaceState({}, '', '/');
    document.documentElement.removeAttribute('data-theme');
  });

  it('shows every selected provider, the host tiles and the disks', async () => {
    asPanel();
    const { gateway } = fixture({ selectedProviders: ['claude', 'codex'] });
    renderApp(gateway);

    expect(await screen.findByText('Claude weekly is low')).toBeTruthy();
    expect(screen.getByLabelText('Claude usage')).toBeTruthy();
    expect(screen.getByLabelText('Codex usage')).toBeTruthy();
    expect(screen.getByText('Updated 1 min ago')).toBeTruthy();
    expect(await screen.findByText('480 / 512 GB')).toBeTruthy();
    expect(screen.getByText('77%')).toBeTruthy();
  });

  it('explains sign-in and no quota, and hides an uninstalled provider', async () => {
    asPanel();
    const { gateway } = fixture({
      selectedProviders: ['claude', 'codex', 'antigravity'],
    });
    vi.mocked(gateway.getProviderStates).mockResolvedValue({
      claude: active('claude'),
      codex: noSnapshot('codex', 'not_signed_in'),
      antigravity: noSnapshot('antigravity', 'no_quota'),
    });
    renderApp(gateway);

    expect(await screen.findByText('Sign in to the Codex CLI')).toBeTruthy();
    expect(screen.getByText('codex login')).toBeTruthy();
    expect(
      screen.getByText(
        'No subscription quota on this sign-in. Use a Google account to see limits.',
      ),
    ).toBeTruthy();
    cleanup();

    const missing = fixture({ selectedProviders: ['claude', 'antigravity'] });
    renderApp(missing.gateway);
    await screen.findByLabelText('Claude usage');
    expect(screen.queryByLabelText('Antigravity usage')).toBeNull();
  });

  it('ages fresh numbers into stale without a new provider event', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    asPanel();
    const { gateway } = fixture({ selectedProviders: ['codex'] });
    vi.mocked(gateway.getProviderStates).mockResolvedValue({
      claude: active('claude'),
      codex: active(
        'codex',
        1,
        41,
        58,
        new Date(Date.now() - 19 * MIN).toISOString(),
      ),
      antigravity: noSnapshot('antigravity', 'not_installed'),
    });
    renderApp(gateway);
    await screen.findByLabelText('Codex usage');
    expect(screen.queryByText(/Stale ·/)).toBeNull();

    await vi.advanceTimersByTimeAsync(2 * MIN);

    expect(await screen.findByText('Stale · 21 min')).toBeTruthy();
  });

  it('drops the numbers when the backend reports the snapshot expired', async () => {
    asPanel();
    const { gateway, emit } = fixture();
    renderApp(gateway);
    expect(await screen.findByText('19%')).toBeTruthy();
    await waitFor(() =>
      expect(gateway.listenProviderStates).toHaveBeenCalled(),
    );

    emit({ ...active('claude', 2), expired: true, failure_class: 'network' });

    await waitFor(() => expect(screen.queryByText('19%')).toBeNull());
    expect(screen.getByLabelText('Claude usage')).toBeTruthy();
  });

  it('refreshes every selected provider from Refresh now', async () => {
    asPanel();
    const { gateway } = fixture({ selectedProviders: ['claude', 'codex'] });
    renderApp(gateway);
    await fireEvent.click(
      await screen.findByRole('button', { name: /Refresh now/ }),
    );
    expect(gateway.refreshProvider).toHaveBeenCalledWith('claude');
    expect(gateway.refreshProvider).toHaveBeenCalledWith('codex');
  });

  it('hides through ✕ without quitting', async () => {
    asPanel();
    const { gateway } = fixture();
    renderApp(gateway);
    await fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    expect(gateway.hidePanel).toHaveBeenCalledOnce();
    expect(gateway.quit).not.toHaveBeenCalled();
  });

  it('resizes to rendered content, dedupes success and retries failure', async () => {
    asPanel();
    let notify = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          notify = () => callback([], this as unknown as ResizeObserver);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const { gateway } = fixture();
    const resizePanel = vi.mocked(gateway.resizePanel);
    let measured = 383.2;
    renderApp(gateway);
    await screen.findByLabelText('Claude usage');
    vi.spyOn(
      document.querySelector('.content') as HTMLElement,
      'getBoundingClientRect',
    ).mockReturnValue({
      left: 0,
      top: 0,
      right: 340,
      bottom: 384,
      width: 340,
      get height() {
        return measured;
      },
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    notify();
    await waitFor(() => expect(resizePanel).toHaveBeenCalledWith(384));
    notify();
    expect(resizePanel).toHaveBeenCalledOnce();

    resizePanel.mockRejectedValueOnce(new Error('transient'));
    measured = 384.2;
    notify();
    await waitFor(() => expect(resizePanel).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    notify();
    await waitFor(() => expect(resizePanel).toHaveBeenCalledTimes(3));
    expect(resizePanel).toHaveBeenLastCalledWith(385);
  });
});

describe('settings', () => {
  afterEach(() => {
    cleanup();
    window.history.replaceState({}, '', '/');
    document.documentElement.removeAttribute('data-theme');
  });

  it('opens from the gear and returns with Back', async () => {
    asPanel();
    const { gateway } = fixture();
    renderApp(gateway);
    await openSettings();
    expect(screen.getByText('Desktop style')).toBeTruthy();
    await showSettingsTab('General');
    expect(screen.getByText('Ctrl Shift H')).toBeTruthy();
    expect(screen.getByText('Version 2.0.0')).toBeTruthy();
    expect(screen.getByText('Up to date')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: '‹ Back' }));
    expect(await screen.findByLabelText('Claude usage')).toBeTruthy();
  });

  it('brings Bite with the popover in Tray only, reveals it on each open and folds it on close', async () => {
    asPanel();
    const { gateway } = fixture({
      desktopStyle: 'minimal',
      minimalMode: 'tray_only',
    });
    renderApp(gateway);
    await screen.findByRole('button', { name: 'Settings' });
    await waitFor(() =>
      expect(document.querySelector('.reveal .ambient')).toBeTruthy(),
    );
    expect(document.querySelector('.reveal.animated')).toBeNull();
    // One surface: Minimal's Bite stands above, so the header has none.
    expect(document.querySelector('.reveal .popover.embedded')).toBeTruthy();
    expect(
      document.querySelector('.reveal .popover .header [role="img"]'),
    ).toBeNull();
    // …and one ✕, at the top of that surface, which hides the panel.
    const closes = screen.getAllByRole('button', { name: 'Close' });
    expect(closes).toHaveLength(1);
    expect(closes[0]?.closest('.ambient')).toBeTruthy();
    await fireEvent.click(closes[0]!);
    expect(gateway.hidePanel).toHaveBeenCalled();
    await waitFor(() => expect(panelOpened).toBeTypeOf('function'));

    panelOpened?.({ horizontal: 'left', vertical: 'up' });

    await waitFor(() =>
      expect(document.querySelector('.reveal.animated')).toBeTruthy(),
    );
    // Closing folds it back into the island before the window hides.
    panelClosing?.();
    await waitFor(() =>
      expect(document.querySelector('.reveal.closing')).toBeTruthy(),
    );
  });

  it('grows the popover out of the side it opened from and folds it back on close', async () => {
    asPanel();
    const { gateway } = fixture();
    renderApp(gateway);
    await screen.findByRole('button', { name: 'Settings' });
    await waitFor(() => expect(panelOpened).toBeTypeOf('function'));

    // Opened to Bite's upper left: grows from its bottom-right corner.
    panelOpened?.({ horizontal: 'left', vertical: 'up' });
    await waitFor(() =>
      expect(document.querySelector('.panel-motion.opening')).toBeTruthy(),
    );
    const motion = document.querySelector<HTMLElement>('.panel-motion')!;
    expect(motion.style.transformOrigin).toBe('right bottom');
    expect(motion.style.getPropertyValue('--rise')).toBe('8px');

    panelClosing?.();
    await waitFor(() =>
      expect(document.querySelector('.panel-motion.closing')).toBeTruthy(),
    );
  });

  it('announces the Settings pages as tabs and moves between them with the arrow keys', async () => {
    asPanel();
    const { gateway } = fixture();
    renderApp(gateway);
    await openSettings();
    const style = screen.getByRole('tab', { name: 'Style' });
    expect(style.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel')).toBeTruthy();

    await fireEvent.keyDown(style, { key: 'ArrowRight' });
    expect(
      screen
        .getByRole('tab', { name: 'Providers' })
        .getAttribute('aria-selected'),
    ).toBe('true');
    expect(screen.getByRole('switch', { name: 'Show Claude' })).toBeTruthy();
    await fireEvent.keyDown(screen.getByRole('tab', { name: 'Providers' }), {
      key: 'ArrowLeft',
    });
    expect(screen.getByText('Desktop style')).toBeTruthy();
  });

  it('reopens at the new anchor on Back only when Settings changed the style', async () => {
    asPanel();
    const { gateway } = fixture();
    renderApp(gateway);
    await openSettings();
    await fireEvent.click(screen.getByRole('button', { name: '‹ Back' }));
    expect(gateway.reanchorPanel).not.toHaveBeenCalled();

    await openSettings();
    await fireEvent.click(screen.getByRole('button', { name: /Minimal/ }));
    await waitFor(() =>
      expect(gateway.updateSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({ desktopStyle: 'minimal' }),
      ),
    );
    await fireEvent.click(screen.getByRole('button', { name: '‹ Back' }));
    expect(gateway.reanchorPanel).toHaveBeenCalledTimes(1);
  });

  it('keeps the plain popover outside Tray only', async () => {
    asPanel();
    const { gateway } = fixture({ desktopStyle: 'minimal' });
    renderApp(gateway);
    await screen.findByRole('button', { name: 'Settings' });
    expect(document.querySelector('.reveal')).toBeNull();
  });

  it('saves the desktop style, reading and appearance', async () => {
    asPanel();
    const { gateway } = fixture();
    renderApp(gateway);
    await openSettings();

    await fireEvent.click(screen.getByRole('button', { name: /Full/ }));
    await waitFor(() =>
      expect(gateway.updateSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({ desktopStyle: 'full' }),
      ),
    );
    await fireEvent.click(screen.getByRole('radio', { name: 'Used' }));
    await waitFor(() =>
      expect(gateway.updateSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({ displayAs: 'used' }),
      ),
    );
    await fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    await waitFor(() =>
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark'),
    );
  });

  it('shows the Minimal options only in Minimal and saves Bite and the tray extra', async () => {
    asPanel();
    const { gateway } = fixture();
    renderApp(gateway);
    await openSettings();
    expect(screen.queryByRole('radiogroup', { name: 'Tray extra' })).toBeNull();

    await fireEvent.click(screen.getByRole('button', { name: /Minimal/ }));
    expect(
      await screen.findByRole('radiogroup', { name: 'Tray extra' }),
    ).toBeTruthy();
    expect(
      screen.getByText('Bite stays on the desktop; the tray shows the number.'),
    ).toBeTruthy();

    await fireEvent.click(screen.getByRole('radio', { name: 'Tray only' }));
    await waitFor(() =>
      expect(gateway.updateSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({
          desktopStyle: 'minimal',
          minimalMode: 'tray_only',
        }),
      ),
    );
    expect(await screen.findByText(/Click the tray to open Bite/)).toBeTruthy();
    await fireEvent.click(screen.getByRole('radio', { name: 'RAM' }));
    await waitFor(() =>
      expect(gateway.updateSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({ trayExtra: 'ram' }),
      ),
    );
    // The preview shows what the tray will: the number, RAM smaller beside it.
    await waitFor(() =>
      expect(
        document.querySelector('.tray-chip .tray-extra')?.textContent,
      ).toBe('77%'),
    );
  });

  it('adds, removes and reorders providers but never turns off the last', async () => {
    asPanel();
    const { gateway } = fixture({ selectedProviders: ['claude'] });
    renderApp(gateway);
    await openSettings();
    await showSettingsTab('Providers');
    const claude = screen.getByRole('switch', { name: 'Show Claude' });
    expect(claude.getAttribute('aria-disabled')).toBe('true');
    await fireEvent.click(claude);
    expect(gateway.updateSettings).not.toHaveBeenCalled();
    // Antigravity is not installed in this fixture.
    expect(
      screen
        .getByRole('switch', { name: 'Show Antigravity' })
        .getAttribute('aria-disabled'),
    ).toBe('true');
    expect(screen.getByText('Not installed')).toBeTruthy();

    await fireEvent.click(screen.getByRole('switch', { name: 'Show Codex' }));
    await waitFor(() =>
      expect(gateway.updateSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({ selectedProviders: ['claude', 'codex'] }),
      ),
    );

    await fireEvent.keyDown(
      screen.getByRole('button', { name: /Reorder Codex/ }),
      { key: 'ArrowUp', altKey: true },
    );
    await waitFor(() =>
      expect(gateway.updateSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({ selectedProviders: ['codex', 'claude'] }),
      ),
    );
  });

  it('reorders providers via pointer drag on handle or row body and handles taps and cancels', async () => {
    asPanel();
    const { gateway } = fixture({
      selectedProviders: ['claude', 'codex', 'antigravity'],
    });
    vi.mocked(gateway.getProviderStates).mockResolvedValue({
      claude: active('claude'),
      codex: active('codex'),
      antigravity: active('antigravity', 1, 5, 28),
    });
    renderApp(gateway);
    await openSettings();
    await showSettingsTab('Providers');

    const mockBands = (order: readonly string[]) => {
      order.forEach((provider, index) => {
        const row = document.querySelector(
          `[data-provider="${provider}"]`,
        ) as HTMLElement;
        vi.spyOn(row, 'getBoundingClientRect').mockReturnValue({
          left: 0,
          top: index * 44,
          right: 312,
          bottom: (index + 1) * 44,
          width: 312,
          height: 44,
          x: 0,
          y: index * 44,
          toJSON: () => ({}),
        });
      });
    };

    // Drag Antigravity from its handle (index 2) to the top (index 0).
    mockBands(['claude', 'codex', 'antigravity']);
    const agyHandle = screen.getByRole('button', {
      name: /Reorder Antigravity/,
    });
    await fireEvent(agyHandle, pointerEvent('pointerdown', 20, 110));
    await fireEvent(window, pointerEvent('pointermove', 20, 10));
    expect(
      document.querySelector('[data-provider="antigravity"]')?.classList,
    ).toContain('dragging');
    expect(
      document.querySelector('[data-provider="claude"]')?.classList,
    ).toContain('drop-before');
    await fireEvent(window, pointerEvent('pointerup', 20, 10, 0));
    await waitFor(() =>
      expect(gateway.updateSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({
          selectedProviders: ['antigravity', 'claude', 'codex'],
        }),
      ),
    );

    // Drag Claude from its row text body (index 1) to the bottom (index 2).
    mockBands(['antigravity', 'claude', 'codex']);
    const claudeLabel = document.querySelector(
      '[data-provider="claude"] .text',
    ) as HTMLElement;
    await fireEvent(claudeLabel, pointerEvent('pointerdown', 80, 66));
    await fireEvent(window, pointerEvent('pointermove', 80, 125));
    expect(
      document.querySelector('[data-provider="codex"]')?.classList,
    ).toContain('drop-after');
    await fireEvent(window, pointerEvent('pointerup', 80, 125, 0));
    await waitFor(() =>
      expect(gateway.updateSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({
          selectedProviders: ['antigravity', 'codex', 'claude'],
        }),
      ),
    );

    // Escape, pointercancel, and released-buttons pointermove cancel without saving.
    const writesBeforeCancel = vi.mocked(gateway.updateSettings).mock.calls
      .length;
    mockBands(['antigravity', 'codex', 'claude']);
    const codexRow = document.querySelector(
      '[data-provider="codex"] .text',
    ) as HTMLElement;
    await fireEvent(codexRow, pointerEvent('pointerdown', 80, 66));
    await fireEvent(window, pointerEvent('pointermove', 80, 10));
    await fireEvent.keyDown(window, { key: 'Escape' });
    await fireEvent(window, pointerEvent('pointerup', 80, 10, 0));

    await fireEvent(codexRow, pointerEvent('pointerdown', 80, 66));
    await fireEvent(window, pointerEvent('pointermove', 80, 10, 0));

    // A short tap (< 4px) focuses the row's handle instead of reordering.
    await fireEvent(codexRow, pointerEvent('pointerdown', 80, 66));
    await fireEvent(window, pointerEvent('pointerup', 80, 67, 0));
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: /Reorder Codex/ }),
    );
    expect(gateway.updateSettings).toHaveBeenCalledTimes(writesBeforeCancel);
  });

  it('reorders with Alt + arrows from Switch or clicked row and preserves focus across consecutive moves', async () => {
    asPanel();
    const { gateway } = fixture({
      selectedProviders: ['claude', 'codex', 'antigravity'],
    });
    vi.mocked(gateway.getProviderStates).mockResolvedValue({
      claude: active('claude'),
      codex: active('codex'),
      antigravity: active('antigravity', 1, 5, 28),
    });
    renderApp(gateway);
    await openSettings();
    await showSettingsTab('Providers');

    // Focus Codex's Switch and move it up and back down: Switch keeps focus.
    const codexSwitch = screen.getByRole('switch', { name: 'Show Codex' });
    codexSwitch.focus();
    await fireEvent.keyDown(codexSwitch, { key: 'ArrowUp', altKey: true });
    await waitFor(() =>
      expect(gateway.updateSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({
          selectedProviders: ['codex', 'claude', 'antigravity'],
        }),
      ),
    );
    await waitFor(() => expect(document.activeElement).toBe(codexSwitch));

    await fireEvent.keyDown(codexSwitch, { key: 'ArrowDown', altKey: true });
    await waitFor(() =>
      expect(gateway.updateSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({
          selectedProviders: ['claude', 'codex', 'antigravity'],
        }),
      ),
    );
    await waitFor(() => expect(document.activeElement).toBe(codexSwitch));

    // Click Antigravity's row text to focus its handle, then move up twice in a row.
    const agyText = document.querySelector(
      '[data-provider="antigravity"] .text',
    ) as HTMLElement;
    const agyHandle = screen.getByRole('button', {
      name: /Reorder Antigravity/,
    });
    await fireEvent(agyText, pointerEvent('pointerdown', 80, 110));
    await fireEvent(window, pointerEvent('pointerup', 80, 110, 0));
    expect(document.activeElement).toBe(agyHandle);

    await fireEvent.keyDown(agyHandle, { key: 'ArrowUp', altKey: true });
    await waitFor(() =>
      expect(gateway.updateSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({
          selectedProviders: ['claude', 'antigravity', 'codex'],
        }),
      ),
    );
    await waitFor(() => expect(document.activeElement).toBe(agyHandle));

    await fireEvent.keyDown(agyHandle, { key: 'ArrowUp', altKey: true });
    await waitFor(() =>
      expect(gateway.updateSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({
          selectedProviders: ['antigravity', 'claude', 'codex'],
        }),
      ),
    );
    await waitFor(() => expect(document.activeElement).toBe(agyHandle));

    // Alt + ArrowLeft and Alt keyup are prevented to block WebView2 nav/menu traps.
    const leftEvent = new KeyboardEvent('keydown', {
      key: 'ArrowLeft',
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    agyHandle.dispatchEvent(leftEvent);
    expect(leftEvent.defaultPrevented).toBe(true);

    const altUp = new KeyboardEvent('keyup', {
      key: 'Alt',
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(altUp);
    expect(altUp.defaultPrevented).toBe(true);
  });

  it('saves the chosen Antigravity group and leaves the re-read to the native side', async () => {
    asPanel();
    const { gateway } = fixture({
      selectedProviders: ['claude', 'antigravity'],
      antigravityGroup: 'Gemini Models',
    });
    vi.mocked(gateway.getProviderStates).mockResolvedValue({
      claude: active('claude'),
      codex: active('codex'),
      antigravity: active('antigravity', 1, 5, 28),
    });
    renderApp(gateway);
    await openSettings();
    await showSettingsTab('Providers');
    expect(screen.getByText('Signed in with Google')).toBeTruthy();

    await fireEvent.click(screen.getByRole('button', { name: /Model group/ }));
    await fireEvent.click(screen.getByRole('button', { name: 'Other' }));

    await waitFor(() =>
      expect(gateway.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ antigravityGroup: 'Other' }),
      ),
    );
    // `update_settings` re-reads Antigravity itself (`antigravity_schedule`);
    // a renderer refresh on top would collect twice per change.
    expect(gateway.refreshProvider).not.toHaveBeenCalled();
  });

  it('applies rapid settings changes in request order', async () => {
    asPanel();
    const { gateway } = fixture();
    let activeWrites = 0;
    let peakWrites = 0;
    vi.mocked(gateway.updateSettings)
      .mockImplementationOnce(async (next) => {
        activeWrites += 1;
        peakWrites = Math.max(peakWrites, activeWrites);
        await new Promise((resolve) => setTimeout(resolve, 10));
        activeWrites -= 1;
        return next;
      })
      .mockImplementationOnce(async (next) => next);
    renderApp(gateway);
    await openSettings();
    await showSettingsTab('General');

    await fireEvent.click(
      screen.getByRole('switch', { name: 'Speech bubbles' }),
    );
    await showSettingsTab('Providers');
    await fireEvent.click(
      screen.getByRole('switch', { name: 'Include other providers' }),
    );

    await waitFor(() =>
      expect(gateway.updateSettings).toHaveBeenCalledTimes(2),
    );
    expect(peakWrites).toBe(1);
    expect(gateway.updateSettings).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        bubblesEnabled: false,
        secondaryNotificationsEnabled: true,
      }),
    );
  });

  it('rolls back a rejected write and saves later intent', async () => {
    asPanel();
    const { gateway } = fixture();
    vi.mocked(gateway.updateSettings)
      .mockRejectedValueOnce(new Error('/private/settings.json secret'))
      .mockImplementationOnce(async (next) => next);
    renderApp(gateway);
    await openSettings();
    await showSettingsTab('General');
    const wander = screen.getByRole('switch', { name: 'Let Bite wander' });

    await fireEvent.click(wander);
    expect(await screen.findByText('Settings could not be saved')).toBeTruthy();
    expect(screen.queryByText(/secret/)).toBeNull();
    await waitFor(() =>
      expect(wander.getAttribute('aria-checked')).toBe('true'),
    );

    await showSettingsTab('Providers');
    await fireEvent.click(
      screen.getByRole('switch', { name: 'Include other providers' }),
    );
    await waitFor(() =>
      expect(screen.queryByText('Settings could not be saved')).toBeNull(),
    );
  });

  it('keeps notification opt-in only with permission', async () => {
    asPanel();
    const granted = fixture({ notificationsEnabled: true });
    renderApp(granted.gateway);
    await openSettings();
    await showSettingsTab('Providers');
    expect(
      screen
        .getByRole('switch', { name: 'Notifications' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(granted.gateway.updateSettings).not.toHaveBeenCalled();
    cleanup();

    const denied = {
      ...notifications,
      permission: vi.fn(async () => 'denied' as const),
    };
    const startup = fixture({ notificationsEnabled: true });
    renderApp(startup.gateway, denied);
    expect(
      await screen.findByText('Notification permission denied'),
    ).toBeTruthy();
    expect(startup.gateway.updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ notificationsEnabled: false }),
    );
    cleanup();

    const live = fixture();
    renderApp(live.gateway, denied);
    await openSettings();
    await showSettingsTab('Providers');
    await fireEvent.click(
      screen.getByRole('switch', { name: 'Notifications' }),
    );
    expect(
      await screen.findByText('Notification permission denied'),
    ).toBeTruthy();
    await waitFor(() =>
      expect(
        screen
          .getByRole('switch', { name: 'Notifications' })
          .getAttribute('aria-checked'),
      ).toBe('false'),
    );
  });

  it('serializes notification sends without losing dedupe state', async () => {
    asPanel();
    const { gateway, emit } = fixture({ notificationsEnabled: true });
    vi.mocked(gateway.getProviderStates).mockResolvedValue({
      claude: active('claude', 1, 20, 30),
      codex: active('codex'),
      antigravity: noSnapshot('antigravity', 'not_installed'),
    });
    let activeSends = 0;
    let peakSends = 0;
    const serialized: NotificationAdapter = {
      ...notifications,
      send: vi.fn(async () => {
        activeSends += 1;
        peakSends = Math.max(peakSends, activeSends);
        await Promise.resolve();
        activeSends -= 1;
      }),
    };
    renderApp(gateway, serialized);
    await screen.findByLabelText('Claude usage');
    await waitFor(() =>
      expect(gateway.listenProviderStates).toHaveBeenCalled(),
    );

    emit(active('claude', 2, 91, 30));
    emit(active('claude', 3, 100, 30));

    await waitFor(() => expect(serialized.send).toHaveBeenCalledTimes(2));
    expect(peakSends).toBe(1);
  });

  it('keeps other-provider notifications to the selected providers', async () => {
    asPanel();
    const { gateway, emit } = fixture({
      notificationsEnabled: true,
      secondaryNotificationsEnabled: true,
      selectedProviders: ['claude', 'antigravity'],
    });
    vi.mocked(gateway.getProviderStates).mockResolvedValue({
      claude: active('claude', 1, 20, 30),
      codex: active('codex', 1, 20, 30),
      antigravity: active('antigravity', 1, 20, 30),
    });
    const adapter: NotificationAdapter = { ...notifications, send: vi.fn() };
    renderApp(gateway, adapter);
    await screen.findByLabelText('Claude usage');
    await waitFor(() =>
      expect(gateway.listenProviderStates).toHaveBeenCalled(),
    );

    // Codex is deselected, yet its actor still collects.
    emit(active('codex', 2, 95, 30));
    emit(active('antigravity', 2, 95, 30));

    await waitFor(() => expect(adapter.send).toHaveBeenCalledTimes(1));
    expect(adapter.send).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.stringContaining('Antigravity') }),
    );
  });

  it('disables Open at login and explains why when autostart is unavailable', async () => {
    asPanel();
    const { gateway } = fixture();
    vi.mocked(gateway.getPlatformCapabilities).mockResolvedValue({
      os: 'macos',
      always_on_top: { status: 'available' },
      fullscreen_detection: { status: 'unavailable', reason: 'n/a' },
      autostart: { status: 'unavailable', reason: 'Autostart is unavailable' },
      hide_show_hotkey: { status: 'available' },
    });
    renderApp(gateway);
    expect(await screen.findByText('Autostart is unavailable')).toBeTruthy();
    await openSettings();
    await showSettingsTab('General');
    expect(
      screen
        .getByRole('switch', { name: 'Open at login' })
        .getAttribute('aria-disabled'),
    ).toBe('true');
    expect(screen.getByText('Cmd Shift H')).toBeTruthy();
    await showSettingsTab('Providers');
    // The shortcut stays visible beside the caption; the handle repeats it.
    expect(document.querySelector('.shortcut')?.textContent).toMatch(
      /Drag, or\s*Click then\s*Option\s*\+\s*↑\s*↓\s*to reorder/,
    );
    expect(
      screen
        .getByRole('button', { name: /Reorder Claude/ })
        .getAttribute('title'),
    ).toBe('Drag or Option + ↑ ↓ to reorder');
  });

  it('installs an available update from the Version row and quits from the footer', async () => {
    asPanel();
    const { gateway, emitUpdate } = fixture();
    renderApp(gateway);
    await openSettings();
    await showSettingsTab('General');
    await waitFor(() => expect(gateway.listenUpdateState).toHaveBeenCalled());

    emitUpdate({
      currentVersion: '2.0.0',
      status: { status: 'available', version: '2.1.0', notes: null },
    });
    const updateButton = await screen.findByRole('button', {
      name: 'Update available — 2.1.0',
    });
    expect(updateButton.closest('.row')?.classList).toContain('version-update');
    await fireEvent.click(updateButton);
    expect(gateway.installUpdate).toHaveBeenCalledOnce();

    emitUpdate({
      currentVersion: '2.0.0',
      status: { status: 'downloading', received: 1, total: 4 },
    });
    expect(await screen.findByText('Downloading…')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: /Update available/ }),
    ).toBeNull();

    await fireEvent.click(
      screen.getByRole('button', { name: 'Quit CacheBite' }),
    );
    expect(gateway.quit).toHaveBeenCalledOnce();
  });
});
