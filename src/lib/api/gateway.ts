import { convertFileSrc } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type {
  Appearance,
  DesktopStyle,
  Provider,
  DisplayAs,
  FailureClass,
  MinimalMode,
  ProviderSelection,
  TrayExtra,
  UnavailableReason,
} from '../contracts/domain';
import type { ProviderUiSnapshotWire } from './providerSnapshot';
import { invokeNative } from './tauri';

export interface ProviderBackendStateWire {
  readonly provider: Provider;
  readonly revision: number;
  readonly snapshot: Omit<
    ProviderUiSnapshotWire,
    'failure_class' | 'unavailable_reason'
  > | null;
  readonly failure_class: FailureClass | null;
  readonly unavailable_reason: UnavailableReason | null;
  readonly expired: boolean;
  readonly reset_pending: boolean;
}
export interface AppSettings {
  readonly schemaVersion: number;
  /** One to three providers, in display order, without duplicates. */
  readonly selectedProviders: ProviderSelection;
  readonly selectedPetId: string;
  readonly bubblesEnabled: boolean;
  readonly startAtLogin: boolean;
  readonly notificationsEnabled: boolean;
  readonly secondaryNotificationsEnabled: boolean;
  readonly antigravityGroup: string | null;
  readonly displayAs: DisplayAs;
  readonly desktopStyle: DesktopStyle;
  readonly appearance: Appearance;
  readonly biteWander: boolean;
  readonly minimalMode: MinimalMode;
  readonly trayExtra: TrayExtra;
  readonly logicalPosition: { readonly x: number; readonly y: number };
}
/** Which way the overlay grew from Bite's corner (`fit_overlay`). */
export interface OverlayPlacement {
  readonly horizontal: 'left' | 'right';
  readonly vertical: 'up' | 'down';
}
export interface LogicalRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
/** The Minimal style's tray mirror: menu-bar title, tooltip, refresh spin. */
export interface TrayStatus {
  readonly title: string;
  /** The small second number (Settings → Tray extra), or empty. */
  readonly extra: string;
  readonly tooltip: string;
  readonly busy: boolean;
}
export interface PetPackageModel {
  readonly manifest: unknown;
  readonly assetBaseUrl: string;
}
export type CapabilityDiagnostic =
  | { readonly status: 'available' }
  | { readonly status: 'unavailable'; readonly reason: string };
export interface PlatformCapabilities {
  readonly os: 'macos' | 'windows' | 'linux';
  readonly always_on_top: CapabilityDiagnostic;
  readonly fullscreen_detection: CapabilityDiagnostic;
  readonly autostart: CapabilityDiagnostic;
  /** Whether the fixed hide/show shortcut was claimed at startup. */
  readonly hide_show_hotkey: CapabilityDiagnostic;
}
export type CollectorMode = 'fixture' | 'production';
/**
 * The state the panel settles into after a toggle. Reported for diagnostics
 * and tests only — panel visibility also changes through the `✕`, the
 * hide/show hotkey and the fullscreen monitor, so the renderer must never
 * cache this as its own copy of the panel state.
 */
export type PanelVisibility = 'shown' | 'hidden';
export interface CollectorModeDiagnostic {
  readonly claude: CollectorMode;
  readonly codex: CollectorMode;
  readonly antigravity: CollectorMode;
}
/**
 * Why an update attempt did not complete. Typed rather than a message so no
 * URL, response body, or filesystem path ever reaches the renderer.
 */
export type UpdateFailureReason =
  | 'offline'
  | 'rate_limited'
  | 'metadata_invalid'
  | 'artifact_missing'
  | 'download_failed'
  | 'verification_failed'
  | 'install_failed';
export type UpdateStatusWire =
  | { readonly status: 'idle' }
  | { readonly status: 'checking' }
  | { readonly status: 'up_to_date' }
  | {
      readonly status: 'available';
      readonly version: string;
      readonly notes: string | null;
    }
  | {
      readonly status: 'downloading';
      readonly received: number;
      readonly total: number | null;
    }
  | { readonly status: 'installing'; readonly version: string }
  | { readonly status: 'failed'; readonly reason: UpdateFailureReason };
