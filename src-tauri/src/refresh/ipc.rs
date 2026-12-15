use std::io;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager, State};

use super::placement::{position_panel, snap_full_widget, PanelAnchor};
use super::{ProviderState, RefreshService};
use crate::{
    domain::{FailureClass, Provider, ProviderUsageSnapshot, UnavailableReason},
    store::{
        DesktopStyle, LogicalPosition, PetPackage, PetPackageRepository, Settings,
        SettingsRepository,
    },
    window::{
        command_allowed, panel_toggle, CapabilityDiagnostic, HideShowHotkeyCapability,
        NativeCommand, PanelToggle, PlatformCapabilities, DEFAULT_HIDE_SHOW_HOTKEY,
        PET_MENU_HIDE_PET_ID, PET_MENU_QUIT_ID, PET_MENU_TOGGLE_PANEL_ID,
    },
};
use serde::Serialize;

pub const PROVIDER_STATE_EVENT: &str = "provider-state";
/// Broadcast when a manual refresh starts, so the overlay — which never sees
/// the popover's button — can show Bite nibbling and spin the tray.
pub const PROVIDER_REFRESHING_EVENT: &str = "provider-refreshing";

/// How long `toggle_panel` waits for the renderer to report its measured height
/// before revealing the panel anyway. A single misplaced frame beats a panel
/// that never appears because the renderer failed to measure.
const PANEL_LAYOUT_GRACE: Duration = Duration::from_millis(150);

/// Tracks a `toggle_panel` request that is still waiting for the renderer to
/// report its content height, so the panel is revealed only once it has been
/// placed at its final size.
#[derive(Default)]
pub struct PanelLayoutGate {
    awaiting_layout: AtomicBool,
    /// Bumped by every close and every reveal; a close's delayed hide only
    /// lands if nothing happened since (a reopen cancels the fold).
    close_generation: std::sync::atomic::AtomicU64,
    /// The panel is folding closed: still on screen, already "hidden".
    closing: AtomicBool,
}

/// How long the renderer's fold-closed animation runs before the window hides
/// (TrayOnly artboard: 260 ms collapse).
const PANEL_CLOSE_ANIMATION: std::time::Duration = std::time::Duration::from_millis(260);

