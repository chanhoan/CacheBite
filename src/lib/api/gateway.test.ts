import { mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rendererFixtureGateway } from './fixtureGateway';
import { tauriGateway } from './gateway';

const windowMock = vi.hoisted(() => ({
  moved: undefined as
    | ((event: { payload: { x: number; y: number } }) => Promise<void>)
    | undefined,
  scaleFactor: vi.fn<() => Promise<number>>(),
  unlisten: vi.fn(),
}));

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    onMoved: vi.fn(
      async (
        listener: (event: {
          payload: { x: number; y: number };
        }) => Promise<void>,
      ) => {
        windowMock.moved = listener;
        return windowMock.unlisten;
      },
    ),
    scaleFactor: windowMock.scaleFactor,
    startDragging: vi.fn(),
  }),
}));

const settingsWire = {
  schema_version: 9,
  selected_providers: ['claude', 'antigravity'],
  selected_pet_id: 'pet',
  bubble_enabled: true,
  start_at_login: false,
  notification_enabled: false,
  secondary_notification_enabled: false,
  antigravity_group: 'Gemini 3 Pro',
  display_as: 'remaining',
  desktop_style: 'full',
  appearance: 'dark',
  bite_wander: false,
  minimal_mode: 'tray_only',
  tray_extra: 'ram',
  logical_position: { x: 1, y: 2 },
} as const;