export interface UpdateStateWire {
  readonly currentVersion: string;
  readonly status: UpdateStatusWire;
}

export interface HostReadingWire {
  readonly used_percent: number;
  readonly level: 'normal' | 'warning' | 'danger';
}

export interface HostVolumeWire extends HostReadingWire {
  readonly volume_number: number;
  readonly total_bytes: number;
  readonly available_bytes: number;
}

export interface HostMetricsWire {
  readonly cpu: HostReadingWire | null;
  readonly ram: HostReadingWire | null;
  readonly disk: HostReadingWire | null;
  /** Volume details are only available in the panel window. */
  readonly volumes: readonly HostVolumeWire[] | null;
}

export interface AppGateway {
  getCollectorMode(): Promise<CollectorModeDiagnostic>;
  getHostMetrics(): Promise<HostMetricsWire>;
  getProviderStates(): Promise<{
    claude: ProviderBackendStateWire;
    codex: ProviderBackendStateWire;
    antigravity: ProviderBackendStateWire;
  }>;
  listenProviderStates(
    next: (state: ProviderBackendStateWire) => void,
  ): Promise<() => void>;
  /** A manual refresh started in some window (the popover's button). */
  listenProviderRefreshing(
    next: (provider: Provider) => void,
  ): Promise<() => void>;
  getSettings(): Promise<AppSettings>;
  listenSettings(next: (settings: AppSettings) => void): Promise<() => void>;
  getPetPackage(): Promise<PetPackageModel>;
  getPlatformCapabilities(): Promise<PlatformCapabilities>;
  updateSettings(settings: AppSettings): Promise<AppSettings>;
  refreshProvider(provider: Provider): Promise<void>;
  startDragging(): Promise<void>;
  listenPositionMoved(
    next: (position: AppSettings['logicalPosition']) => void,
    onSaveFailure?: (failure: 'position_save_failed') => void,
    /**
     * Whether a move is the user's. Layout moves (the Compact card growing
     * upward shifts the window to hold Bite still) are not saved, or quitting
     * with the card open would reopen the collapsed overlay out of place.
     */
    isUserMove?: () => boolean,
  ): Promise<() => void>;
  /** Authorized for the `overlay` window only (`window::command_allowed`). */
  togglePanel(): Promise<PanelVisibility>;
  /**
   * Opens the popover beside Bite; never hides it. Authorized for the
   * `overlay` window only.
   */
  openPanel(): Promise<void>;
  /**
   * Sizes the overlay to its content, growing toward the screen centre, and
   * records Bite's rect (logical, relative to the window) as the popover
   * anchor. Authorized for the `overlay` window only.
   */
  fitOverlay(
    size: { readonly width: number; readonly height: number },
    bite: LogicalRect,
    /** Re-layout after the sides flipped: keep Bite put even at the same size. */
    relayout?: boolean,
  ): Promise<OverlayPlacement>;
  /** Mirrors the tightest limit into the tray. Overlay only. */
  updateTray(status: TrayStatus): Promise<void>;
  /** The Windows taskbar island's first paint. Island only. */
  getTrayStatus(): Promise<TrayStatus>;
  /** Every later tray update, for the island. */
  listenTrayStatus(next: (status: TrayStatus) => void): Promise<() => void>;
  /** The island's click toggles the popover. Island only. */
  clickIsland(): Promise<void>;
  /** Whether the popover is open, so the island can stay pressed. */
  listenPanelVisibility(next: (open: boolean) => void): Promise<() => void>;
  /** The popover just opened, and which way from its anchor. Panel only. */
  listenPanelOpened(
    next: (opened: OverlayPlacement) => void,
  ): Promise<() => void>;
  /** The popover is about to hide: fold it closed. Panel only. */
  listenPanelClosing(next: () => void): Promise<() => void>;
  /** `‹ Back` after a style change: reopen at the new anchor. Panel only. */
  reanchorPanel(): Promise<void>;
  /** The tray (or island) just opened the popover. */
  listenTrayOpened(next: () => void): Promise<() => void>;
  /**
   * Pops the native pet context menu at the cursor. Authorized for the
   * `overlay` window only (`window::command_allowed`); item actions are
   * handled entirely in Rust.
   */
  showPetMenu(): Promise<void>;
  /** Keeps the native panel frame fitted to its rendered content. */
  resizePanel(height: number): Promise<void>;
  /** Authorized for the `panel` window only (`window::command_allowed`). */
  hidePanel(): Promise<void>;
  /** Authorized for the `panel` window only (`window::command_allowed`). */
  quit(): Promise<void>;
  /** Authorized for the `panel` window only (`window::command_allowed`). */
  getUpdateState(): Promise<UpdateStateWire>;
  /** Authorized for the `panel` window only (`window::command_allowed`). */
  listenUpdateState(
    next: (state: UpdateStateWire) => void,
  ): Promise<() => void>;
  /**
   * Authorized for the `panel` window only. Bypasses the automatic throttle —
   * the user asking is the signal. Resolves once the check settles; a failed
   * check arrives as a `failed` status, not a rejection.
   */
  checkForUpdate(): Promise<void>;
  /**
   * Authorized for the `panel` window only. On success the app exits and
   * relaunches, so this promise may never resolve.
   */
  installUpdate(): Promise<void>;
}