impl PanelLayoutGate {
    /// Cancels a pending reveal.
    ///
    /// Exposed because `lib.rs` hides the panel too — the hide/show hotkey and
    /// the fullscreen monitor — and an armed grace timer would put the panel
    /// back on screen milliseconds after it was hidden.
    pub fn disarm(&self) {
        self.awaiting_layout.store(false, Ordering::SeqCst);
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct ProviderStateDto {
    pub provider: Provider,
    pub snapshot: Option<ProviderUsageSnapshot>,
    pub failure_class: Option<FailureClass>,
    pub unavailable_reason: Option<UnavailableReason>,
    pub expired: bool,
    pub reset_pending: bool,
    pub revision: u64,
}

impl From<ProviderState> for ProviderStateDto {
    fn from(state: ProviderState) -> Self {
        Self {
            provider: state.provider,
            snapshot: state.snapshot,
            failure_class: state.failure_class,
            unavailable_reason: state.unavailable_reason,
            expired: state.expired,
            reset_pending: state.reset_pending,
            revision: state.revision,
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct ProviderStatesDto {
    pub claude: ProviderStateDto,
    pub codex: ProviderStateDto,
    pub antigravity: ProviderStateDto,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CollectorMode {
    Fixture,
    Production,
}

/// The state the panel will be in once this toggle settles — and the state the
/// next toggle will read.
///
/// Returned so the native boundary can be exercised end to end without a
/// visibility query command. The renderer must not cache it: the `✕`, the
/// hide/show hotkey and the fullscreen monitor all change panel visibility
/// without going through the renderer at all.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PanelVisibility {
    Shown,
    Hidden,
}

#[cfg(feature = "webdriver")]
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct WindowStateDto {
    pub label: String,
    pub is_visible: bool,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
pub struct CollectorModeDto {
    pub claude: CollectorMode,
    pub codex: CollectorMode,
    pub antigravity: CollectorMode,
}

impl CollectorModeDto {
    pub fn for_fixture_gate(enabled: bool) -> Self {
        let mode = if enabled {
            CollectorMode::Fixture
        } else {
            CollectorMode::Production
        };
        Self {
            claude: mode,
            codex: mode,
            antigravity: mode,
        }
    }
}

#[tauri::command]
pub fn get_collector_mode(
    window: tauri::WebviewWindow,
    mode: State<'_, CollectorModeDto>,
) -> Result<CollectorModeDto, IpcError> {
    authorize(&window, NativeCommand::GetCollectorMode)?;
    Ok(*mode)
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum IpcError {
    Forbidden,
    ServiceUnavailable,
    InvalidSettings,
    InvalidPanelSize,
    PersistenceUnavailable,
    PanelUnavailable,
    MenuUnavailable,
    SettingsRollbackFailed,
    InvalidOverlaySize,
    InvalidTrayText,
}

/// Saves first, then applies the one OS-facing setting that can fail. A failed
/// side effect rolls the persisted file back, so the saved state never claims
/// something the OS refused.
fn persist_and_apply_settings<SaveSettings, SetAutostart>(
    previous: &Settings,
    settings: &Settings,
    mut save_settings: SaveSettings,
    mut set_autostart: SetAutostart,
) -> Result<(), IpcError>
where
    SaveSettings: FnMut(&Settings) -> io::Result<()>,
    SetAutostart: FnMut(bool) -> Result<(), ()>,
{
    save_settings(settings).map_err(|error| {
        if error.kind() == io::ErrorKind::InvalidData {
            IpcError::InvalidSettings
        } else {
            IpcError::PersistenceUnavailable
        }
    })?;

    if previous.start_at_login != settings.start_at_login
        && set_autostart(settings.start_at_login).is_err()
    {
        if save_settings(previous).is_err() {
            eprintln!("failed to restore persisted settings after settings update failure");
            return Err(IpcError::SettingsRollbackFailed);
        }
        return Err(IpcError::ServiceUnavailable);
    }

    Ok(())
}

pub(crate) fn authorize(
    window: &tauri::WebviewWindow,
    command: NativeCommand,
) -> Result<(), IpcError> {
    command_allowed(window.label(), command)
        .then_some(())
        .ok_or(IpcError::Forbidden)
}

#[tauri::command]
pub fn get_provider_states(
    window: tauri::WebviewWindow,
    service: State<'_, RefreshService>,
) -> Result<ProviderStatesDto, IpcError> {
    authorize(&window, NativeCommand::GetProviderStates)?;
    let states = service.get_provider_states();
    Ok(ProviderStatesDto {
        claude: states.claude.into(),
        codex: states.codex.into(),
        antigravity: states.antigravity.into(),
    })
}

#[cfg(feature = "webdriver")]
#[tauri::command]
pub fn get_window_states(app: AppHandle) -> Result<Vec<WindowStateDto>, IpcError> {
    Ok(["overlay", "panel"]
        .into_iter()
        .filter_map(|label| {
            app.get_webview_window(label).map(|window| WindowStateDto {
                label: label.to_string(),
                is_visible: window.is_visible().unwrap_or(false),
            })
        })
        .collect())
}

#[tauri::command]
pub async fn refresh_provider(
    window: tauri::WebviewWindow,
    app: AppHandle,
    service: State<'_, RefreshService>,
    provider: Provider,
) -> Result<(), IpcError> {
    authorize(&window, NativeCommand::RefreshProvider)?;
    // Best-effort: a missed broadcast only costs the overlay its nibble.
    let _ = app.emit(PROVIDER_REFRESHING_EVENT, provider);
    service
        .refresh_provider(provider)
        .await
        .map_err(|_| IpcError::ServiceUnavailable)
}

#[tauri::command]
pub fn get_settings(
    window: tauri::WebviewWindow,
    repository: State<'_, SettingsRepository>,
) -> Result<Settings, IpcError> {
    authorize(&window, NativeCommand::GetSettings)?;
    repository
        .load()
        .map_err(|_| IpcError::PersistenceUnavailable)
}

#[tauri::command]
pub fn get_pet_package(
    window: tauri::WebviewWindow,
    settings: State<'_, SettingsRepository>,
    pets: State<'_, PetPackageRepository>,
) -> Result<PetPackage, IpcError> {
    authorize(&window, NativeCommand::GetPetPackage)?;
    let id = settings
        .load()
        .map_err(|_| IpcError::PersistenceUnavailable)?
        .selected_pet_id;
    pets.load(&id).map_err(|_| IpcError::PersistenceUnavailable)
}

#[tauri::command]
pub fn get_platform_capabilities(
    window: tauri::WebviewWindow,
    hotkey: State<'_, HideShowHotkeyCapability>,
) -> Result<PlatformCapabilities, IpcError> {
    authorize(&window, NativeCommand::GetPlatformCapabilities)?;
    let fullscreen_detection = if cfg!(windows) {
        CapabilityDiagnostic::Available
    } else {
        CapabilityDiagnostic::Unavailable {
            reason: "fullscreen detection is unavailable on this build",
        }
    };
    Ok(PlatformCapabilities {
        os: crate::window::platform_os(std::env::consts::OS),
        always_on_top: CapabilityDiagnostic::Unavailable {
            reason: "always-on-top support is unverified on this platform build",
        },
        fullscreen_detection,
        autostart: CapabilityDiagnostic::Available,
        hide_show_hotkey: hotkey.0.clone(),
    })
}

#[tauri::command]
pub fn save_position(
    window: tauri::WebviewWindow,
    repository: State<'_, SettingsRepository>,
    position: LogicalPosition,
) -> Result<(), IpcError> {
    authorize(&window, NativeCommand::SavePosition)?;
    let docks = repository
        .load()
        .is_ok_and(|settings| settings.desktop_style == DesktopStyle::Full);
    let position = if docks {
        snap_full_widget(&window).unwrap_or(position)
    } else {
        position
    };
    repository.save_position(position).map_err(|error| {
        if error.kind() == std::io::ErrorKind::InvalidData {
            IpcError::InvalidSettings
        } else {
            IpcError::PersistenceUnavailable
        }
    })
}

#[tauri::command]
pub fn update_settings(
    window: tauri::WebviewWindow,
    app: AppHandle,
    repository: State<'_, SettingsRepository>,
    service: State<'_, RefreshService>,
    settings: Settings,
) -> Result<Settings, IpcError> {
    authorize(&window, NativeCommand::UpdateSettings)?;
    let previous = repository
        .load()
        .map_err(|_| IpcError::PersistenceUnavailable)?;
    use tauri_plugin_autostart::ManagerExt;

    let autostart = app.autolaunch();
    persist_and_apply_settings(
        &previous,
        &settings,
        |value| repository.save(value),
        |enabled| {
            let result = if enabled {
                autostart.enable()
            } else {
                autostart.disable()
            };
            result.map_err(|_| ())
        },
    )?;
    service.apply_antigravity_schedule(&previous, &settings);
    crate::apply_minimal_layout(&app, &settings);
    // Persistence and OS integrations are committed at this point. Reporting
    // an event-delivery failure as a save failure would invite the caller to
    // retry a transaction that already succeeded.
    if app.emit("settings-updated", &settings).is_err() {
        eprintln!("failed to emit settings-updated after settings were committed");
    }
    Ok(settings)
}

/// Tells the panel which way it just opened from its anchor, so it can grow
/// out of that side (every open, whatever the style).
fn emit_panel_opened(panel: &tauri::WebviewWindow) {
    let opened = panel
        .app_handle()
        .try_state::<PanelAnchor>()
        .and_then(|anchor| anchor.opened());
    if let Some(opened) = opened {
        let _ = panel.emit_to("panel", "panel-opened", opened);
    }
}

/// Re-places the open popover at the anchor the current style implies and
/// replays its open animation — `‹ Back` after a style change in Settings,
/// so the popover reappears beside the tray or Bite instead of where it was.
#[tauri::command]
pub fn reanchor_panel(window: tauri::WebviewWindow, app: AppHandle) -> Result<(), IpcError> {
    authorize(&window, NativeCommand::ReanchorPanel)?;
    let Some(overlay) = app.get_webview_window("overlay") else {
        return Err(IpcError::PanelUnavailable);
    };
    crate::island::anchor_for_style(&app);
    position_panel(&overlay, &window)?;
    emit_panel_opened(&window);
    Ok(())
}

/// Brings the panel to the front of the window stack.
///
/// Every path that reveals the panel goes through here so a double-click on the
/// pet always has a visible effect.
fn reveal_panel(panel: &tauri::WebviewWindow) -> Result<(), IpcError> {
    // A minimised panel still reports `is_visible() == true`, so restoring it has
    // to happen before the raise or the focus lands on nothing.
    if panel.is_minimized().unwrap_or(false) {
        let _ = panel.unminimize();
    }
    // Before `show`, so the renderer starts the open animation instead of
    // painting the finished popover for a frame first.
    emit_panel_opened(panel);
    panel.show().map_err(|_| IpcError::PanelUnavailable)?;
    crate::island::panel_visibility(panel.app_handle(), true);
    // Best-effort, mirroring `position_panel`: headless runners and restrictive
    // Wayland compositors refuse focus changes, and promoting that to an error
    // would fail the fixture jobs in native-smoke.yml for a panel that is in fact
    // on screen.
    let _ = panel.set_focus();
    Ok(())
}

/// Cancels any pending reveal, then hides the panel.
///
/// Every in-process path that hides the panel goes through here, so the
/// double-click and the `✕` cannot leave the gate in different states.
fn conceal_panel(panel: &tauri::WebviewWindow, gate: &PanelLayoutGate) -> Result<(), IpcError> {
    gate.disarm();
    crate::island::panel_visibility(panel.app_handle(), false);
    if !panel.is_visible().unwrap_or(false) {
        return Ok(());
    }
    // Let the renderer fold the popover back into its anchor, then hide the
    // window — unless it was reopened meanwhile.
    gate.closing.store(true, Ordering::SeqCst);
    let generation = gate.close_generation.fetch_add(1, Ordering::SeqCst) + 1;
    let _ = panel.emit_to("panel", "panel-closing", ());
    let app = panel.app_handle().clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(PANEL_CLOSE_ANIMATION).await;
        let gate = app.state::<PanelLayoutGate>();
        if gate.close_generation.load(Ordering::SeqCst) == generation
            && gate.closing.swap(false, Ordering::SeqCst)
        {
            if let Some(panel) = app.get_webview_window("panel") {
                let _ = panel.hide();
            }
        }
    });
    Ok(())
}

/// Anchors the panel beside the pet and arms the layout gate.
///
/// The panel is placed before it is revealed even though the renderer may
/// resize it in a moment: the grace timer below can reveal the panel without a
/// second placement pass.
fn begin_reveal(
    anchor: &tauri::WebviewWindow,
    panel: &tauri::WebviewWindow,
    app: &AppHandle,
    gate: &PanelLayoutGate,
) -> Result<(), IpcError> {
    gate.close_generation.fetch_add(1, Ordering::SeqCst);
    let was_closing = gate.closing.swap(false, Ordering::SeqCst);
    position_panel(anchor, panel)?;
    if was_closing && panel.is_visible().unwrap_or(false) {
        // Reopened mid-fold: the window never left, so just open again.
        return reveal_panel(panel);
    }
    gate.awaiting_layout.store(true, Ordering::SeqCst);

    // Revealing the panel is the only moment the update notice can be seen, so
    // it is also the only moment worth spending a check on. Best-effort via
    // try_state, mirroring how toggle_overlay_visibility reaches PanelLayoutGate:
    // a panel that opens without an update service is still a working panel, and
    // `state::<T>()` would panic here instead.
    if let Some(update) = app.try_state::<crate::update::UpdateService>() {
        update.check_on_panel_reveal();
    }

    let deadline_app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(PANEL_LAYOUT_GRACE).await;
        if deadline_app
            .state::<PanelLayoutGate>()
            .awaiting_layout
            .swap(false, Ordering::SeqCst)
        {
            if let Some(panel) = deadline_app.get_webview_window("panel") {
                let _ = reveal_panel(&panel);
            }
        }
    });
    Ok(())
}

/// The label the pet menu's panel item must carry for the toggle its click
/// would perform.
///
/// UI copy lives here at the IPC boundary, not in `window/` — that module is
/// pure policy (ids, dispatch, geometry) and must stay copy-free so wording
/// changes never touch policy tests. Derived from [`PanelToggle`] so the menu
/// never promises the opposite of what the click does.
fn pet_menu_panel_label(toggle: PanelToggle) -> &'static str {
    match toggle {
        PanelToggle::Hide => "Hide usage panel",
        PanelToggle::Show => "Show usage panel",
    }
}

/// The toggle the next panel gesture would perform, from the panel's real
/// visibility plus any pending reveal — the two signals `panel_toggle` needs.
fn pending_panel_toggle(panel: &tauri::WebviewWindow, gate: &PanelLayoutGate) -> PanelToggle {
    panel_toggle(
        panel.is_visible().unwrap_or(false) && !gate.closing.load(Ordering::SeqCst),
        gate.awaiting_layout.load(Ordering::SeqCst),
    )
}

/// Applies one panel toggle, anchored to the given overlay window.
///
/// Shared by the double-click command and the context-menu item so the two
/// gestures cannot diverge on how visibility is read or how a reveal is armed.
fn apply_panel_toggle(
    anchor: &tauri::WebviewWindow,
    panel: &tauri::WebviewWindow,
    app: &AppHandle,
    gate: &PanelLayoutGate,
) -> Result<PanelVisibility, IpcError> {
    match pending_panel_toggle(panel, gate) {
        PanelToggle::Hide => {
            conceal_panel(panel, gate)?;
            Ok(PanelVisibility::Hidden)
        }
        PanelToggle::Show => {
            begin_reveal(anchor, panel, app, gate)?;
            Ok(PanelVisibility::Shown)
        }
    }
}

/// Toggles the usage panel from the pet's double-click.
///
/// The decision is made here rather than in the renderer because the panel's
/// visibility is changed by paths the renderer never sees: the `✕`, the
/// hide/show hotkey, and the fullscreen monitor.
#[tauri::command]
pub fn toggle_panel(
    window: tauri::WebviewWindow,
    app: AppHandle,
    gate: State<'_, PanelLayoutGate>,
    anchor: State<'_, PanelAnchor>,
) -> Result<PanelVisibility, IpcError> {
    authorize(&window, NativeCommand::TogglePanel)?;
    anchor.use_bite();
    let panel = app
        .get_webview_window("panel")
        .ok_or(IpcError::PanelUnavailable)?;
    apply_panel_toggle(&window, &panel, &app, gate.inner())
}

/// Opens the popover from a single click on Bite (Full and Minimal styles).
///
/// Unlike the double-click this never hides: the renderer cannot know whether
/// the popover is already up (it does not cache panel visibility), so a click
/// that only ever opens is the one gesture that cannot surprise the user. An
/// open popover is re-anchored to Bite, which also reclaims one opened from
/// the tray.
#[tauri::command]
pub fn open_panel(
    window: tauri::WebviewWindow,
    app: AppHandle,
    gate: State<'_, PanelLayoutGate>,
    anchor: State<'_, PanelAnchor>,
) -> Result<PanelVisibility, IpcError> {
    authorize(&window, NativeCommand::OpenPanel)?;
    anchor.use_bite();
    let panel = app
        .get_webview_window("panel")
        .ok_or(IpcError::PanelUnavailable)?;
    match pending_panel_toggle(&panel, gate.inner()) {
        PanelToggle::Hide => position_panel(&window, &panel)?,
        PanelToggle::Show => begin_reveal(&window, &panel, &app, gate.inner())?,
    }
    Ok(PanelVisibility::Shown)
}

/// Toggles the popover from a tray-icon click, anchored to the icon (`rect`,
/// physical screen pixels). Failures are swallowed like the menu's: a tray
/// click has no caller to report to.
pub fn toggle_panel_from_tray(app: &AppHandle, rect: crate::window::Rect) {
    let (Some(overlay), Some(panel)) = (
        app.get_webview_window("overlay"),
        app.get_webview_window("panel"),
    ) else {
        return;
    };
    if let Some(anchor) = app.try_state::<PanelAnchor>() {
        anchor.use_tray(rect);
    }
    let gate = app.state::<PanelLayoutGate>();
    if matches!(
        apply_panel_toggle(&overlay, &panel, app, gate.inner()),
        Ok(PanelVisibility::Shown)
    ) {
        // Bite greets the click (desktop) or rides in with the popover
        // (tray only); both windows listen.
        let _ = app.emit("tray-opened", ());
    }
}

/// Toggles the usage panel from the pet context menu's panel item.
///
/// Menu events arrive on the app-wide handler with no invoking window, so the
/// overlay is looked up by label — it is the only window the menu pops from
/// (`show_pet_menu` is overlay-authorized). Failures are logged and swallowed:
/// a menu click has no caller left to report to.
pub fn toggle_panel_from_menu(app: &AppHandle) {
    let (Some(overlay), Some(panel)) = (
        app.get_webview_window("overlay"),
        app.get_webview_window("panel"),
    ) else {
        eprintln!("pet menu could not toggle the panel: window missing");
        return;
    };
    if let Some(anchor) = app.try_state::<PanelAnchor>() {
        anchor.use_bite();
    }
    let gate = app.state::<PanelLayoutGate>();
    if apply_panel_toggle(&overlay, &panel, app, gate.inner()).is_err() {
        eprintln!("pet menu could not toggle the panel");
    }
}

/// Pops the native pet context menu at the cursor.
///
/// The menu is rebuilt per right-click so the panel item's label always
/// reflects the toggle its click would perform. Item clicks arrive through the
/// app-wide menu handler in `lib.rs`; the renderer only ever requests the
/// popup, so the overlay's command authority stays read-only plus gestures.
#[tauri::command]
pub fn show_pet_menu(
    window: tauri::WebviewWindow,
    app: AppHandle,
    gate: State<'_, PanelLayoutGate>,
) -> Result<(), IpcError> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};

