import type {
  HostMetricsWire,
  HostReadingWire,
} from '../../src/lib/api/gateway';

const expectedMode = process.env.CACHEBITE_EXPECTED_COLLECTOR_MODE;
// Selects which deterministic answer `update::FixtureFeed` serves. Only
// meaningful in the fixture composition; the production smoke runs the real
// feed and must never assert a specific update status.
const expectedUpdate = process.env.CACHEBITE_E2E_UPDATE ?? 'none';

type ProviderStates = {
  claude: { unavailable_reason: string | null; snapshot: unknown | null };
  codex: { unavailable_reason: string | null; snapshot: unknown | null };
};

type ProviderId = 'claude' | 'codex' | 'antigravity';
type DesktopStyle = 'compact' | 'full' | 'minimal';

/** The settings wire as `get_settings` returns it; only what the spec reads is typed. */
type NativeSettings = Record<string, unknown> & {
  selected_providers: ProviderId[];
  desktop_style: DesktopStyle;
};

type NativeWindowState = {
  is_visible: boolean;
  label?: string;
};

type NativeWindowStates =
  | NativeWindowState[]
  | Record<string, NativeWindowState>;

type NativeUpdateState = {
  currentVersion: string;
  status: { status: string; version?: string; reason?: string };
};

type InvokeResult<T> =
  | { status: 'resolved'; value: T }
  | { status: 'rejected'; reason: string };

if (expectedMode !== 'fixture' && expectedMode !== 'production') {
  throw new Error(
    'CACHEBITE_EXPECTED_COLLECTOR_MODE must be fixture or production',
  );
}