type SettingsWire = {
  schema_version: number;
  selected_providers: ProviderSelection;
  selected_pet_id: string;
  bubble_enabled: boolean;
  start_at_login: boolean;
  notification_enabled: boolean;
  secondary_notification_enabled: boolean;
  antigravity_group: string | null;
  display_as: DisplayAs;
  desktop_style: DesktopStyle;
  appearance: Appearance;
  bite_wander: boolean;
  minimal_mode: MinimalMode;
  tray_extra: TrayExtra;
  logical_position: { x: number; y: number };
};
type PetPackageWire = { manifest: unknown; asset_base_url: string };
const fromSettings = (wire: SettingsWire): AppSettings => ({
  schemaVersion: wire.schema_version,
  selectedProviders: wire.selected_providers,
  selectedPetId: wire.selected_pet_id,
  bubblesEnabled: wire.bubble_enabled,
  startAtLogin: wire.start_at_login,
  notificationsEnabled: wire.notification_enabled,
  secondaryNotificationsEnabled: wire.secondary_notification_enabled,
  antigravityGroup: wire.antigravity_group,
  displayAs: wire.display_as,
  desktopStyle: wire.desktop_style,
  appearance: wire.appearance,
  biteWander: wire.bite_wander,
  minimalMode: wire.minimal_mode,
  trayExtra: wire.tray_extra,
  logicalPosition: wire.logical_position,
});
const toSettings = (settings: AppSettings): SettingsWire => ({
  schema_version: settings.schemaVersion,
  selected_providers: settings.selectedProviders,
  selected_pet_id: settings.selectedPetId,
  bubble_enabled: settings.bubblesEnabled,
  start_at_login: settings.startAtLogin,
  notification_enabled: settings.notificationsEnabled,
  secondary_notification_enabled: settings.secondaryNotificationsEnabled,
  antigravity_group: settings.antigravityGroup,
  display_as: settings.displayAs,
  desktop_style: settings.desktopStyle,
  appearance: settings.appearance,
  bite_wander: settings.biteWander,
  minimal_mode: settings.minimalMode,
  tray_extra: settings.trayExtra,
  logical_position: settings.logicalPosition,
});