    authorize(&window, NativeCommand::ShowPetMenu)?;
    // A missing panel window must not take "Hide pet" and "Quit CacheBite"
    // down with it — those items are exactly why the menu exists. The label
    // falls back to the Show toggle; a click then goes through
    // `toggle_panel_from_menu`, which logs its own lookup failure.
    let panel_label = app
        .get_webview_window("panel")
        .map(|panel| pet_menu_panel_label(pending_panel_toggle(&panel, gate.inner())))
        .unwrap_or(pet_menu_panel_label(PanelToggle::Show));
    let panel_item = MenuItem::with_id(
        &app,
        PET_MENU_TOGGLE_PANEL_ID,
        panel_label,
        true,
        None::<&str>,
    )
    .map_err(|_| IpcError::MenuUnavailable)?;
    // The accelerator is display-only here — the combination itself is claimed
    // globally at startup (`register_default_hotkey`). Reusing the constant
    // keeps the hint from drifting away from the real binding.
    let hide_item = MenuItem::with_id(
        &app,
        PET_MENU_HIDE_PET_ID,
        "Hide pet",
        true,
        Some(DEFAULT_HIDE_SHOW_HOTKEY),
    )
    .map_err(|_| IpcError::MenuUnavailable)?;
    let separator = PredefinedMenuItem::separator(&app).map_err(|_| IpcError::MenuUnavailable)?;
    let quit_item = MenuItem::with_id(&app, PET_MENU_QUIT_ID, "Quit CacheBite", true, None::<&str>)
        .map_err(|_| IpcError::MenuUnavailable)?;
    let menu = Menu::with_items(&app, &[&panel_item, &hide_item, &separator, &quit_item])
        .map_err(|_| IpcError::MenuUnavailable)?;
    window
        .popup_menu(&menu)
        .map_err(|_| IpcError::MenuUnavailable)
}