describe('typed Tauri gateway', () => {
  beforeEach(() => {
    Object.assign(
      (
        window as unknown as Window & {
          __TAURI_INTERNALS__: {
            convertFileSrc(path: string, protocol: string): string;
          };
        }
      ).__TAURI_INTERNALS__,
      {
        convertFileSrc: vi.fn(() => 'asset://localhost/pets/pet/'),
      },
    );
    windowMock.moved = undefined;
    windowMock.scaleFactor.mockReset();
    windowMock.unlisten.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads cached host metrics without IPC arguments and keeps unavailable fields', async () => {
    const snapshot = {
      cpu: { used_percent: 0, level: 'normal' },
      ram: null,
      disk: null,
      volumes: null,
    };
    const invoked = vi.fn().mockReturnValue(snapshot);
    mockIPC((command, args) => invoked(command, args));

    expect(await tauriGateway.getHostMetrics()).toEqual(snapshot);
    expect(invoked).toHaveBeenCalledExactlyOnceWith('get_host_metrics', {});
  });

  it('returns fixture volume details only from the panel', async () => {
    const originalUrl = window.location.href;
    try {
      window.history.replaceState(null, '', '/');
      const overlay = await rendererFixtureGateway.getHostMetrics();
      expect(overlay.volumes).toBeNull();
      expect(overlay.cpu?.level).toBe('normal');
      expect(overlay.ram?.level).toBe('warning');
      expect(overlay.disk?.level).toBe('danger');

      window.history.replaceState(null, '', '?window=panel');
      const panel = await rendererFixtureGateway.getHostMetrics();
      expect(panel.cpu).toEqual(overlay.cpu);
      expect(panel.volumes).toEqual([
        {
          volume_number: 1,
          used_percent: 93.75,
          level: 'danger',
          total_bytes: 512e9,
          available_bytes: 32e9,
        },
        {
          volume_number: 2,
          used_percent: 38,
          level: 'normal',
          total_bytes: 1000e9,
          available_bytes: 620e9,
        },
      ]);
    } finally {
      window.history.replaceState(null, '', originalUrl);
    }
  });

  it('maps settings in both directions', async () => {
    const calls: Array<[string, unknown]> = [];
    mockIPC((command, args) => {
      calls.push([command, args]);
      if (command === 'get_settings') return settingsWire;
      if (command === 'update_settings')
        return (args as { settings: typeof settingsWire }).settings;
      throw new Error(command);
    });
    const loaded = await tauriGateway.getSettings();
    expect(loaded).toMatchObject({
      selectedProviders: ['claude', 'antigravity'],
      selectedPetId: 'pet',
      antigravityGroup: 'Gemini 3 Pro',
      displayAs: 'remaining',
      desktopStyle: 'full',
      appearance: 'dark',
      biteWander: false,
      minimalMode: 'tray_only',
      trayExtra: 'ram',
    });
    await tauriGateway.updateSettings({
      ...loaded,
      notificationsEnabled: true,
    });
    expect(calls[1]?.[1]).toMatchObject({
      settings: {
        notification_enabled: true,
        selected_pet_id: 'pet',
        selected_providers: ['claude', 'antigravity'],
        antigravity_group: 'Gemini 3 Pro',
        display_as: 'remaining',
        desktop_style: 'full',
        appearance: 'dark',
        bite_wander: false,
        minimal_mode: 'tray_only',
        tray_extra: 'ram',
      },
    });
    // The shortcut is a fixed native constant, so it must not ride along on
    // the settings wire in either direction.
    expect(loaded).not.toHaveProperty('hideShowHotkey');
    expect(calls[1]?.[1]).not.toHaveProperty('settings.hide_show_hotkey');
  });

  it('delegates narrow commands', async () => {
    const invoked = vi.fn();
    mockIPC((command, args) => {
      invoked(command, args);
      if (command === 'get_collector_mode')
        return { claude: 'fixture', codex: 'fixture' };
      if (command === 'get_provider_states') return { claude: {}, codex: {} };
      if (command === 'get_platform_capabilities')
        return {
          os: 'windows',
          always_on_top: { status: 'available' },
          fullscreen_detection: { status: 'available' },
          autostart: { status: 'available' },
          hide_show_hotkey: { status: 'available' },
        };
      if (command === 'get_pet_package')
        return {
          manifest: { id: 'pet' },
          asset_base_url: 'asset://localhost/pets/pet/',
        };
      return null;
    });
    expect(await tauriGateway.getCollectorMode()).toEqual({
      claude: 'fixture',
      codex: 'fixture',
    });
    await tauriGateway.getProviderStates();
    expect(await tauriGateway.getPlatformCapabilities()).toMatchObject({
      os: 'windows',
      autostart: { status: 'available' },
    });
    expect(await tauriGateway.getPetPackage()).toEqual({
      manifest: { id: 'pet' },
      assetBaseUrl: 'asset://localhost/pets/pet/',
    });
    await tauriGateway.refreshProvider('codex');
    await tauriGateway.togglePanel();
    await tauriGateway.hidePanel();
    await tauriGateway.quit();
    expect(invoked).toHaveBeenCalledWith('refresh_provider', {
      provider: 'codex',
    });
    expect(invoked).toHaveBeenCalledWith('toggle_panel', {});
    expect(invoked).toHaveBeenCalledWith('hide_panel', {});
    expect(invoked).toHaveBeenCalledWith('quit', {});
  });

  it('sends the overlay commands with their native argument names', async () => {
    const invoked = vi.fn();
    mockIPC((command, args) => {
      invoked(command, args);
      if (command === 'fit_overlay')
        return { horizontal: 'left', vertical: 'down' };
      return null;
    });
    const bite = { x: 0, y: 0, width: 52, height: 52 };

    await tauriGateway.openPanel();
    const placement = await tauriGateway.fitOverlay(
      { width: 262, height: 52 },
      bite,
    );
    await tauriGateway.updateTray({
      title: '19%',
      extra: '23%',
      tooltip: 'Claude weekly · 19% left',
      busy: false,
    });

    expect(invoked).toHaveBeenCalledWith('open_panel', {});
    expect(invoked).toHaveBeenCalledWith('fit_overlay', {
      width: 262,
      height: 52,
      bite,
      relayout: false,
    });
    expect(placement).toEqual({ horizontal: 'left', vertical: 'down' });
    expect(invoked).toHaveBeenCalledWith('update_tray', {
      title: '19%',
      extra: '23%',
      tooltip: 'Claude weekly · 19% left',
      busy: false,
    });
  });

  it('listens for refreshes another window started', async () => {
    mockIPC(() => null, { shouldMockEvents: true });
    const { emit } = await import('@tauri-apps/api/event');
    const next = vi.fn();
    const unlisten = await tauriGateway.listenProviderRefreshing(next);

    await emit('provider-refreshing', 'codex');

    expect(next).toHaveBeenCalledWith('codex');
    unlisten();
  });

  it('resizes the panel window to its measured content height', async () => {
    const invoked = vi.fn();
    mockIPC((command, args) => invoked(command, args));

    await tauriGateway.resizePanel(384);

    expect(invoked).toHaveBeenCalledOnce();
    expect(invoked).toHaveBeenCalledWith('resize_panel', { height: 384 });
  });

  it.each([0, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects invalid panel height %s without resizing the window',
    async (height) => {
      const invoked = vi.fn();
      mockIPC((command, args) => invoked(command, args));

      await expect(tauriGateway.resizePanel(height)).rejects.toThrow(
        'Panel height must be a positive finite number',
      );
      expect(invoked).not.toHaveBeenCalled();
    },
  );

  it('converts every move with its current scale factor and replaces the save timer', async () => {
    vi.useFakeTimers();
    const invoked = vi.fn();
    mockIPC((command, args) => invoked(command, args));
    windowMock.scaleFactor.mockResolvedValueOnce(2).mockResolvedValueOnce(4);
    const moved = vi.fn();

    const cleanup = await tauriGateway.listenPositionMoved(moved);
    await windowMock.moved?.({ payload: { x: 20, y: 40 } });
    await vi.advanceTimersByTimeAsync(200);
    await windowMock.moved?.({ payload: { x: 80, y: 120 } });

    expect(moved).toHaveBeenNthCalledWith(1, { x: 10, y: 20 });
    expect(moved).toHaveBeenNthCalledWith(2, { x: 20, y: 30 });
    await vi.advanceTimersByTimeAsync(249);
    expect(invoked).not.toHaveBeenCalledWith(
      'save_position',
      expect.anything(),
    );
    await vi.advanceTimersByTimeAsync(1);
    expect(invoked).toHaveBeenCalledTimes(1);
    expect(invoked).toHaveBeenCalledWith('save_position', {
      position: { x: 20, y: 30 },
    });
    cleanup();
  });

  it('saves only the moves the caller attributes to the user', async () => {
    vi.useFakeTimers();
    const invoked = vi.fn();
    mockIPC((command, args) => invoked(command, args));
    windowMock.scaleFactor.mockResolvedValue(1);
    const moved = vi.fn();
    let userMove = false;

    const cleanup = await tauriGateway.listenPositionMoved(
      moved,
      undefined,
      () => userMove,
    );
    // The Compact card grew upward and the window moved to hold Bite still.
    await windowMock.moved?.({ payload: { x: 5, y: 6 } });
    await vi.advanceTimersByTimeAsync(250);
    expect(moved).not.toHaveBeenCalled();
    expect(invoked).not.toHaveBeenCalled();

    userMove = true;
    await windowMock.moved?.({ payload: { x: 7, y: 8 } });
    await vi.advanceTimersByTimeAsync(250);
    expect(invoked).toHaveBeenCalledWith('save_position', {
      position: { x: 7, y: 8 },
    });
    cleanup();
  });

  it('discards an older move when its scale factor resolves after a newer move', async () => {
    vi.useFakeTimers();
    let resolveFirst!: (value: number) => void;
    windowMock.scaleFactor
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
      )
      .mockResolvedValueOnce(2);
    const invoked = vi.fn();
    mockIPC((command, args) => invoked(command, args));
    const moved = vi.fn();
    const cleanup = await tauriGateway.listenPositionMoved(moved);

    const first = windowMock.moved?.({ payload: { x: 100, y: 120 } });
    await windowMock.moved?.({ payload: { x: 40, y: 60 } });
    resolveFirst(10);
    await first;
    await vi.advanceTimersByTimeAsync(250);

    expect(moved).toHaveBeenCalledOnce();
    expect(moved).toHaveBeenCalledWith({ x: 20, y: 30 });
    expect(invoked).toHaveBeenCalledOnce();
    expect(invoked).toHaveBeenCalledWith('save_position', {
      position: { x: 20, y: 30 },
    });
    cleanup();
  });

  it.each([0, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects invalid scale factor %s without publishing or saving a position',
    async (scaleFactor) => {
      vi.useFakeTimers();
      const invoked = vi.fn();
      mockIPC((command, args) => invoked(command, args));
      windowMock.scaleFactor.mockResolvedValue(scaleFactor);
      const moved = vi.fn();
      const failure = vi.fn();
      const cleanup = await tauriGateway.listenPositionMoved(moved, failure);

      await windowMock.moved?.({ payload: { x: 12, y: 18 } });
      await vi.advanceTimersByTimeAsync(250);

      expect(moved).not.toHaveBeenCalled();
      expect(invoked).not.toHaveBeenCalled();
      expect(failure).toHaveBeenCalledOnce();
      expect(failure).toHaveBeenCalledWith('position_save_failed');
      cleanup();
    },
  );

  it.each([
    { x: Number.NaN, y: 18 },
    { x: 12, y: Number.POSITIVE_INFINITY },
  ])(
    'rejects invalid physical position $x,$y without publishing or saving it',
    async (payload) => {
      vi.useFakeTimers();
      const invoked = vi.fn();
      mockIPC((command, args) => invoked(command, args));
      windowMock.scaleFactor.mockResolvedValue(2);
      const moved = vi.fn();
      const failure = vi.fn();
      const cleanup = await tauriGateway.listenPositionMoved(moved, failure);

      await windowMock.moved?.({ payload });
      await vi.advanceTimersByTimeAsync(250);

      expect(moved).not.toHaveBeenCalled();
      expect(invoked).not.toHaveBeenCalled();
      expect(failure).toHaveBeenCalledOnce();
      expect(failure).toHaveBeenCalledWith('position_save_failed');
      cleanup();
    },
  );

  it('flushes the latest pending position and unlistens during cleanup', async () => {
    vi.useFakeTimers();
    const invoked = vi.fn();
    mockIPC((command, args) => invoked(command, args));
    windowMock.scaleFactor.mockResolvedValue(2);
    const cleanup = await tauriGateway.listenPositionMoved(vi.fn());

    await windowMock.moved?.({ payload: { x: 12, y: 18 } });
    cleanup();
    await vi.runAllTimersAsync();

    expect(invoked).toHaveBeenCalledTimes(1);
    expect(invoked).toHaveBeenCalledWith('save_position', {
      position: { x: 6, y: 9 },
    });
    expect(windowMock.unlisten).toHaveBeenCalledOnce();
  });

  it('reports a sanitized debounced position save failure', async () => {
    vi.useFakeTimers();
    mockIPC((command) => {
      if (command === 'save_position') throw new Error('write failed');
      return null;
    });
    windowMock.scaleFactor.mockResolvedValue(1);
    const failure = vi.fn();
    const cleanup = await tauriGateway.listenPositionMoved(vi.fn(), failure);

    await windowMock.moved?.({ payload: { x: 1, y: 2 } });
    await vi.advanceTimersByTimeAsync(250);

    expect(failure).toHaveBeenCalledOnce();
    expect(failure).toHaveBeenCalledWith('position_save_failed');
    cleanup();
  });

  it('reports a sanitized cleanup position save failure', async () => {
    vi.useFakeTimers();
    mockIPC((command) => {
      if (command === 'save_position') throw new Error('private raw details');
      return null;
    });
    windowMock.scaleFactor.mockResolvedValue(1);
    const failure = vi.fn();
    const cleanup = await tauriGateway.listenPositionMoved(vi.fn(), failure);

    await windowMock.moved?.({ payload: { x: 3, y: 4 } });
    cleanup();

    await vi.waitFor(() => expect(failure).toHaveBeenCalledOnce());
    expect(failure).toHaveBeenCalledWith('position_save_failed');
  });

  it('ignores a pending scale factor after idempotent cleanup', async () => {
    vi.useFakeTimers();
    let resolveScale!: (value: number) => void;
    windowMock.scaleFactor.mockReturnValue(
      new Promise((resolve) => {
        resolveScale = resolve;
      }),
    );
    const invoked = vi.fn();
    mockIPC((command, args) => invoked(command, args));
    const moved = vi.fn();
    const cleanup = await tauriGateway.listenPositionMoved(moved);

    const pendingMove = windowMock.moved?.({ payload: { x: 10, y: 20 } });
    cleanup();
    cleanup();
    resolveScale(2);
    await pendingMove;
    await vi.runAllTimersAsync();

    expect(moved).not.toHaveBeenCalled();
    expect(invoked).not.toHaveBeenCalled();
    expect(windowMock.unlisten).toHaveBeenCalledOnce();
  });
});
