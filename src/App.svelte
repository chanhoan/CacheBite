<script lang="ts">
  import { get } from 'svelte/store';
  import { onMount } from 'svelte';
  import BiteSprite from './lib/components/BiteSprite.svelte';
  import OverlayStage from './lib/components/OverlayStage.svelte';
  import Popover from './lib/components/Popover.svelte';
  import SettingsView from './lib/components/SettingsView.svelte';
  import SpeechBubble from './lib/components/SpeechBubble.svelte';
  import {
    tauriGateway,
    type AppGateway,
    type AppSettings,
    type CollectorModeDiagnostic,
    type HostMetricsWire,
    type OverlayPlacement,
    type PlatformCapabilities,
    type ProviderBackendStateWire,
    type UpdateStateWire,
  } from './lib/api/gateway';
  import { rendererFixtureGateway } from './lib/api/fixtureGateway';
  import { fromProviderUiSnapshotWire } from './lib/api/providerSnapshot';
  import { nativeNotificationAdapter } from './lib/api/notificationAdapter';
  import { validatePetManifest, type PetManifest } from './lib/assets/manifest';
  import type { Provider, UnavailableReason } from './lib/contracts/domain';
  import {
    configureNotifications,
    createNotificationPolicy,
    handleNotificationEvent,
    type NotificationAdapter,
    type NotificationDiagnostic,
    type NotificationPolicyState,
  } from './lib/interaction/notificationPolicy';
  import { createInteractionStore } from './lib/stores/interaction';
  import { createProvidersStore } from './lib/stores/providers';
  import TrayReveal from './lib/components/TrayReveal.svelte';
  import { hostItems, trayExtraText, volumeRows } from './lib/state/hostModel';
  import { hideShowHotkeyLabel } from './lib/state/presentation';
  import { applyAppearance } from './lib/state/theme';
  import { updateViewModel } from './lib/state/updatePresentation';
  import {
    ambientCopy,
    biteMood,
    buildRows,
    popoverCopy,
    providerHint,
    providerStatus,
    trayStatus,
    type ProviderInput,
    type ResetMoment,
  } from './lib/state/usageModel';

  const query = new URLSearchParams(window.location.search);
  const rendererFixtureEnabled =
    import.meta.env.DEV &&
    (window.location.hostname === '127.0.0.1' ||
      window.location.hostname === 'localhost') &&
    query.get('fixture') === 'e2e';
  const defaultGateway = rendererFixtureEnabled
    ? rendererFixtureGateway
    : tauriGateway;
  let {
    gateway = defaultGateway,
    notificationAdapter = nativeNotificationAdapter,
  }: { gateway?: AppGateway; notificationAdapter?: NotificationAdapter } =
    $props();
  const windowLabel = query.get('window') ?? 'overlay';
  const ORDER: readonly Provider[] = ['claude', 'codex', 'antigravity'];

  const providersStore = createProvidersStore(
    (provider) => void gateway.refreshProvider(provider),
  );
  const interactionStore = createInteractionStore();
  let startupState = $state<'loading' | 'error' | 'ready'>('loading');
  let collectorMode = $state<CollectorModeDiagnostic | null>(null);
  let appSettings = $state<AppSettings>({
    schemaVersion: 9,
    // Must match the Rust defaults (`store/settings.rs`).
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
  });
  // The first selection is the main limit for notifications and bubbles.
  // A function rather than `$derived`: `consume` reads it from event callbacks.
  const primaryProvider = () => appSettings.selectedProviders[0];
  /** The engine folds `no_quota` into `unavailable`; the UI tells them apart. */
  let unavailableReasons = $state<Record<Provider, UnavailableReason | null>>({
    claude: null,
    codex: null,
    antigravity: null,
  });
  let resetSignal = $state<{ moment: ResetMoment; key: number } | null>(null);
  let showSettings = $state(false);
  let overlayPlacement = $state<OverlayPlacement>({
    horizontal: 'right',
    vertical: 'up',
  });
  let updateState = $state<UpdateStateWire | null>(null);
  let hostMetrics = $state<HostMetricsWire | null>(null);
  let petPackage = $state<{
    manifest: PetManifest;
    assetBaseUrl: string;
  } | null>(null);
  let petPackageError = $state(false);
  let platformCapabilities = $state<PlatformCapabilities | null>(null);
  let notificationState = $state<NotificationPolicyState>(
    createNotificationPolicy(),
  );
  let notificationDiagnostic = $state<NotificationDiagnostic>({
    status: 'available',
  });
  /**
   * The rendered content, never capped by the window. Measuring the window's
   * own height instead fed a short window back as the next panel height, so a
   * panel that was ever small (hidden, or mid-DPI change) stayed small.
   */
  let panelContent = $state<HTMLElement | null>(null);
  // `Date.now()` is not a reactive dependency; this ticker drives the
  // fresh→stale transitions and the "updated … ago" labels.
  const CLOCK_TICK_MS = 60_000;
  const motionQuery =
    typeof globalThis.matchMedia === 'function'
      ? globalThis.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  let reducedMotion = $state(motionQuery?.matches ?? false);
  motionQuery?.addEventListener?.('change', (event) => {
    reducedMotion = event.matches;
  });
  /**
   * The config windows load while native setup is still building collectors,
   * and the state their first reads need is managed only at its end. A
   * rejected startup read is retried this many times before the error shows.
   */
  const STARTUP_RETRIES = 10;
  const STARTUP_RETRY_MS = 300;
  /** Window moves this soon after a drag still belong to it. */
  const DRAG_SETTLE_MS = 1_000;
  let dragEndedAt = Number.NEGATIVE_INFINITY;
  /** The native sampler refreshes CPU/RAM every 2 s (disks every 30 s). */
  const HOST_POLL_MS = 2_000;
  let nowMs = $state(Date.now());
  let settingsSaveFailed = $state(false);
  let positionSaveFailed = $state(false);
  let notificationQueue: Promise<void> = Promise.resolve();
  let settingsQueue: Promise<void> = Promise.resolve();
  let unlisten: (() => void) | undefined;
  let unlistenPosition: (() => void) | undefined;
  let unlistenSettings: (() => void) | undefined;
  let unlistenUpdate: (() => void) | undefined;
  let unlistenRefreshing: (() => void) | undefined;
  let unlistenTrayOpened: (() => void) | undefined;
  /** Bumped when the tray opens the popover: the overlay greets, the panel reveals. */
  let trayOpenedKey = $state(0);
  let unlistenPanelOpened: (() => void) | undefined;
  let unlistenPanelClosing: (() => void) | undefined;
  /** Bumped on every popover open; replays the open animation. */
  let panelOpenKey = $state(0);
  /** Which way the popover opened from its anchor (Bite, tray or island). */
  let panelOpened = $state<OverlayPlacement | null>(null);
  /** The popover is folding back into its anchor before the window hides. */
  let panelClosing = $state(false);
  /** The style Settings was opened with; `‹ Back` reopens elsewhere if it changed. */
  let settingsOpenedWith = '';
  const styleSignature = () =>
    `${appSettings.desktopStyle}/${appSettings.minimalMode}`;
  let mounted = false;
  let startupAttempt = 0;
  let resetCount = 0;

  const serializeNotification = (
    transition: (
      current: NotificationPolicyState,
    ) => Promise<NotificationPolicyState>,
  ): Promise<NotificationPolicyState> => {
    let result!: NotificationPolicyState;
    const operation = notificationQueue
      .catch(() => undefined)
      .then(async () => {
        result = await transition(notificationState);
        notificationState = result;
        notificationDiagnostic = result.diagnostic;
      });
    notificationQueue = operation.catch(() => undefined);
    return operation.then(() => result);
  };

  const statusUpdate = (wire: ProviderBackendStateWire) => {
    // Expiry outranks every other branch: an expired snapshot is not a reset
    // candidate, and its payload must not be applied as if it were current.
    if (wire.expired)
      return providersStore.applyExpiry(
        wire.provider,
        wire.revision,
        wire.unavailable_reason,
        wire.failure_class,
      );
    if (
      wire.unavailable_reason === 'no_quota' ||
      (wire.unavailable_reason === 'not_installed' &&
        !wire.snapshot &&
        !wire.reset_pending)
    )
      return providersStore.applyStatus(wire.provider, {
        kind: 'cli_missing',
        revision: wire.revision,
      });
    if (wire.reset_pending) {
      if (wire.snapshot)
        providersStore.apply(
          fromProviderUiSnapshotWire({
            ...wire.snapshot,
            failure_class: wire.failure_class,
            unavailable_reason: wire.unavailable_reason,
          }),
          Date.now(),
        );
      return providersStore.markResetPending(wire.provider, wire.revision);
    }
    if (wire.snapshot) {
      return providersStore.apply(
        fromProviderUiSnapshotWire({
          ...wire.snapshot,
          failure_class: wire.failure_class,
          unavailable_reason: wire.unavailable_reason,
        }),
        Date.now(),
      );
    }
    if (wire.unavailable_reason === 'not_signed_in')
      return providersStore.applyStatus(wire.provider, {
        kind: 'credentials_missing',
        revision: wire.revision,
      });
    return providersStore.applyStatus(wire.provider, {
      kind: 'fetch_failed',
      revision: wire.revision,
      failureClass: wire.failure_class ?? 'internal',
    });
  };

  const consume = (wire: ProviderBackendStateWire) => {
    unavailableReasons = {
      ...unavailableReasons,
      [wire.provider]: wire.unavailable_reason,
    };
    const events = statusUpdate(wire);
    for (const event of events) {
      if (
        event.kind === 'window_reset' &&
        appSettings.selectedProviders.includes(event.provider)
      )
        resetSignal = {
          moment: { provider: event.provider, window: event.window },
          key: ++resetCount,
        };
      interactionStore.handleBubble(event, {
        primary: primaryProvider(),
        enabled: appSettings.bubblesEnabled,
        dragging: get(interactionStore).dragging,
        fullscreen: get(interactionStore).fullscreen,
        nowMs: Date.now(),
      });
      void serializeNotification((current) =>
        handleNotificationEvent(
          current,
          event,
          primaryProvider(),
          notificationAdapter,
          // "Include other providers" means the other *selected* ones; the
          // Claude and Codex actors keep collecting when deselected.
          appSettings.secondaryNotificationsEnabled &&
            appSettings.selectedProviders.includes(event.provider),
        ),
      );
    }
  };

  const callCleanup = (cleanup: (() => void) | undefined) => {
    try {
      cleanup?.();
    } catch {
      // Native listener cleanup is best-effort and must not block recovery.
    }
  };

  const cleanupListeners = () => {
    const cleanups = [
      unlisten,
      unlistenPosition,
      unlistenSettings,
      unlistenUpdate,
      unlistenRefreshing,
      unlistenTrayOpened,
      unlistenPanelOpened,
      unlistenPanelClosing,
    ];
    unlistenRefreshing = undefined;
    unlistenTrayOpened = undefined;
    unlistenPanelOpened = undefined;
    unlistenPanelClosing = undefined;
    unlisten = undefined;
    unlistenPosition = undefined;
    unlistenSettings = undefined;
    unlistenUpdate = undefined;
    cleanups.forEach(callCleanup);
  };

  const loadPetPackage = async () => {
    const loaded = await gateway.getPetPackage().catch(() => null);
    if (!loaded) {
      petPackageError = true;
      return;
    }
    try {
      petPackage = {
        manifest: validatePetManifest(loaded.manifest),
        assetBaseUrl: loaded.assetBaseUrl,
      };
      petPackageError = false;
    } catch {
      petPackageError = true;
    }
  };

  const stale = (attempt: number) => !mounted || attempt !== startupAttempt;

  const registerListeners = async (attempt: number) => {
    try {
      const providerUnlisten = await gateway.listenProviderStates((state) =>
        consume(state),
      );
      if (stale(attempt)) return callCleanup(providerUnlisten);
      unlisten = providerUnlisten;
      const settingsUnlisten = await gateway.listenSettings((settings) => {
        appSettings = settings;
      });
      if (stale(attempt)) return callCleanup(settingsUnlisten);
      unlistenSettings = settingsUnlisten;
      const trayOpenedUnlisten = await gateway.listenTrayOpened(() => {
        trayOpenedKey += 1;
      });
      if (stale(attempt)) return callCleanup(trayOpenedUnlisten);
      unlistenTrayOpened = trayOpenedUnlisten;
      if (windowLabel === 'panel') {
        const openedUnlisten = await gateway.listenPanelOpened((opened) => {
          panelOpened = opened;
          panelClosing = false;
          panelOpenKey += 1;
        });
        if (stale(attempt)) return callCleanup(openedUnlisten);
        unlistenPanelOpened = openedUnlisten;
        const closingUnlisten = await gateway.listenPanelClosing(() => {
          panelClosing = true;
        });
        if (stale(attempt)) return callCleanup(closingUnlisten);
        unlistenPanelClosing = closingUnlisten;
      }
      if (windowLabel === 'panel') {
        // `update-state` is rendered by the panel only, and the update
        // commands are authorized for the panel alone.
        const updateUnlisten = await gateway.listenUpdateState((state) => {
          updateState = state;
        });
        if (stale(attempt)) return callCleanup(updateUnlisten);
        unlistenUpdate = updateUnlisten;
      }
      if (windowLabel !== 'overlay') return;
      // The popover starts refreshes; the overlay only hears about them.
      const refreshingUnlisten = await gateway.listenProviderRefreshing(
        (provider) => providersStore.markRefreshing(provider),
      );
      if (stale(attempt)) return callCleanup(refreshingUnlisten);
      unlistenRefreshing = refreshingUnlisten;
      const positionUnlisten = await gateway.listenPositionMoved(
        (position) => {
          appSettings = { ...appSettings, logicalPosition: position };
        },
        () => {
          positionSaveFailed = true;
        },
        // ponytail: a grace period after the drag ends catches the OS's late
        // move events; a drag-end event from the OS would be exact.
        () =>
          get(interactionStore).dragging ||
          Date.now() - dragEndedAt < DRAG_SETTLE_MS,
      );
      if (stale(attempt)) return callCleanup(positionUnlisten);
      unlistenPosition = positionUnlisten;
    } catch {
      if (!stale(attempt)) cleanupListeners();
    }
  };

  const start = async (retriesLeft = STARTUP_RETRIES) => {
    const attempt = ++startupAttempt;
    cleanupListeners();
    startupState = 'loading';
    try {
      const [states, settings, selectedCollectorMode] = await Promise.all([
        gateway.getProviderStates(),
        gateway.getSettings().catch(() => appSettings),
        gateway.getCollectorMode(),
      ]);
      if (stale(attempt)) return;
      appSettings = settings;
      collectorMode = selectedCollectorMode;
      if (windowLabel === 'panel') {
        const reconciled = await serializeNotification((current) =>
          configureNotifications(
            current,
            appSettings.notificationsEnabled,
            notificationAdapter,
          ),
        );
        if (
          appSettings.notificationsEnabled &&
          (reconciled.permission !== 'granted' ||
            reconciled.diagnostic.status !== 'available')
        ) {
          appSettings = await gateway.updateSettings({
            ...appSettings,
            notificationsEnabled: false,
          });
        }
      }
      const [, loadedCapabilities, loadedUpdateState] = await Promise.all([
        loadPetPackage(),
        gateway.getPlatformCapabilities().catch(() => null),
        // Seeded rather than waited on: a check that has not run yet reports
        // `idle`, which never blocks startup.
        windowLabel === 'panel'
          ? gateway.getUpdateState().catch(() => null)
          : Promise.resolve(null),
      ]);
      if (stale(attempt)) return;
      platformCapabilities = loadedCapabilities;
      updateState = loadedUpdateState;
      for (const provider of ORDER) consume(states[provider]);
      startupState = 'ready';
      void registerListeners(attempt);
    } catch {
      if (stale(attempt)) return;
      cleanupListeners();
      if (retriesLeft > 0) {
        window.setTimeout(() => {
          if (!stale(attempt)) void start(retriesLeft - 1);
        }, STARTUP_RETRY_MS);
        return;
      }
      startupState = 'error';
    }
  };

  onMount(() => {
    mounted = true;
    void start();
    return () => {
      mounted = false;
      startupAttempt += 1;
      cleanupListeners();
    };
  });

  $effect(() => {
    const ticker = window.setInterval(() => {
      nowMs = Date.now();
    }, CLOCK_TICK_MS);
    return () => window.clearInterval(ticker);
  });

  $effect(() => {
    if (startupState !== 'ready') return;
    const poll = () =>
      void gateway
        .getHostMetrics()
        .then((metrics) => {
          hostMetrics = metrics;
        })
        .catch(() => undefined);
    poll();
    const timer = window.setInterval(poll, HOST_POLL_MS);
    return () => window.clearInterval(timer);
  });

  $effect(() => {
    applyAppearance(document.documentElement, appSettings.appearance);
  });

  // The native panel frame follows the rendered content height.
  $effect(() => {
    if (
      windowLabel !== 'panel' ||
      !panelContent ||
      typeof ResizeObserver === 'undefined'
    ) {
      return;
    }
    let lastHeight = 0;
    const resize = () => {
      const height = Math.ceil(
        panelContent?.getBoundingClientRect().height ?? 0,
      );
      if (height <= 0 || height === lastHeight) return;
      lastHeight = height;
      void gateway.resizePanel(height).catch(() => {
        if (lastHeight === height) lastHeight = 0;
      });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(panelContent);
    return () => observer.disconnect();
  });

  // The bubble self-dismisses at its deadline; a replacement re-arms the timer.
  $effect(() => {
    if (windowLabel !== 'overlay') return;
    const bubble = $interactionStore.bubblePolicy.bubble;
    if (!bubble) return;
    const timer = window.setTimeout(
      () => interactionStore.expireBubble(bubble.expiresAt),
      Math.max(0, bubble.expiresAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  });

  const inputs = $derived<Record<Provider, ProviderInput>>({
    claude: {
      state: $providersStore.claude,
      unavailableReason: unavailableReasons.claude,
    },
    codex: {
      state: $providersStore.codex,
      unavailableReason: unavailableReasons.codex,
    },
    antigravity: {
      state: $providersStore.antigravity,
      unavailableReason: unavailableReasons.antigravity,
    },
  });
  const rows = $derived(
    buildRows(
      inputs,
      appSettings.selectedProviders,
      appSettings.displayAs,
      appSettings.antigravityGroup,
      nowMs,
    ),
  );
  const refreshing = $derived(
    appSettings.selectedProviders.some(
      (provider) => $providersStore.refreshing[provider],
    ),
  );
  const host = $derived(hostItems(hostMetrics));
  const updateView = $derived(
    updateState ? updateViewModel(updateState, null, false) : null,
  );
  const os = $derived(platformCapabilities?.os ?? 'windows');
  /** What the tray shows right now, previewed under Settings → Minimal. */
  const trayPreview = $derived(
    trayStatus(
      rows,
      appSettings.displayAs,
      false,
      trayExtraText(host, appSettings.trayExtra),
    ),
  );
  /** Minimal → Tray only (ignored on Linux, which gets no tray clicks). */
  const trayOnly = $derived(
    appSettings.desktopStyle === 'minimal' &&
      appSettings.minimalMode === 'tray_only' &&
      os !== 'linux',
  );
  const hints = $derived(
    Object.fromEntries(
      ORDER.map((provider) => [
        provider,
        providerHint(
          provider,
          providerStatus(inputs[provider], nowMs),
          inputs[provider].state.snapshot?.planType ?? null,
        ),
      ]),
    ) as Record<Provider, string>,
  );
  const installed = $derived(
    Object.fromEntries(
      ORDER.map((provider) => [
        provider,
        providerStatus(inputs[provider], nowMs) !== 'not_installed',
      ]),
    ) as Record<Provider, boolean>,
  );
  const groups = $derived(
    $providersStore.antigravity.snapshot?.groups ??
      (appSettings.antigravityGroup ? [appSettings.antigravityGroup] : []),
  );

  const changeSettings = (patch: Partial<AppSettings>) => {
    const operation = settingsQueue
      .catch(() => undefined)
      .then(async () => {
        // Applied to what the previous write committed, not to the settings
        // the control saw, so queued changes to different fields all survive.
        const next = { ...appSettings, ...patch };
        let merged = next;
        if (next.notificationsEnabled !== appSettings.notificationsEnabled) {
          notificationState = await serializeNotification((current) =>
            configureNotifications(
              current,
              next.notificationsEnabled,
              notificationAdapter,
            ),
          );
          notificationDiagnostic = notificationState.diagnostic;
          if (
            notificationState.permission !== 'granted' &&
            next.notificationsEnabled
          )
            merged = { ...merged, notificationsEnabled: false };
        }
        try {
          appSettings = await gateway.updateSettings(merged);
          settingsSaveFailed = false;
        } catch {
          const reconciled = await serializeNotification((current) =>
            configureNotifications(
              current,
              appSettings.notificationsEnabled,
              notificationAdapter,
            ),
          ).catch(() => notificationState);
          notificationState = reconciled;
          notificationDiagnostic = reconciled.diagnostic;
          settingsSaveFailed = true;
        }
      });
    settingsQueue = operation.catch(() => undefined);
    return operation;
  };

  const refreshAll = () => {
    for (const provider of appSettings.selectedProviders)
      providersStore.requestRefresh(provider);
  };
</script>

{#snippet popover(embedded: boolean)}
  <Popover
    {embedded}
    copy={popoverCopy(rows, appSettings.displayAs, nowMs)}
    {host}
    volumes={volumeRows(hostMetrics?.volumes)}
    bite={popoverBite}
    onClose={() => void gateway.hidePanel()}
    onRefresh={refreshAll}
    onSettings={() => {
      settingsOpenedWith = styleSignature();
      showSettings = true;
    }}
  />
{/snippet}

{#snippet popoverBite()}
  <BiteSprite
    clip={biteMood(rows)}
    size={36}
    manifest={petPackage?.manifest ?? null}
    assetBaseUrl={petPackage?.assetBaseUrl ?? ''}
    {reducedMotion}
  />
{/snippet}

{#snippet bubbleView()}
  {#if $interactionStore.bubblePolicy.bubble}
    <SpeechBubble
      message={$interactionStore.bubblePolicy.bubble.message}
      onDismiss={() => interactionStore.dismissBubble()}
    />
  {/if}
{/snippet}

<main
  aria-label="CacheBite"
  class:panel={windowLabel === 'panel'}
  class:overlay={windowLabel === 'overlay'}
  style:justify-content={windowLabel === 'overlay'
    ? overlayPlacement.horizontal === 'left'
      ? 'flex-end'
      : 'flex-start'
    : undefined}
  style:align-items={windowLabel === 'overlay'
    ? overlayPlacement.vertical === 'up'
      ? 'flex-end'
      : 'flex-start'
    : undefined}
  data-collector-mode-claude={collectorMode?.claude}
  data-collector-mode-codex={collectorMode?.codex}
  data-collector-mode-antigravity={collectorMode?.antigravity}
  data-platform={os}
  data-window-label={windowLabel}
>
  <div class="content" bind:this={panelContent}>
    <h1 class="visually-hidden">CacheBite</h1>
    {#if startupState === 'loading'}
      <p class="status">CacheBite is starting</p>
    {:else if startupState === 'error'}
      <p class="status" role="alert">CacheBite could not start</p>
      <button onclick={() => void start()}>Retry</button>
    {:else if windowLabel === 'panel'}
      <!-- Every style: the popover grows out of the side it opened from (Bite,
           tray or island) and folds back into it on close (Main artboard). -->
      {#key panelOpenKey}
        <div
          class="panel-motion"
          class:opening={panelOpenKey > 0 && !reducedMotion && !trayOnly}
          class:closing={panelClosing && !reducedMotion && !trayOnly}
          style:--rise={panelOpened?.vertical === 'down' ? '-8px' : '8px'}
          style:transform-origin={`${panelOpened?.horizontal === 'right' ? 'left' : 'right'} ${panelOpened?.vertical === 'down' ? 'top' : 'bottom'}`}
        >
          {#if showSettings}
            <SettingsView
              settings={appSettings}
              {hints}
              {installed}
              {groups}
              hotkeyLabel={hideShowHotkeyLabel(os)}
              reorderKey={os === 'macos' ? 'Option' : 'Alt'}
              autostartAvailable={platformCapabilities?.autostart.status !==
                'unavailable'}
              version={updateState?.currentVersion ?? ''}
              updateLine={updateView?.settingsLine ?? 'Not checked yet'}
              updateInstallable={updateView?.primaryAction === 'install' &&
                updateView.primaryEnabled}
              onChange={(patch) => void changeSettings(patch)}
              onBack={() => {
                // A style change moved the anchor (tray ↔ Bite): reopen there.
                if (styleSignature() !== settingsOpenedWith)
                  void gateway.reanchorPanel().catch(() => {});
                showSettings = false;
              }}
              onQuit={() => void gateway.quit()}
              onInstallUpdate={() =>
                void gateway.installUpdate().catch(() => {})}
              trayTitle={trayPreview.title}
              trayExtra={trayPreview.extra}
            />
          {:else if trayOnly}
            <TrayReveal
              revealKey={panelOpenKey}
              closing={panelClosing}
              edge={os === 'macos' ? 'top' : 'bottom'}
              glow={ambientCopy(rows, false, 'normal').glow}
              manifest={petPackage?.manifest ?? null}
              assetBaseUrl={petPackage?.assetBaseUrl ?? ''}
              {reducedMotion}
              onClose={() => void gateway.hidePanel()}
            >
              {@render popover(true)}
            </TrayReveal>
          {:else}
            {@render popover(false)}
          {/if}
        </div>
      {/key}
      {#if settingsSaveFailed}<p class="status" role="status">
          Settings could not be saved
        </p>{/if}
      {#if platformCapabilities?.autostart.status === 'unavailable'}
        <p class="status" role="status">
          {platformCapabilities.autostart.reason}
        </p>
      {/if}
      {#if notificationDiagnostic.status === 'permission_denied'}<p
          class="status"
          role="status"
        >
          Notification permission denied
        </p>{/if}
      {#if notificationDiagnostic.status === 'unavailable'}<p
          class="status"
          role="status"
        >
          {notificationDiagnostic.reason}
        </p>{/if}
    {:else}
      {#if petPackageError}
        <p class="status" role="status">Pet package unavailable</p>
      {/if}
      <OverlayStage
        {rows}
        displayAs={appSettings.displayAs}
        desktopStyle={appSettings.desktopStyle}
        wander={appSettings.biteWander}
        {host}
        manifest={petPackage?.manifest ?? null}
        assetBaseUrl={petPackage?.assetBaseUrl ?? ''}
        {refreshing}
        reset={resetSignal}
        {nowMs}
        bubble={$interactionStore.bubblePolicy.bubble ? bubbleView : undefined}
        onOpenPanel={() => void gateway.openPanel().catch(() => {})}
        onTogglePanel={() => void gateway.togglePanel().catch(() => {})}
        onShowMenu={() => void gateway.showPetMenu().catch(() => {})}
        onStartDrag={() => void gateway.startDragging().catch(() => {})}
        onDraggingChange={(dragging) => {
          if (!dragging) dragEndedAt = Date.now();
          interactionStore.setDragging(dragging);
        }}
        fit={(size, bite, relayout) => gateway.fitOverlay(size, bite, relayout)}
        onPlacementChange={(next) => (overlayPlacement = next)}
        onTray={(status) => void gateway.updateTray(status).catch(() => {})}
        trayExtra={appSettings.trayExtra}
        greet={trayOpenedKey}
      />
      {#if positionSaveFailed}<p class="status" role="status">
          Window position could not be saved
        </p>{/if}
    {/if}
  </div>
</main>

<style>
  /* Main artboard: the popover grows out of its anchor's side — 160 ms
     fade, 260 ms ease-out from 8 px and 96 % — and folds back on close
     (180 ms ease-in; the native hide waits 260 ms). `--rise` points away
     from the anchor. */
  .panel-motion.opening {
    animation:
      panel-rise 260ms cubic-bezier(0.22, 1, 0.36, 1) both,
      panel-fade-in 160ms ease both;
  }
  .panel-motion.closing {
    animation: panel-fold 180ms cubic-bezier(0.4, 0, 1, 1) both;
  }
  @keyframes panel-rise {
    from {
      transform: translateY(var(--rise)) scale(0.96);
    }
  }
  @keyframes panel-fade-in {
    from {
      opacity: 0;
    }
  }
  @keyframes panel-fold {
    to {
      opacity: 0;
      transform: translateY(var(--rise)) scale(0.96);
    }
  }
  main {
    display: inline-block;
    font-family: var(--cb-font);
  }
  /* Anchors the overlay to the side Bite grows from and hides transient
     overflow while the native window resizes (no scrollbar flash or Bite jump). */
  main.overlay {
    position: fixed;
    inset: 0;
    display: flex;
    overflow: hidden;
  }
  /* A popover taller than the work area is cut to fit by the native side;
     the window scrolls, and the content keeps its natural height. */
  main.panel {
    display: block;
    max-height: 100vh;
    border-radius: 24px;
    overflow-y: auto;
  }
  .status {
    margin: 4px 0;
    font-size: 12px;
    color: var(--cb-secondary);
  }
</style>