#[tauri::command]
pub fn resize_panel(
    window: tauri::WebviewWindow,
    app: AppHandle,
    gate: State<'_, PanelLayoutGate>,
    anchor: State<'_, PanelAnchor>,
    height: f64,
) -> Result<(), IpcError> {
    authorize(&window, NativeCommand::ResizePanel)?;
    if !height.is_finite() || height <= 0.0 {
        return Err(IpcError::InvalidPanelSize);
    }
    anchor.set_panel_height(height.ceil());
    let panel = app
        .get_webview_window("panel")
        .ok_or(IpcError::PanelUnavailable)?;
    let overlay = app
        .get_webview_window("overlay")
        .ok_or(IpcError::PanelUnavailable)?;
    position_panel(&overlay, &panel)?;
    // The measurement this resize carries is what toggle_panel was waiting for.
    if gate.awaiting_layout.swap(false, Ordering::SeqCst) {
        reveal_panel(&panel)?;
    }
    Ok(())
}

#[tauri::command]
pub fn hide_panel(
    window: tauri::WebviewWindow,
    gate: State<'_, PanelLayoutGate>,
) -> Result<(), IpcError> {
    authorize(&window, NativeCommand::HidePanel)?;
    conceal_panel(&window, gate.inner())
}

#[tauri::command]
pub fn quit(window: tauri::WebviewWindow, app: AppHandle) -> Result<(), IpcError> {
    authorize(&window, NativeCommand::Quit)?;
    app.exit(0);
    Ok(())
}

