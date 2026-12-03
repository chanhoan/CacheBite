<script lang="ts">
  import { get } from 'svelte/store';
  import { onMount } from 'svelte';
  import PetOverlay from './lib/components/PetOverlay.svelte';
  import UsagePanel from './lib/components/UsagePanel.svelte';
  import SettingsPanel from './lib/components/SettingsPanel.svelte';
  import SpeechBubble from './lib/components/SpeechBubble.svelte';
  import {
    tauriGateway,
    type AppGateway,
    type AppSettings,
    type CollectorModeDiagnostic,
    type PetSummaryModel,
    type PlatformCapabilities,
    type ProviderBackendStateWire,
    type UpdateStateWire,
  } from './lib/api/gateway';
  import { updateViewModel } from './lib/state/updatePresentation';
  import { rendererFixtureGateway } from './lib/api/fixtureGateway';
  import { fromProviderUiSnapshotWire } from './lib/api/providerSnapshot';
  import { nativeNotificationAdapter } from './lib/api/notificationAdapter';
  import {
    applyThemePreference,
    loadThemePreference,
    persistThemePreference,
    type ThemePreference,
  } from './lib/state/theme';
  import { createProvidersStore } from './lib/stores/providers';
  import { createSettingsStore } from './lib/stores/settings';
  import { createInteractionStore } from './lib/stores/interaction';
  import { derivePetUiState } from './lib/state/engine';
  import {
    toProviderPresentation,
    toSettingsStoreState,
    hideShowHotkeyLabel,
  } from './lib/state/presentation';
  import {
    beginPointer,
    pointerButtonsReleased,
    updatePointer,
    type PetPointerState,
  } from './lib/interaction/petPointer';
  import {
    configureNotifications,
    createNotificationPolicy,
    handleNotificationEvent,
    type NotificationAdapter,
    type NotificationDiagnostic,
    type NotificationPolicyState,
  } from './lib/interaction/notificationPolicy';
  import type {
    OrbitDirection,
    PetOverlayViewModel,
  } from './lib/components/models';
  import { PROVIDER_NAME, withPrimary } from './lib/contracts/domain';
  import {
    OVERLAY_BOUNDS_FACTOR,
    orbitDirection,
  } from './lib/components/orbitPath';
  import { validatePetManifest, type PetManifest } from './lib/assets/manifest';
  import {
    requestedAnimationKey,
    resolvePetAnimation,
  } from './lib/assets/resolver';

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
  const providersStore = createProvidersStore(
    (provider) => void gateway.refreshProvider(provider),
  );
  const settingsStore = createSettingsStore();
  const interactionStore = createInteractionStore();
  let startupState = $state<'loading' | 'error' | 'ready'>('loading');
  let collectorMode = $state<CollectorModeDiagnostic | null>(null);
  // The first selection drives the big ring, the pet mood and notifications.
  // A function rather than `$derived`: `consume` reads it from event callbacks.
  const primaryProvider = () => appSettings.selectedProviders[0];
  let appSettings = $state<AppSettings>({
    schemaVersion: 7,
    // Must match the Rust default (`store/settings.rs`).
    selectedProviders: ['claude'],
    // Must match the Rust default (`store/settings.rs`). 'idle' is an animation
    // key, not a package id, so a getSettings() failure used to guarantee a
    // failed pet load.
    selectedPetId: 'tabby',
    bubblesEnabled: true,
    startAtLogin: false,
    notificationsEnabled: false,
    secondaryNotificationsEnabled: false,
    antigravityGroup: null,
    displayAs: 'used',
    logicalPosition: { x: 0, y: 0 },
  });
  let showSettings = $state(false);
  let updateState = $state<UpdateStateWire | null>(null);
  const availableUpdateVersion = $derived(
    updateState?.status.status === 'available'
      ? updateState.status.version
      : null,
  );
  const updateView = $derived(
    updateState ? updateViewModel(updateState, null, false) : null,
  );
  let themePreference = $state<ThemePreference>(
    loadThemePreference(globalThis.localStorage),
  );
  const changeTheme = (preference: ThemePreference) => {
    themePreference = preference;
    persistThemePreference(globalThis.localStorage, preference);
    applyThemePreference(document.documentElement, preference);
  };
  let panelShell = $state<HTMLElement | null>(null);
  let pointer = $state<PetPointerState | null>(null);
  // `pointer` is replaced with a fresh object on every move, so an effect that
  // read it directly would tear down and re-register its listeners on every
  // frame of a drag. The window-level safety net only cares whether a gesture
  // is open, and a derived boolean wakes dependents only when that flips.
  const gestureOpen = $derived(pointer !== null);
  let petPackage = $state<{
    manifest: PetManifest;
    assetBaseUrl: string;
  } | null>(null);
  let petPackageError = $state(false);
  let petOptions = $state<readonly PetSummaryModel[]>([]);
  let platformCapabilities = $state<PlatformCapabilities | null>(null);
  let notificationState = $state<NotificationPolicyState>(
    createNotificationPolicy(),
  );
  let notificationDiagnostic = $state<NotificationDiagnostic>({
    status: 'available',
  });
  // `Date.now()` is not a reactive dependency, so a `$derived` that calls it
  // only recomputes when some unrelated `$state` happens to change. This ticker
  // is that dependency: it drives fresh?뭩tale transitions and relative-time
  // labels when no snapshot arrives. One minute is fine for a 20-minute stale
  // boundary and for "N min ago"; anything shorter re-renders the always-on
  // overlay for no visible gain.
  const CLOCK_TICK_MS = 60_000;
  /** Overlay window edge in logical pixels ??must match `tauri.conf.json`. */
  const OVERLAY_WINDOW_PX = 240;
  let nowMs = $state(Date.now());
  let settingsSaveFailed = $state(false);
  let positionSaveFailed = $state(false);
  let notificationQueue: Promise<void> = Promise.resolve();
  let settingsQueue: Promise<void> = Promise.resolve();
  let unlisten: (() => void) | undefined;
  let unlistenPosition: (() => void) | undefined;
  let unlistenSettings: (() => void) | undefined;
  let unlistenUpdate: (() => void) | undefined;
  let mounted = false;
  let startupAttempt = 0;
  const diagnosticsEnabled = import.meta.env.VITE_CACHEBITE_DIAGNOSTIC === '1';
  function trace(message: string, detail: unknown = '') {
    if (!diagnosticsEnabled) return;
    console.info(`[CacheBite:${windowLabel}] ${message}`, detail ?? '');
  }
  async function traceAsync<T>(label: string, operation: Promise<T>) {
    trace(`${label}:start`);
    try {
      const result = await operation;
      trace(`${label}:ok`);
      return result;
    } catch (error) {
      trace(`${label}:error`, error);
      throw error;
    }
  }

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
    const events = statusUpdate(wire);
    for (const event of events) {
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
          appSettings.secondaryNotificationsEnabled,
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
    const providerCleanup = unlisten;
    const positionCleanup = unlistenPosition;
    const settingsCleanup = unlistenSettings;
    const updateCleanup = unlistenUpdate;
    unlisten = undefined;
    unlistenPosition = undefined;
    unlistenSettings = undefined;
    unlistenUpdate = undefined;
    callCleanup(providerCleanup);
    callCleanup(positionCleanup);
    callCleanup(settingsCleanup);
    callCleanup(updateCleanup);
  };

  const loadPetPackage = async () => {
    const loadedPetPackage = await gateway.getPetPackage().catch(() => null);
    if (!loadedPetPackage) {
      petPackageError = true;
      return;
    }
    try {
      const manifest = validatePetManifest(loadedPetPackage.manifest);
      resolvePetAnimation(manifest, loadedPetPackage.assetBaseUrl, 'idle');
      petPackage = {
        manifest,
        assetBaseUrl: loadedPetPackage.assetBaseUrl,
      };
      petPackageError = false;
    } catch {
      petPackageError = true;
    }
  };

  const loadPetOptions = async () => {
    // Enumeration is presentation-only: a failure leaves the picker showing
    // just the active pet rather than blocking the panel.
    petOptions = await gateway.listPetPackages().catch(() => []);
  };

  const registerListeners = async (attempt: number) => {
    try {
      const providerUnlisten = await traceAsync(
        'listenProviderStates',
        gateway.listenProviderStates((state) => consume(state)),
      );
      if (!mounted || attempt !== startupAttempt) {
        callCleanup(providerUnlisten);
        return;
      }
      unlisten = providerUnlisten;
      const settingsUnlisten = await traceAsync(
        'listenSettings',
        gateway.listenSettings((settings) => {
          const petChanged =
            settings.selectedPetId !== appSettings.selectedPetId;
          appSettings = settings;
          settingsStore.replace(toSettingsStoreState(settings));
          if (petChanged && windowLabel === 'overlay') void loadPetPackage();
        }),
      );
      if (!mounted || attempt !== startupAttempt) {
        callCleanup(settingsUnlisten);
        return;
      }
      unlistenSettings = settingsUnlisten;
      if (windowLabel === 'panel') {
        // `update-state` is only ever rendered by the panel, and the three
        // update commands are authorized for the panel alone.
        const updateUnlisten = await traceAsync(
          'listenUpdateState',
          gateway.listenUpdateState((state) => {
            updateState = state;
          }),
        );
        if (!mounted || attempt !== startupAttempt) {
          callCleanup(updateUnlisten);
          return;
        }
        unlistenUpdate = updateUnlisten;
      }
      if (windowLabel !== 'overlay') return;
      const positionUnlisten = await traceAsync(
        'listenPositionMoved',
        gateway.listenPositionMoved(
          (position) => {
            appSettings = { ...appSettings, logicalPosition: position };
          },
          () => {
            positionSaveFailed = true;
          },
        ),
      );
      if (!mounted || attempt !== startupAttempt) {
        callCleanup(positionUnlisten);
        return;
      }
      unlistenPosition = positionUnlisten;
    } catch (error) {
      trace('listener-registration:error', error);
      if (mounted && attempt === startupAttempt) cleanupListeners();
    }
  };

  const start = async () => {
    const attempt = ++startupAttempt;
    cleanupListeners();
    startupState = 'loading';
    trace('startup:begin', { attempt });
    try {
      const [states, settings, selectedCollectorMode] = await Promise.all([
        traceAsync('getProviderStates', gateway.getProviderStates()),
        traceAsync(
          'getSettings',
          gateway.getSettings().catch(() => appSettings),
        ),
        traceAsync('getCollectorMode', gateway.getCollectorMode()),
      ]);
      if (!mounted || attempt !== startupAttempt) return;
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
      settingsStore.replace(toSettingsStoreState(appSettings));
      const [, loadedCapabilities, loadedUpdateState] = await Promise.all([
        windowLabel === 'overlay'
          ? traceAsync('loadPetPackage', loadPetPackage())
          : // `list_pet_packages` is authorized for the panel only.
            loadPetOptions(),
        gateway.getPlatformCapabilities().catch(() => null),
        // Seeded rather than waited on: a check that has not run yet reports
        // `idle`, which renders no banner and never blocks startup.
        windowLabel === 'panel'
          ? gateway.getUpdateState().catch(() => null)
          : Promise.resolve(null),
      ]);
      if (!mounted || attempt !== startupAttempt) return;
      platformCapabilities = loadedCapabilities;
      updateState = loadedUpdateState;
      consume(states.claude);
      consume(states.codex);
      consume(states.antigravity);
      startupState = 'ready';
      trace('startup:ready');
      void registerListeners(attempt);
    } catch (error) {
      trace('startup:error', error);
      if (!mounted || attempt !== startupAttempt) return;
      cleanupListeners();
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
    if (
      windowLabel !== 'panel' ||
      !panelShell ||
      typeof ResizeObserver === 'undefined'
    ) {
      return;
    }
    let lastHeight = 0;
    const resize = () => {
      const height = Math.ceil(panelShell?.getBoundingClientRect().height ?? 0);
      if (height <= 0 || height === lastHeight) return;
      lastHeight = height;
      void gateway.resizePanel(height).catch((error) => {
        if (lastHeight === height) lastHeight = 0;
        trace('panel-resize:error', error);
      });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(panelShell);
    return () => observer.disconnect();
  });

  // Contract 짠7.1-4: the bubble self-dismisses after BUBBLE_DISMISS_MS. The
  // timer is armed per bubble; a replacement bubble re-arms it via cleanup, and
  // a manual dismiss simply leaves the pending timer to no-op on an empty
  // policy. Only the overlay renders bubbles.
  $effect(() => {
    if (windowLabel !== 'overlay') return;
    const bubble = $interactionStore.bubblePolicy.bubble;
    if (!bubble) return;
    // Expire against the deadline, not the wall clock at fire time: a timer that
    // fires a millisecond early would leave the policy untouched, and since the
    // policy returns the same reference the effect never re-arms ??the bubble
    // would stick forever.
    const timer = window.setTimeout(
      () => interactionStore.expireBubble(bubble.expiresAt),
      Math.max(0, bubble.expiresAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  });

  // The pet surface can lose the end of a gesture: `startDragging()` gives the
  // mouse loop to the window manager, and on Windows the accompanying
  // `ReleaseCapture()` breaks the captured-element path outright. Without this
  // net the drag latch stays set for the rest of the session, pinning the pet
  // to bare `idle` and suppressing every bubble. Armed only while a gesture is
  // open, so idle overlays add no listeners, and the registration happens once
  // per gesture rather than once per move (`gestureOpen`).
  $effect(() => {
    if (windowLabel !== 'overlay' || !gestureOpen) return;
    const end = () => endPointerInteraction();
    const moved = (event: PointerEvent) => {
      if (pointerButtonsReleased(event.buttons)) endPointerInteraction();
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('pointermove', moved);
    window.addEventListener('blur', end);
    return () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('pointermove', moved);
      window.removeEventListener('blur', end);
    };
  });

  const panelProviders = $derived({
    claude: toProviderPresentation($providersStore.claude, nowMs),
    codex: toProviderPresentation($providersStore.codex, nowMs),
    antigravity: toProviderPresentation($providersStore.antigravity, nowMs),
  });
  const primaryState = $derived($providersStore[primaryProvider()]);
  const primaryPresentation = $derived(
    toProviderPresentation(primaryState, nowMs),
  );
  const primaryUi = $derived(derivePetUiState(primaryState, nowMs));
  const resolvedAnimation = $derived(
    petPackage
      ? resolvePetAnimation(
          petPackage.manifest,
          petPackage.assetBaseUrl,
          requestedAnimationKey({
            system: primaryUi.system,
            mood: primaryUi.petMood,
            dragging: $interactionStore.dragging,
            draggingAvailable:
              petPackage.manifest.states.dragging !== undefined,
          }),
        )
      : null,
  );
  // The satellite is a display preference only: it never touches collection,
  // notification routing, or the pet mood, and the big ring stays bound to the
  // primary whatever the connection state is.
  const satelliteProvider = $derived(appSettings.selectedProviders[1] ?? null);
  // Picked once per overlay instance. A `$derived` would reroll on every
  // recompute and make the mark stutter between directions. The panel never
  // renders a walker, so it never spends the roll; the mapping itself is a pure
  // function in `orbitPath`, and the randomness stops here.
  const walkDirection: OrbitDirection =
    windowLabel === 'overlay' ? orbitDirection(Math.random()) : 'forward';
  // A speech bubble has to share the overlay window with the pet, so the pet
  // gives up width while one is up. This is the ceiling it drops to.
  const TOAST_OVERLAY_PX = 152;
  // The bubble's clamp belongs here rather than in CSS. The walkers'
  // `offset-path` values are absolute pixels measured against the overlay box —
  // CSS `path()` takes no percentages — so a width that the stylesheet narrows
  // but `model.size` still reports at its old value would leave the marks
  // orbiting circles the rings no longer occupy. One source of truth for the
  // rendered width, and everything sized from it follows.
  //
  // Note this ceiling does not currently bind: since the satellite moved out,
  // `OVERLAY_BOUNDS_FACTOR` already clamps below 152, so `Math.min` never
  // reaches it. Kept because the reasoning above survives any geometry, and
  // `App.test.ts` pins the ordering — if the clamp ever rises back past 152
  // that assertion fails and the bubble path needs covering again.
  const sizeCeiling = $derived(
    $interactionStore.bubblePolicy.bubble
      ? TOAST_OVERLAY_PX
      : OVERLAY_WINDOW_PX,
  );
  // The overlay window is a fixed square (`tauri.conf.json`), so a manifest that
  // declares something larger would simply be clipped. The walking mark reaches
  // furthest out, in both ring modes, so clamp by that. Fall back to the window
  // edge when no package has loaded.
  const overlaySize = $derived(
    Math.min(
      OVERLAY_WINDOW_PX / OVERLAY_BOUNDS_FACTOR,
      petPackage?.manifest.defaultSize.width ?? OVERLAY_WINDOW_PX,
      sizeCeiling,
    ),
  );
  const overlayModel = $derived<PetOverlayViewModel | null>(
    resolvedAnimation
      ? {
          system: primaryPresentation.system,
          stale: primaryPresentation.stale,
          session: {
            usedPercent: primaryPresentation.session.usedPercent,
            severity: primaryPresentation.session.severity,
          },
          weekly: {
            usedPercent: primaryPresentation.weekly.usedPercent,
            severity: primaryPresentation.weekly.severity,
          },
          animation: resolvedAnimation,
          petName:
            petPackage?.manifest.displayName ?? appSettings.selectedPetId,
          size: overlaySize,
          satellite: satelliteProvider
            ? {
                provider: satelliteProvider,
                providerName: PROVIDER_NAME[satelliteProvider],
                system: panelProviders[satelliteProvider].system,
                stale: panelProviders[satelliteProvider].stale,
                session: {
                  usedPercent:
                    panelProviders[satelliteProvider].session.usedPercent,
                  severity: panelProviders[satelliteProvider].session.severity,
                },
                weekly: {
                  usedPercent:
                    panelProviders[satelliteProvider].weekly.usedPercent,
                  severity: panelProviders[satelliteProvider].weekly.severity,
                },
              }
            : null,
          orbit: {
            provider: primaryProvider(),
            providerName: PROVIDER_NAME[primaryProvider()],
            direction: walkDirection,
          },
        }
      : null,
  );

  const changeSettings = (next: typeof $settingsStore) => {
    settingsStore.replace(next);
    const operation = settingsQueue
      .catch(() => undefined)
      .then(async () => {
        let merged = { ...appSettings, ...next };
        // The pet is chosen independently of the primary provider: changing
        // one must never silently rewrite the other.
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
          // No overlay reload here: `changeSettings` only ever runs in the
          // panel window (`update_settings` is panel-authorized). The overlay
          // picks the change up through the `settings-updated` listener.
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
        settingsStore.replace(toSettingsStoreState(appSettings));
      });
    settingsQueue = operation.catch(() => undefined);
    return operation;
  };
  // The single place the drag latch is released. `startDragging()` hands the
  // mouse loop to the OS, so `pointerup` on the surface is not guaranteed to
  // arrive ??every signal that proves the gesture ended routes through here.
  const endPointerInteraction = () => {
    pointer = null;
    interactionStore.setDragging(false);
  };
  const pointerDown = (event: PointerEvent) => {
    // Last-resort recovery: if every release signal was swallowed by the OS
    // drag loop, the next gesture still starts from a clean latch. This runs
    // for every button — a right-click after a swallowed drop must still heal
    // the stuck latch.
    endPointerInteraction();
    // Only the primary button opens a drag gesture: a right-click is the menu
    // gesture, and a latch opened here would outlive the popup because the
    // matching pointerup is consumed by the native menu.
    if (event.button !== 0) return;
    (
      event.currentTarget as EventTarget & {
        setPointerCapture?: (pointerId: number) => void;
      }
    ).setPointerCapture?.(event.pointerId);
    pointer = beginPointer({ x: event.clientX, y: event.clientY });
  };
  const pointerMove = (event: PointerEvent) => {
    if (!pointer) return;
    if (pointerButtonsReleased(event.buttons)) {
      endPointerInteraction();
      return;
    }
    const wasDragging = pointer.dragging;
    pointer = updatePointer(pointer, { x: event.clientX, y: event.clientY });
    interactionStore.setDragging(pointer.dragging);
    if (!wasDragging && pointer.dragging) void gateway.startDragging();
  };
  const pointerUp = (event: PointerEvent) => {
    // Capture is released before the latch is consulted: a window-level signal
    // may have already cleared `pointer`, and an early return here would leave
    // the capture to the browser's implicit release.
    const surface = event.currentTarget as EventTarget & {
      hasPointerCapture?: (pointerId: number) => boolean;
      releasePointerCapture?: (pointerId: number) => void;
    };
    if (surface.hasPointerCapture?.(event.pointerId)) {
      surface.releasePointerCapture?.(event.pointerId);
    }
    endPointerInteraction();
  };
  const pointerCancel = (event: PointerEvent) => pointerUp(event);
</script>

<main
  bind:this={panelShell}
  aria-label="CacheBite"
  class:panel={windowLabel === 'panel'}
  data-collector-mode-claude={collectorMode?.claude}
  data-collector-mode-codex={collectorMode?.codex}
  data-platform={platformCapabilities?.os ?? 'linux'}
  data-window-label={windowLabel}
>
  <h1 class="visually-hidden">CacheBite</h1>
  {#if startupState === 'loading'}
    <p>CacheBite is starting</p>
  {:else if startupState === 'error'}
    <p role="alert">CacheBite could not start</p>
    <button onclick={() => void start()}>Retry</button>
  {:else if windowLabel === 'panel'}
    {#if showSettings}
      <div class="settings-view">
        <button class="settings-back" onclick={() => (showSettings = false)}
          >← Back</button
        >
        <SettingsPanel
          settings={$settingsStore}
          theme={themePreference}
          autostartAvailable={platformCapabilities?.autostart.status !==
            'unavailable'}
          hideShowHotkeyLabel={hideShowHotkeyLabel(
            platformCapabilities?.os ?? 'linux',
          )}
          hideShowHotkeyAvailable={platformCapabilities?.hide_show_hotkey
            .status !== 'unavailable'}
          pets={petOptions}
          {availableUpdateVersion}
          updateBusy={updateView?.busy ?? false}
          onChange={(settings) => void changeSettings(settings)}
          onThemeChange={changeTheme}
          onInstallUpdate={() => void gateway.installUpdate().catch(() => {})}
        />
      </div>
    {:else}
      <UsagePanel
        updateAvailable={availableUpdateVersion !== null}
        providers={panelProviders}
        primary={$settingsStore.selectedProviders[0]}
        refreshing={$providersStore.refreshing}
        {nowMs}
        onClose={() => void gateway.hidePanel()}
        onQuit={() => void gateway.quit()}
        onSettings={() => (showSettings = true)}
        onRefresh={(provider) => providersStore.requestRefresh(provider)}
        onPrimary={(provider) =>
          void changeSettings({
            ...$settingsStore,
            selectedProviders: withPrimary(
              $settingsStore.selectedProviders,
              provider,
            ),
          })}
      />
    {/if}
    {#if settingsSaveFailed}<p role="status">
        Settings could not be saved
      </p>{/if}
    {#if platformCapabilities?.autostart.status === 'unavailable'}
      <p role="status">{platformCapabilities.autostart.reason}</p>
    {/if}
    {#if platformCapabilities?.fullscreen_detection.status === 'unavailable'}
      <p role="status">{platformCapabilities.fullscreen_detection.reason}</p>
    {/if}
    {#if notificationDiagnostic.status === 'permission_denied'}<p role="status">
        Notification permission denied
      </p>{/if}
    {#if notificationDiagnostic.status === 'unavailable'}<p role="status">
        {notificationDiagnostic.reason}
      </p>{/if}
  {:else}
    <!-- The bubble narrows the pet through `overlaySize`, not through a class
         hook here; this attribute is the state readout the tests assert on. -->
    <div
      class="overlay-stack"
      data-toast-visible={Boolean($interactionStore.bubblePolicy.bubble)}
    >
      {#if overlayModel}
        <PetOverlay
          model={overlayModel}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onPointerCancel={pointerCancel}
          onToggle={() => void gateway.togglePanel()}
          onShowMenu={() => void gateway.showPetMenu()}
        />
      {:else if petPackageError}
        <p role="status">Pet package unavailable</p>
      {/if}
      {#if $interactionStore.bubblePolicy.bubble}
        <SpeechBubble
          message={$interactionStore.bubblePolicy.bubble.message}
          onDismiss={() => interactionStore.dismissBubble()}
        />
      {/if}
    </div>
    {#if positionSaveFailed}<p role="status">
        Window position could not be saved
      </p>{/if}
  {/if}
</main>

<style>
  .overlay-stack {
    display: grid;
    max-width: 100%;
    max-height: 100vh;
    align-items: center;
    justify-items: center;
    gap: 44px;
  }
  .settings-view {
    display: grid;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4) var(--space-4);
  }
  .settings-back {
    justify-self: start;
    min-height: 2rem;
    padding: 0 var(--space-3);
    border: 1px solid transparent;
    border-radius: 0.5rem;
    background: transparent;
    color: var(--color-text-muted);
    font: inherit;
    font-weight: 500;
    cursor: pointer;
  }
  .settings-back:hover,
  .settings-back:focus-visible {
    border-color: var(--color-border);
    color: var(--color-text);
  }
</style>