export const tauriGateway: AppGateway = {
  getCollectorMode: () => invokeNative('get_collector_mode'),
  getHostMetrics: () => invokeNative('get_host_metrics'),
  getProviderStates: () => invokeNative('get_provider_states'),
  async listenProviderStates(next) {
    return listen<ProviderBackendStateWire>('provider-state', (event) =>
      next(event.payload),
    );
  },
  async listenProviderRefreshing(next) {
    return listen<Provider>('provider-refreshing', (event) =>
      next(event.payload),
    );
  },
  async getSettings() {
    return fromSettings(await invokeNative<SettingsWire>('get_settings'));
  },
  async listenSettings(next) {
    return listen<SettingsWire>('settings-updated', (event) =>
      next(fromSettings(event.payload)),
    );
  },
  async getPetPackage() {
    const wire = await invokeNative<PetPackageWire>('get_pet_package');
    return {
      manifest: wire.manifest,
      assetBaseUrl: `${convertFileSrc(wire.asset_base_url).replace(/\/$/, '')}/`,
    };
  },
  getPlatformCapabilities: () => invokeNative('get_platform_capabilities'),
  async updateSettings(settings) {
    return fromSettings(
      await invokeNative<SettingsWire>('update_settings', {
        settings: toSettings(settings),
      }),
    );
  },
  refreshProvider: (provider) => invokeNative('refresh_provider', { provider }),
  startDragging: () => getCurrentWindow().startDragging(),
  async listenPositionMoved(next, onSaveFailure, isUserMove = () => true) {
    const appWindow = getCurrentWindow();
    let pendingPosition: AppSettings['logicalPosition'] | null = null;
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    let latestMove = 0;
    let disposed = false;
    const persistPending = () => {
      if (!pendingPosition) return;
      const position = pendingPosition;
      pendingPosition = null;
      void invokeNative('save_position', { position }).catch(() =>
        onSaveFailure?.('position_save_failed'),
      );
    };
    const unlisten = await appWindow.onMoved(async ({ payload }) => {
      if (!isUserMove()) return;
      const move = ++latestMove;
      const scaleFactor = await appWindow.scaleFactor();
      if (disposed || move !== latestMove) return;
      if (
        !Number.isFinite(scaleFactor) ||
        scaleFactor <= 0 ||
        !Number.isFinite(payload.x) ||
        !Number.isFinite(payload.y)
      ) {
        onSaveFailure?.('position_save_failed');
        return;
      }
      const position = {
        x: payload.x / scaleFactor,
        y: payload.y / scaleFactor,
      };
      next(position);
      pendingPosition = position;
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        saveTimer = null;
        persistPending();
      }, 250);
    });
    return () => {
      if (disposed) return;
      disposed = true;
      if (saveTimer) clearTimeout(saveTimer);
      // Cleanup is synchronous: this starts the final native write but cannot
      // await it, so an immediate process exit may still lose the last move.
      persistPending();
      unlisten();
    };
  },
  togglePanel: () => invokeNative('toggle_panel'),
  async openPanel() {
    await invokeNative('open_panel');
  },
  fitOverlay: (size, bite, relayout = false) =>
    invokeNative('fit_overlay', {
      width: size.width,
      height: size.height,
      bite,
      relayout,
    }),
  updateTray: (status) => invokeNative('update_tray', { ...status }),
  getTrayStatus: () => invokeNative('get_tray_status'),
  async listenTrayStatus(next) {
    return listen<TrayStatus>('tray-status', (event) => next(event.payload));
  },
  clickIsland: () => invokeNative('click_island'),
  async listenPanelOpened(next) {
    return listen<OverlayPlacement>('panel-opened', (event) =>
      next(event.payload),
    );
  },
  reanchorPanel: () => invokeNative('reanchor_panel'),
  async listenPanelClosing(next) {
    return listen('panel-closing', () => next());
  },
  async listenPanelVisibility(next) {
    return listen<boolean>('panel-visibility', (event) => next(event.payload));
  },
  async listenTrayOpened(next) {
    return listen('tray-opened', () => next());
  },
  showPetMenu: () => invokeNative('show_pet_menu'),
  resizePanel: (height) => {
    if (!Number.isFinite(height) || height <= 0) {
      return Promise.reject(
        new Error('Panel height must be a positive finite number'),
      );
    }
    return invokeNative('resize_panel', { height: Math.ceil(height) });
  },
  hidePanel: () => invokeNative('hide_panel'),
  quit: () => invokeNative('quit'),
  // Already camelCase on the wire (`UpdateStateDto` is
  // `rename_all = "camelCase"`), so this needs no field mapping.
  getUpdateState: () => invokeNative('get_update_state'),
  async listenUpdateState(next) {
    return listen<UpdateStateWire>('update-state', (event) =>
      next(event.payload),
    );
  },
  checkForUpdate: () => invokeNative('check_for_update'),
  installUpdate: () => invokeNative('install_update'),
};