pub fn emit_provider_states(app: &AppHandle, service: &RefreshService) {
    for provider in [Provider::Claude, Provider::Codex, Provider::Antigravity] {
        let app = app.clone();
        let mut states = service.subscribe(provider);
        tauri::async_runtime::spawn(async move {
            while states.changed().await.is_ok() {
                let state: ProviderStateDto = states.borrow_and_update().clone().into();
                #[cfg(debug_assertions)]
                {
                    let session = state.snapshot.as_ref().and_then(|snapshot| {
                        snapshot
                            .session
                            .as_ref()
                            .map(|window| (window.used_percent, window.window_minutes))
                    });
                    let weekly = state.snapshot.as_ref().and_then(|snapshot| {
                        snapshot
                            .weekly
                            .as_ref()
                            .map(|window| (window.used_percent, window.window_minutes))
                    });
                    eprintln!(
                        "[CacheBite:{:?}] emit has_snapshot={} session={session:?} weekly={weekly:?} fail={:?} unavailable={:?} expired={} reset_pending={} rev={}",
                        state.provider,
                        state.snapshot.is_some(),
                        state.failure_class,
                        state.unavailable_reason,
                        state.expired,
                        state.reset_pending,
                        state.revision,
                    );
                }
                if app.emit(PROVIDER_STATE_EVENT, state).is_err() {
                    break;
                }
            }
        });
    }
}