describe(`CacheBite native ${expectedMode} composition smoke`, () => {
  let windowSwitchingInitialized = false;

  const switchToCacheBiteWindow = async (label: 'overlay' | 'panel') => {
    if (windowSwitchingInitialized) {
      await browser.switchToWindow(label);
    } else {
      await browser.tauri.switchWindow(label);
      windowSwitchingInitialized = true;
    }

    await browser.waitUntil(
      async () => {
        const main = $('main[aria-label="CacheBite"]');
        return (
          (await main.isExisting()) &&
          (await main.getAttribute('data-window-label')) === label
        );
      },
      { timeoutMsg: `CacheBite ${label} window was not found` },
    );
  };

  const invokeFromCurrentWindow = async <T = undefined>(
    command: string,
    args: Record<string, unknown> = {},
  ) =>
    browser.executeAsync(
      (
        requestedCommand: string,
        requestedArgs: Record<string, unknown>,
        done: (result: InvokeResult<T>) => void,
      ) => {
        const internals = (
          window as Window & {
            __TAURI_INTERNALS__: {
              invoke<T>(
                command: string,
                args: Record<string, unknown>,
              ): Promise<T>;
            };
          }
        ).__TAURI_INTERNALS__;
        void internals
          .invoke<T>(requestedCommand, requestedArgs)
          .then((value) => done({ status: 'resolved', value }))
          .catch((reason: unknown) =>
            done({ status: 'rejected', reason: String(reason) }),
          );
      },
      command,
      args,
    );

  const resolved = <T>(result: InvokeResult<T>, command: string): T => {
    if (result.status !== 'resolved')
      throw new Error(`${command} was rejected: ${result.reason}`);
    return result.value;
  };

  const getNativeWindowStates = async () => {
    const result =
      await invokeFromCurrentWindow<NativeWindowStates>('get_window_states');

    if (result.status !== 'resolved')
      throw new Error(`get_window_states was rejected: ${result.reason}`);

    return result.value;
  };

  const getNativeWindowState = async (label: 'overlay' | 'panel') => {
    const windowStates = await getNativeWindowStates();
    const states = Array.isArray(windowStates)
      ? windowStates
      : Object.entries(windowStates).map(([entryLabel, state]) => ({
          ...state,
          label: state.label ?? entryLabel,
        }));
    const nativeWindowState = states.find((state) => state.label === label);

    if (!nativeWindowState)
      throw new Error(`Native window state for ${label} was not found`);

    return nativeWindowState;
  };

  const waitForPanelVisibility = async (expectedVisible: boolean) => {
    await browser.waitUntil(
      async () =>
        (await getNativeWindowState('panel')).is_visible === expectedVisible,
      {
        timeout: 10_000,
        interval: 100,
        timeoutMsg: `Panel window was not ${
          expectedVisible ? 'visible' : 'hidden'
        }`,
      },
    );
  };

  const showPanelFromOverlayWindow = async () => {
    await switchToCacheBiteWindow('overlay');
    const showResult = await invokeFromCurrentWindow<'shown' | 'hidden'>(
      'toggle_panel',
    );

    if (showResult.status !== 'resolved')
      throw new Error(`toggle_panel was rejected: ${showResult.reason}`);

    expect(showResult.value).toBe('shown');
    await waitForPanelVisibility(true);
    await switchToCacheBiteWindow('panel');
  };

  const hidePanelFromPanelWindow = async () => {
    await switchToCacheBiteWindow('panel');
    const hideResult = await invokeFromCurrentWindow('hide_panel');

    if (hideResult.status !== 'resolved')
      throw new Error(`hide_panel was rejected: ${hideResult.reason}`);

    await waitForPanelVisibility(false);
  };

  beforeEach(async () => {
    await hidePanelFromPanelWindow();
    await switchToCacheBiteWindow('overlay');
  });

  afterEach(async () => {
    try {
      await hidePanelFromPanelWindow();
    } finally {
      await switchToCacheBiteWindow('overlay');
    }
  });

  const readSettings = async () =>
    resolved(
      await invokeFromCurrentWindow<NativeSettings>('get_settings'),
      'get_settings',
    );

  /** Saves `settings` from the panel and waits until the overlay applied it. */
  const saveSettings = async (settings: NativeSettings) => {
    await switchToCacheBiteWindow('panel');
    resolved(
      await invokeFromCurrentWindow('update_settings', { settings }),
      'update_settings',
    );
    await switchToCacheBiteWindow('overlay');
    await browser.waitUntil(
      async () =>
        (await $('.stage').getAttribute('data-style')) ===
        settings.desktop_style,
      {
        timeout: 10_000,
        interval: 100,
        timeoutMsg: `Overlay did not switch to ${settings.desktop_style}`,
      },
    );
  };

  /**
   * Runs `run` under patched settings and always restores the originals:
   * a style change resizes the overlay, and later tests' selectors assume
   * the Compact capsule.
   */
  const withSettings = async (
    patch: Partial<NativeSettings>,
    run: () => Promise<void>,
  ) => {
    await switchToCacheBiteWindow('panel');
    const original = await readSettings();
    try {
      await saveSettings({ ...original, ...patch });
      await run();
    } finally {
      await saveSettings(original);
    }
  };

  const expectForbidden = async (
    command: string,
    args: Record<string, unknown> = {},
  ) =>
    expect(await invokeFromCurrentWindow(command, args)).toEqual({
      status: 'rejected',
      reason: 'forbidden',
    });

  it('starts the overlay even though setup finishes after it loads', async () => {
    await switchToCacheBiteWindow('overlay');
    await $('.stage').waitForExist({ timeout: 15_000 });
    expect(await $('body').getText()).not.toContain(
      'CacheBite could not start',
    );
  });

  it('hydrates through registered IPC and reports the selected collectors', async () => {
    await showPanelFromOverlayWindow();
    const app = $('main[aria-label="CacheBite"]');
    await expect(app).toExist();
    for (const provider of ['claude', 'codex', 'antigravity']) {
      await expect(app).toHaveAttribute(
        `data-collector-mode-${provider}`,
        expectedMode,
      );
    }
    const bodyText = await $('body').getText();
    expect(bodyText).not.toContain('CacheBite is starting');
    expect(bodyText).not.toContain('CacheBite could not start');
    expect(bodyText).not.toContain('Pet package unavailable');
  });

  it('reads live host metrics and limits volume details to the panel', async () => {
    const getHostMetrics = async () =>
      resolved(
        await invokeFromCurrentWindow<HostMetricsWire>('get_host_metrics'),
        'get_host_metrics',
      );
    const assertReading = (reading: HostReadingWire | null) => {
      if (!reading) throw new Error('Host reading unavailable');
      expect(Object.keys(reading).sort()).toEqual(['level', 'used_percent']);
      expect(Number.isFinite(reading.used_percent)).toBe(true);
      expect(reading.used_percent).toBeGreaterThanOrEqual(0);
      expect(reading.used_percent).toBeLessThanOrEqual(100);
      expect(['normal', 'warning', 'danger']).toContain(reading.level);
    };
    await browser.waitUntil(
      async () => {
        const { cpu, ram, disk } = await getHostMetrics();
        return Boolean(cpu && ram && disk);
      },
      {
        timeout: 10_000,
        timeoutMsg: 'Host sampler did not report CPU, RAM, and disk',
      },
    );

    const overlay = await getHostMetrics();
    expect(Object.keys(overlay).sort()).toEqual([
      'cpu',
      'disk',
      'ram',
      'volumes',
    ]);
    assertReading(overlay.cpu);
    assertReading(overlay.ram);
    assertReading(overlay.disk);
    expect(overlay.volumes).toBeNull();

    await showPanelFromOverlayWindow();
    const panel = await getHostMetrics();
    expect(Object.keys(panel).sort()).toEqual(Object.keys(overlay).sort());
    assertReading(panel.cpu);
    assertReading(panel.ram);
    assertReading(panel.disk);
    if (!panel.volumes?.length)
      throw new Error('Panel volume list unavailable');
    for (const [
      index,
      { volume_number, total_bytes, available_bytes, ...reading },
    ] of panel.volumes.entries()) {
      expect(volume_number).toBe(index + 1);
      expect(Number.isFinite(total_bytes)).toBe(true);
      expect(total_bytes).toBeGreaterThan(0);
      expect(available_bytes).toBeGreaterThanOrEqual(0);
      expect(available_bytes).toBeLessThanOrEqual(total_bytes);
      assertReading(reading);
    }
    expect(panel.disk?.used_percent).toBe(
      Math.max(...panel.volumes.map((volume) => volume.used_percent)),
    );
  });

  it('toggles the panel from the pet and returns to the state it started in', async () => {
    await switchToCacheBiteWindow('overlay');

    await waitForPanelVisibility(false);

    const toggleAndWaitForVisibility = async (expectedVisible: boolean) => {
      const value = resolved(
        await invokeFromCurrentWindow<'shown' | 'hidden'>('toggle_panel'),
        'toggle_panel',
      );
      expect(value).toBe(expectedVisible ? 'shown' : 'hidden');
      await waitForPanelVisibility(expectedVisible);
      return value;
    };

    const toggleResults = [
      await toggleAndWaitForVisibility(true),
      await toggleAndWaitForVisibility(false),
      await toggleAndWaitForVisibility(true),
      await toggleAndWaitForVisibility(false),
    ];

    expect(toggleResults).toEqual(['shown', 'hidden', 'shown', 'hidden']);
    await waitForPanelVisibility(false);
  });

  it('opens the panel from a single click without ever closing it', async () => {
    await switchToCacheBiteWindow('overlay');
    await waitForPanelVisibility(false);
    for (let press = 0; press < 2; press += 1) {
      resolved(await invokeFromCurrentWindow('open_panel'), 'open_panel');
      await waitForPanelVisibility(true);
    }
  });

  it('keeps the overlay gestures out of the panel', async () => {
    await showPanelFromOverlayWindow();
    await expect($('.popover')).toExist();

    // The panel dismisses itself with `hide_panel`; the toggle is the pet's.
    // The context menu is likewise the pet's gesture. Only the forbidden
    // direction is exercised: invoking it from the overlay would pop a real
    // native menu and park the run inside its modal loop.
    // Valid arguments, so the allowlist (not argument parsing) rejects them.
    await expectForbidden('toggle_panel');
    await expectForbidden('show_pet_menu');
    await expectForbidden('open_panel');
    await expectForbidden('fit_overlay', {
      width: 354,
      height: 52,
      bite: { x: 0, y: 0, width: 52, height: 52 },
    });
    await expectForbidden('update_tray', {
      title: '19%',
      extra: '',
      tooltip: 'CacheBite',
      busy: false,
    });
  });

  it('keeps the panel commands out of the overlay', async () => {
    await showPanelFromOverlayWindow();
    const settings = await readSettings();
    await switchToCacheBiteWindow('overlay');
    await expectForbidden('get_update_state');
    await expectForbidden('check_for_update');
    await expectForbidden('install_update');
    await expectForbidden('refresh_provider', { provider: 'claude' });
    await expectForbidden('update_settings', { settings });
  });

  it('no longer registers the retired history command', async () => {
    for (const label of ['overlay', 'panel'] as const) {
      if (label === 'panel') await showPanelFromOverlayWindow();
      expect((await invokeFromCurrentWindow('get_history')).status).toBe(
        'rejected',
      );
    }
  });

  it('rejects an invalid overlay size and tray text', async () => {
    await switchToCacheBiteWindow('overlay');
    expect(
      await invokeFromCurrentWindow('fit_overlay', {
        width: 0,
        height: 52,
        bite: { x: 0, y: 0, width: 52, height: 52 },
      }),
    ).toEqual({ status: 'rejected', reason: 'invalid_overlay_size' });
    // Only the failing path: a valid call would rewrite the real tray.
    expect(
      await invokeFromCurrentWindow('update_tray', {
        title: '123456789',
        extra: '',
        tooltip: '',
        busy: false,
      }),
    ).toEqual({ status: 'rejected', reason: 'invalid_tray_text' });
  });

  if (expectedMode === 'fixture') {
    // Every fixture collector answers `CredentialsMissing`, so each selected
    // provider renders as a sign-in row instead of hiding like a missing CLI.
    const ALL: ProviderId[] = ['claude', 'codex', 'antigravity'];
    const NAMES = ['Claude', 'Codex', 'Antigravity'];
    const SHELF_WIDTH = [220, 240, 360];

    const waitForCapsule = async (title: string) => {
      let seen = '';
      await browser
        .waitUntil(
          async () => {
            seen = await browser.execute(
              () => document.querySelector('.capsule')?.textContent ?? '(none)',
            );
            return seen.includes(title);
          },
          {
            timeout: 15_000,
            timeoutMsg: `Capsule never read "${title}"`,
          },
        )
        .catch((error: unknown) => {
          throw new Error(`Capsule read "${seen}", wanted "${title}"`, {
            cause: error,
          });
        });
    };

    for (const count of [1, 2, 3]) {
      it(`shows all ${count} selected providers in the capsule and the popover`, async () => {
        await withSettings(
          { selected_providers: ALL.slice(0, count), desktop_style: 'compact' },
          async () => {
            await waitForCapsule('Claude · Sign in needed');
            await expect($('.capsule')).toHaveText(
              expect.stringContaining('Open for details'),
            );
            expect(await $$('.capsule .dots .dot').length).toBe(
              count > 1 ? count : 0,
            );

            await showPanelFromOverlayWindow();
            await browser.waitUntil(
              async () =>
                (await $$('section[aria-label$=" usage"]').length) === count,
              { timeoutMsg: `Popover did not show ${count} tiles` },
            );
            for (const name of NAMES.slice(0, count)) {
              await expect($(`section[aria-label="${name} usage"]`)).toHaveText(
                expect.stringContaining(`Sign in to the ${name} CLI`),
              );
            }
            await hidePanelFromPanelWindow();
          },
        );
      });
    }

    it('sizes the overlay for the Full and Minimal styles', async () => {
      const width = (selector: string) =>
        browser.execute(
          (css) =>
            document.querySelector<HTMLElement>(css)?.getBoundingClientRect()
              .width ?? 0,
          selector,
        );
      await withSettings(
        { selected_providers: ALL, desktop_style: 'full' },
        async () => {
          await $('.shelf').waitForExist();
          // WebView2 and WebKitGTK may round differently from Chrome.
          expect(
            Math.abs((await width('.shelf')) - SHELF_WIDTH[2]),
          ).toBeLessThanOrEqual(1);
        },
      );
      await withSettings({ desktop_style: 'minimal' }, async () => {
        await $('.ambient').waitForExist();
        const size = await browser.execute(() => {
          const rect = document
            .querySelector<HTMLElement>('.ambient')
            ?.getBoundingClientRect();
          return { width: rect?.width ?? 0, height: rect?.height ?? 0 };
        });
        expect(Math.abs(size.width - 240)).toBeLessThanOrEqual(1);
        expect(Math.abs(size.height - 120)).toBeLessThanOrEqual(1);
        // `fit_overlay` grew the native window to hold the glow.
        await browser.waitUntil(
          async () => (await browser.execute(() => window.innerWidth)) >= 240,
          { timeoutMsg: 'Overlay window was not fitted to the Minimal glow' },
        );
      });
    });

    for (const style of ['full', 'compact', 'minimal'] as const) {
      it(`keeps a height-clamped panel in place on Windows in ${style} style`, async function () {
        if (process.platform !== 'win32') this.skip();

        await withSettings(
          { desktop_style: style, bite_wander: false },
          async () => {
            await showPanelFromOverlayWindow();
            await $('.popover').waitForExist();
            const naturalHeight = await browser.execute(() =>
              Math.ceil(
                document.querySelector('.content')!.getBoundingClientRect()
                  .height,
              ),
            );
            const tallHeight = await browser.execute(
              () => screen.availHeight * 2,
            );
            const resize = async (height: number) =>
              resolved(
                await invokeFromCurrentWindow('resize_panel', { height }),
                'resize_panel',
              );

            try {
              await resize(tallHeight);
              const initial = await browser.getWindowRect();
              for (let cycle = 0; cycle < 3; cycle += 1) {
                await $('button[aria-label="Close"]').click();
                await waitForPanelVisibility(false);
                await showPanelFromOverlayWindow();
                expect(await browser.getWindowRect()).toEqual(initial);
              }
            } finally {
              await resize(naturalHeight);
              await hidePanelFromPanelWindow();
            }
          },
        );
      });
    }

    const readUpdateState = async () =>
      resolved(
        await invokeFromCurrentWindow<NativeUpdateState>('get_update_state'),
        'get_update_state',
      );

    const settleUpdateStatus = async (expected: string) => {
      let seen = '';
      await browser.waitUntil(
        async () => {
          seen = (await readUpdateState()).status.status;
          return seen === expected;
        },
        {
          timeout: 15_000,
          interval: 200,
          timeoutMsg: () =>
            `update status settled on ${seen}, wanted ${expected}`,
        },
      );
    };

    // The Version row lives on the General tab.
    const openSettings = async () => {
      await $('button=Settings').click();
      await expect($('.settings')).toExist();
      await $('button=General').click();
    };

    it('reports the running version through the panel', async () => {
      await showPanelFromOverlayWindow();
      // The bundle version is the updater's `current_version`; an empty one
      // would make every comparison meaningless.
      expect((await readUpdateState()).currentVersion).not.toBe('');
    });

    if (expectedUpdate === 'available') {
      it('offers the available update from the Settings version row', async () => {
        await showPanelFromOverlayWindow();
        // Revealing the panel is itself a check trigger, so the state settles
        // without any manual action.
        await settleUpdateStatus('available');
        await openSettings();
        const install = $('button.update');
        await expect(install).toHaveText(
          expect.stringContaining('Update available — '),
        );
        await expect(install).toBeEnabled();
      });

      it('spends only one check when the panel is reopened inside the floor', async () => {
        await showPanelFromOverlayWindow();
        await settleUpdateStatus('available');

        const first = resolved(
          await invokeFromCurrentWindow<number>('get_update_probe_count'),
          'get_update_probe_count',
        );

        await hidePanelFromPanelWindow();
        await showPanelFromOverlayWindow();
        await settleUpdateStatus('available');

        const second = resolved(
          await invokeFromCurrentWindow<number>('get_update_probe_count'),
          'get_update_probe_count',
        );

        // The second reveal falls inside PANEL_OPEN_CHECK_FLOOR (15 minutes).
        expect(second).toBe(first);
      });
    }

    if (expectedUpdate === 'failed') {
      it('reports a recoverable failure without blocking the popover', async () => {
        await showPanelFromOverlayWindow();
        await settleUpdateStatus('failed');

        // Usage collection is untouched by a failed update check.
        await $('button=Refresh now').click();
        await expect($('.popover')).toExist();
        await openSettings();
        await expect($('.settings')).toHaveText(
          expect.stringContaining('Update failed'),
        );
        await expect($('button.update')).not.toExist();
      });
    }

    if (expectedUpdate === 'none') {
      it('reports up to date in the Settings version row', async () => {
        await showPanelFromOverlayWindow();
        await settleUpdateStatus('up_to_date');
        await openSettings();
        await expect($('.settings')).toHaveText(
          expect.stringContaining('Up to date'),
        );
        await expect($('button.update')).not.toExist();
      });
    }
  }

  if (expectedMode === 'production') {
    it('shows credential-free production provider states after panel hydration', async () => {
      await showPanelFromOverlayWindow();

      // The default selection is Claude alone; with no credentials it asks
      // for a sign-in instead of showing numbers.
      const claudeTile = $('section[aria-label="Claude usage"]');
      await expect(claudeTile).toHaveText(
        expect.stringContaining('Sign in to the Claude CLI'),
      );
      await expect(claudeTile).toHaveText(
        expect.stringContaining('claude login'),
      );
      expect(await $$('section[aria-label$=" usage"]').length).toBe(1);
      const popoverText = await $('.popover').getText();
      expect(popoverText).not.toMatch(/oauth_api|cli_rpc|cached/);

      let providerStates: InvokeResult<ProviderStates> | undefined;
      try {
        await browser.waitUntil(
          async () => {
            providerStates = await invokeFromCurrentWindow<ProviderStates>(
              'get_provider_states',
            );
            return (
              providerStates.status === 'resolved' &&
              providerStates.value.claude.unavailable_reason ===
                'not_signed_in' &&
              providerStates.value.codex.unavailable_reason ===
                'not_installed' &&
              providerStates.value.claude.snapshot === null &&
              providerStates.value.codex.snapshot === null
            );
          },
          {
            timeout: 15_000,
            interval: 250,
            timeoutMsg:
              'Provider collectors did not publish unavailable states',
          },
        );
      } catch (error) {
        throw new Error(
          `Provider states were not ready: ${JSON.stringify(providerStates)}`,
          { cause: error },
        );
      }
      if (!providerStates || providerStates.status !== 'resolved')
        throw new Error('Provider states were not available from the panel');
      expect(providerStates.value.claude.unavailable_reason).toBe(
        'not_signed_in',
      );
      expect(providerStates.value.codex.unavailable_reason).toBe(
        'not_installed',
      );
      expect(providerStates.value.claude.snapshot).toBeNull();
      expect(providerStates.value.codex.snapshot).toBeNull();
    });

    it('persists the desktop style chosen in Settings', async () => {
      await showPanelFromOverlayWindow();
      await $('button=Settings').click();
      try {
        await $('button=Full').click();
        await browser.waitUntil(
          async () => (await readSettings()).desktop_style === 'full',
          { timeout: 10_000, timeoutMsg: 'Full style was not persisted' },
        );
        await expect($('body')).not.toHaveText(
          expect.stringContaining('Settings could not be saved'),
        );
      } finally {
        await $('button=Compact').click();
        await browser.waitUntil(
          async () => (await readSettings()).desktop_style === 'compact',
          { timeout: 10_000, timeoutMsg: 'Compact style was not restored' },
        );
      }
    });
  }
});