#[cfg(test)]
mod pet_menu_copy_tests {
    use super::{pet_menu_panel_label, PanelToggle};

    #[test]
    fn panel_label_matches_the_toggle_the_click_performs() {
        assert_eq!(pet_menu_panel_label(PanelToggle::Hide), "Hide usage panel");
        assert_eq!(pet_menu_panel_label(PanelToggle::Show), "Show usage panel");
    }
}

#[cfg(test)]
mod settings_effect_tests {
    use std::cell::RefCell;
    use std::io;

    use super::{persist_and_apply_settings, IpcError, Settings};

    fn settings(start_at_login: bool) -> Settings {
        Settings {
            start_at_login,
            ..Settings::default()
        }
    }

    #[test]
    fn an_unchanged_autostart_value_is_never_reapplied() {
        let previous = settings(true);
        let next = Settings {
            bubble_enabled: false,
            ..settings(true)
        };
        let autostart_calls = RefCell::new(0);

        let result = persist_and_apply_settings(
            &previous,
            &next,
            |_| Ok(()),
            |_| {
                *autostart_calls.borrow_mut() += 1;
                Ok(())
            },
        );

        assert_eq!(result, Ok(()));
        assert_eq!(*autostart_calls.borrow(), 0);
    }

    #[test]
    fn failed_side_effect_restores_previous_persisted_settings() {
        let previous = settings(false);
        let next = settings(true);
        let saved = RefCell::new(Vec::new());

        let result = persist_and_apply_settings(
            &previous,
            &next,
            |value| {
                saved.borrow_mut().push(value.clone());
                Ok(())
            },
            |_| Err(()),
        );

        assert_eq!(result, Err(IpcError::ServiceUnavailable));
        assert_eq!(&*saved.borrow(), &[next, previous]);
    }

    #[test]
    fn persistence_compensation_failure_is_reported_as_rollback_failure() {
        let previous = settings(false);
        let next = settings(true);
        let save_calls = RefCell::new(0);

        let result = persist_and_apply_settings(
            &previous,
            &next,
            |_| {
                let mut calls = save_calls.borrow_mut();
                *calls += 1;
                if *calls == 1 {
                    Ok(())
                } else {
                    Err(io::Error::other("synthetic rollback failure"))
                }
            },
            |_| Err(()),
        );

        assert_eq!(result, Err(IpcError::SettingsRollbackFailed));
        assert_eq!(*save_calls.borrow(), 2);
    }
}
