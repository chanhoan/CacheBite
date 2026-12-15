use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
pub struct Size {
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Display {
    pub id: String,
    pub bounds: Rect,
    pub scale_factor: f64,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum CapabilityDiagnostic {
    Available,
    Unavailable { reason: &'static str },
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct PlatformCapabilities {
    pub os: &'static str,
    pub always_on_top: CapabilityDiagnostic,
    pub fullscreen_detection: CapabilityDiagnostic,
    pub autostart: CapabilityDiagnostic,
    pub hide_show_hotkey: CapabilityDiagnostic,
}

/// The startup registration result for [`DEFAULT_HIDE_SHOW_HOTKEY`], managed so
/// `get_platform_capabilities` can report a conflict without the settings file
/// ever recording one.
pub struct HideShowHotkeyCapability(pub CapabilityDiagnostic);

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq)]
#[serde(tag = "command", content = "enabled", rename_all = "snake_case")]
pub enum WindowCommand {
    ShowPet,
    HidePet,
    ShowPanel,
    HidePanel,
    SetAlwaysOnTop(bool),
    SetTaskbarVisibility(bool),
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum NativeCommand {
    GetCollectorMode,
    GetProviderStates,
    GetHostMetrics,
    GetSettings,
    GetPetPackage,
    GetPlatformCapabilities,
    SavePosition,
    RefreshProvider,
    UpdateSettings,
    TogglePanel,
    OpenPanel,
    FitOverlay,
    UpdateTray,
    ShowPetMenu,
    ResizePanel,
    HidePanel,
    Quit,
    GetUpdateState,
    CheckForUpdate,
    InstallUpdate,
    GetTrayStatus,
    ClickIsland,
    ReanchorPanel,
}

pub fn command_allowed(window_label: &str, command: NativeCommand) -> bool {
    match window_label {
        "overlay" => matches!(
            command,
            NativeCommand::GetCollectorMode
                | NativeCommand::GetProviderStates
                | NativeCommand::GetHostMetrics
                | NativeCommand::GetSettings
                | NativeCommand::GetPetPackage
                | NativeCommand::GetPlatformCapabilities
                | NativeCommand::SavePosition
                | NativeCommand::TogglePanel
                | NativeCommand::ShowPetMenu
                // Bite's own gestures and footprint: a click opens the popover,
                // the measured content sizes the window, and Minimal's tightest
                // limit is mirrored to the tray.
                | NativeCommand::OpenPanel
                | NativeCommand::FitOverlay
                | NativeCommand::UpdateTray
        ),
        "panel" => matches!(
            command,
            NativeCommand::GetCollectorMode
                | NativeCommand::GetProviderStates
                | NativeCommand::GetHostMetrics
                | NativeCommand::GetSettings
                | NativeCommand::GetPetPackage
                | NativeCommand::GetPlatformCapabilities
                | NativeCommand::RefreshProvider
                | NativeCommand::UpdateSettings
                | NativeCommand::ResizePanel
                | NativeCommand::HidePanel
                | NativeCommand::Quit
                // The update notice and the Settings check live in the panel,
                // so the overlay has no reason to reach any of these.
                | NativeCommand::GetUpdateState
                | NativeCommand::CheckForUpdate
                | NativeCommand::InstallUpdate
                // `‹ Back` after a style change re-opens the popover at its
                // new anchor.
                | NativeCommand::ReanchorPanel
        ),
        // The Windows taskbar island only draws the tray status and reports
        // its own click; it can read nothing else and change nothing else.
        "island" => matches!(
            command,
            NativeCommand::GetTrayStatus | NativeCommand::ClickIsland
        ),
        _ => false,
    }
}

/// What a pet double-click must do for a panel in the given state.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum PanelToggle {
    /// On screen, or on its way there: hide it. CacheBite keeps running and
    /// keeps polling.
    Hide,
    /// Off screen: anchor it and arm the layout gate, so the reveal waits for
    /// the renderer to measure its content height.
    Show,
}

/// A reveal that is still waiting for the renderer counts as visible.
///
/// `show()` is deferred until the renderer reports its height, or until the
/// grace timer fires, so for a moment the panel reports `is_visible() == false`
/// while already being on its way to the screen. Reading visibility alone would
/// make a second double-click inside that window arm the reveal a second time
/// instead of cancelling it — the panel would appear right after the gesture
/// meant to dismiss it.
pub fn panel_toggle(visible: bool, reveal_pending: bool) -> PanelToggle {
    if visible || reveal_pending {
        PanelToggle::Hide
    } else {
        PanelToggle::Show
    }
}

/// Stable ids for the pet context menu items. The popup is built per
/// right-click in `refresh::ipc`, but the click events arrive through the
/// app-wide menu handler in `lib.rs` — shared constants keep the two ends of
/// that seam from drifting apart.
pub const PET_MENU_TOGGLE_PANEL_ID: &str = "pet-menu-toggle-panel";
pub const PET_MENU_HIDE_PET_ID: &str = "pet-menu-hide-pet";
pub const PET_MENU_QUIT_ID: &str = "pet-menu-quit";

/// What a clicked pet-menu item must do.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum PetMenuAction {
    TogglePanel,
    HidePet,
    Quit,
}

/// Maps a menu event id to its action, or `None` for ids the pet menu does not
/// own. Pure so the dispatch stays test-covered; the `lib.rs` handler is a
/// single match with no string comparison of its own.
pub fn pet_menu_action(menu_id: &str) -> Option<PetMenuAction> {
    match menu_id {
        PET_MENU_TOGGLE_PANEL_ID => Some(PetMenuAction::TogglePanel),
        PET_MENU_HIDE_PET_ID => Some(PetMenuAction::HidePet),
        PET_MENU_QUIT_ID => Some(PetMenuAction::Quit),
        _ => None,
    }
}

/// The one hide/show combination CacheBite claims. `CommandOrControl` is Tauri's
/// cross-platform token: Cmd on macOS, Ctrl on Windows and Linux.
///
/// It is deliberately not user-configurable. A stored binding could record
/// itself as disabled, which is how a single failed registration used to become
/// permanent — the settings file kept a `null` no migration would ever undo.
pub const DEFAULT_HIDE_SHOW_HOTKEY: &str = "CommandOrControl+Shift+H";

/// Maps a global-shortcut registration outcome to the capability the settings
/// panel reports.
///
/// Split from the Tauri call so both branches are covered by tests. The call
/// site is left as a single expression with no conditional of its own, which is
/// what keeps an inverted or missing mapping from being introduced there.
pub fn hide_show_hotkey_capability<E>(registration: Result<(), E>) -> CapabilityDiagnostic {
    if registration.is_err() {
        eprintln!("failed to register the hide/show shortcut; another application may own it");
    }
    capability(
        registration.is_ok(),
        "another application already owns this shortcut",
    )
}

/// Whether the overlay should be shown again when fullscreen ends. `false` when
/// the user explicitly hid it via the hide/show hotkey, or when Bite lives in
/// the tray (Minimal → Tray only) — fullscreen exiting must not reverse either.
pub fn should_restore_overlay_after_fullscreen(user_hidden: bool, tray_only: bool) -> bool {
    !user_hidden && !tray_only
}

/// Whether Bite leaves the desktop for the tray. Linux delivers no tray clicks,
/// so there the tray could never bring Bite back and the setting is ignored.
pub fn tray_only_active(minimal: bool, tray_only_mode: bool, os: &str) -> bool {
    minimal && tray_only_mode && os != "linux"
}

/// Where the hide/show hotkey routes while Minimal → Tray only is active.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum TrayOnlyHotkeyTarget {
    /// Toggle the popover anchored to the taskbar island or native tray icon
    /// and emit the tray-opened greeting.
    Tray(Rect),
    /// Neither tray rect is reported by the OS; fall back to the pet toggle.
    PetFallback,
}

/// Routes the hide/show hotkey in Tray only mode: prefer the active taskbar
/// island, then the native tray icon rect when available, and fall back to the
/// hidden pet only when neither rect exists.
pub fn tray_only_hotkey_target(
    island_rect: Option<Rect>,
    tray_icon_rect: Option<Rect>,
) -> TrayOnlyHotkeyTarget {
    match island_rect.or(tray_icon_rect) {
        Some(rect) => TrayOnlyHotkeyTarget::Tray(rect),
        None => TrayOnlyHotkeyTarget::PetFallback,
    }
}

pub trait PlatformWindowAdapter {
    fn execute(&mut self, command: WindowCommand) -> Result<CapabilityDiagnostic, PlatformError>;
    fn displays(&self) -> Result<Vec<Display>, PlatformError>;
    fn fullscreen_active(&self) -> Result<bool, PlatformError>;
}

impl PlatformCapabilities {
    pub fn linux_wayland(
        always_on_top: bool,
        fullscreen_detection: bool,
        hide_show_hotkey: bool,
    ) -> Self {
        Self {
            os: "linux",
            always_on_top: capability(always_on_top, "compositor does not permit always-on-top"),
            fullscreen_detection: capability(
                fullscreen_detection,
                "compositor does not expose fullscreen detection",
            ),
            autostart: CapabilityDiagnostic::Available,
            hide_show_hotkey: capability(
                hide_show_hotkey,
                "compositor does not permit a global shortcut",
            ),
        }
    }
}

pub(crate) fn platform_os(os: &str) -> &'static str {
    match os {
        "macos" => "macos",
        "windows" => "windows",
        "linux" => "linux",
        _ => "linux",
    }
}

fn capability(available: bool, reason: &'static str) -> CapabilityDiagnostic {
    if available {
        CapabilityDiagnostic::Available
    } else {
        CapabilityDiagnostic::Unavailable { reason }
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RuntimeState {
    pub collection_revision: u64,
    pub fullscreen: bool,
    pub overlay_visible: bool,
    pub panel_visible: bool,
}

pub fn apply_fullscreen(state: &RuntimeState, fullscreen: bool) -> RuntimeState {
    RuntimeState {
        fullscreen,
        overlay_visible: !fullscreen,
        panel_visible: if fullscreen {
            false
        } else {
            state.panel_visible
        },
        ..state.clone()
    }
}

pub fn rect_covers_monitor(window: Rect, monitor: Rect) -> bool {
    const TOLERANCE: f64 = 2.0;
    (window.x - monitor.x).abs() <= TOLERANCE
        && (window.y - monitor.y).abs() <= TOLERANCE
        && (window.width - monitor.width).abs() <= TOLERANCE
        && (window.height - monitor.height).abs() <= TOLERANCE
}

#[cfg(windows)]
pub fn foreground_window_is_fullscreen() -> bool {
    use core::ffi::c_void;

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct WinRect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }
    #[repr(C)]
    #[derive(Default)]
    struct MonitorInfo {
        size: u32,
        monitor: WinRect,
        work: WinRect,
        flags: u32,
    }
    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> *mut c_void;
        fn GetShellWindow() -> *mut c_void;
        fn IsWindowVisible(window: *mut c_void) -> i32;
        fn GetWindowRect(window: *mut c_void, rect: *mut WinRect) -> i32;
        fn MonitorFromWindow(window: *mut c_void, flags: u32) -> *mut c_void;
        fn GetMonitorInfoW(monitor: *mut c_void, info: *mut MonitorInfo) -> i32;
    }

    const MONITOR_DEFAULT_TO_NEAREST: u32 = 2;
    let (window, monitor) = unsafe {
        let handle = GetForegroundWindow();
        if handle.is_null() || handle == GetShellWindow() || IsWindowVisible(handle) == 0 {
            return false;
        }
        let mut window = WinRect::default();
        if GetWindowRect(handle, &mut window) == 0 {
            return false;
        }
        let monitor_handle = MonitorFromWindow(handle, MONITOR_DEFAULT_TO_NEAREST);
        let mut monitor = MonitorInfo {
            size: std::mem::size_of::<MonitorInfo>() as u32,
            ..MonitorInfo::default()
        };
        if monitor_handle.is_null() || GetMonitorInfoW(monitor_handle, &mut monitor) == 0 {
            return false;
        }
        (window, monitor.monitor)
    };
    let rect = |value: WinRect| Rect {
        x: f64::from(value.left),
        y: f64::from(value.top),
        width: f64::from(value.right - value.left),
        height: f64::from(value.bottom - value.top),
    };
    rect_covers_monitor(rect(window), rect(monitor))
}

pub fn synchronize_fullscreen(
    adapter: &mut impl PlatformWindowAdapter,
    state: &RuntimeState,
) -> Result<RuntimeState, PlatformError> {
    let fullscreen = adapter.fullscreen_active()?;
    let next = apply_fullscreen(state, fullscreen);
    if fullscreen {
        adapter.execute(WindowCommand::HidePet)?;
        adapter.execute(WindowCommand::HidePanel)?;
    } else if state.fullscreen {
        adapter.execute(WindowCommand::ShowPet)?;
    }
    Ok(next)
}

pub fn recover_position(
    adapter: &impl PlatformWindowAdapter,
    saved: Point,
    size: Size,
) -> Result<Point, PlatformError> {
    clamp_window(saved, size, &adapter.displays()?).ok_or(PlatformError::OperationFailed)
}

pub fn panel_position(
    adapter: &impl PlatformWindowAdapter,
    pet: Rect,
    panel: Size,
    gap: f64,
) -> Result<Point, PlatformError> {
    let displays = adapter.displays()?;
    let display = nearest_display(Point { x: pet.x, y: pet.y }, &displays)
        .ok_or(PlatformError::OperationFailed)?;
    let placed = place_toward_center(pet, panel, display.bounds, gap, PLACEMENT_MARGIN).rect;
    Ok(Point {
        x: placed.x,
        y: placed.y,
    })
}

#[derive(Debug, thiserror::Error)]
pub enum PlatformError {
    #[error("platform operation failed")]
    OperationFailed,
}

pub trait AutostartAdapter {
    fn capability(&self) -> CapabilityDiagnostic;
    fn is_enabled(&self) -> Result<bool, PlatformError>;
    fn set_enabled(&mut self, enabled: bool) -> Result<(), PlatformError>;
}

pub struct UnsupportedAutostart;

impl AutostartAdapter for UnsupportedAutostart {
    fn capability(&self) -> CapabilityDiagnostic {
        CapabilityDiagnostic::Unavailable {
            reason: "autostart integration is unavailable on this build",
        }
    }
    fn is_enabled(&self) -> Result<bool, PlatformError> {
        Ok(false)
    }
    fn set_enabled(&mut self, _enabled: bool) -> Result<(), PlatformError> {
        Err(PlatformError::OperationFailed)
    }
}

pub fn set_autostart(
    adapter: &mut impl AutostartAdapter,
    enabled: bool,
) -> Result<CapabilityDiagnostic, PlatformError> {
    let capability = adapter.capability();
    if !matches!(capability, CapabilityDiagnostic::Available) {
        return Ok(capability);
    }
    if adapter.is_enabled()? != enabled {
        adapter.set_enabled(enabled)?;
    }
    Ok(CapabilityDiagnostic::Available)
}

pub fn logical_to_physical(point: Point, scale_factor: f64) -> Result<Point, PlatformError> {
    valid_scale(scale_factor)?;
    valid_point(point)?;
    Ok(Point {
        x: point.x * scale_factor,
        y: point.y * scale_factor,
    })
}

pub fn physical_to_logical(point: Point, scale_factor: f64) -> Result<Point, PlatformError> {
    valid_scale(scale_factor)?;
    valid_point(point)?;
    Ok(Point {
        x: point.x / scale_factor,
        y: point.y / scale_factor,
    })
}

fn valid_scale(scale_factor: f64) -> Result<(), PlatformError> {
    if scale_factor.is_finite() && scale_factor > 0.0 {
        Ok(())
    } else {
        Err(PlatformError::OperationFailed)
    }
}

fn valid_point(point: Point) -> Result<(), PlatformError> {
    if point.x.is_finite() && point.y.is_finite() {
        Ok(())
    } else {
        Err(PlatformError::OperationFailed)
    }
}

pub fn nearest_display(point: Point, displays: &[Display]) -> Option<&Display> {
    displays
        .iter()
        .filter(|display| valid_rect(display.bounds))
        .min_by(|a, b| {
            distance_squared(point, a.bounds).total_cmp(&distance_squared(point, b.bounds))
        })
}

pub fn clamp_window(position: Point, size: Size, displays: &[Display]) -> Option<Point> {
    let display = nearest_display(position, displays)?;
    Some(clamp_to_rect(position, size, display.bounds))
}

/// Gap kept between any v2 surface and the work-area edge (Placement rule 4),
/// in logical pixels. Callers scale it by the monitor factor.
pub const PLACEMENT_MARGIN: f64 = 8.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum HorizontalSide {
    Left,
    Right,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum VerticalSide {
    Up,
    Down,
}

/// Where a surface landed and which way it opened from its anchor.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Placement {
    pub rect: Rect,
    pub horizontal: HorizontalSide,
    pub vertical: VerticalSide,
}

/// How far the popover's right edge reaches past the tray item's, in logical
/// pixels (the tray artboards: 16 on macOS, 18 on Windows).
pub const TRAY_RIGHT_OVERHANG: f64 = if cfg!(target_os = "macos") {
    16.0
} else {
    18.0
};
/// Gap between the menu bar and a popover hanging below it.
pub const TRAY_GAP_BELOW: f64 = 6.0;
/// Gap between the taskbar and a popover standing above it.
pub const TRAY_GAP_ABOVE: f64 = 8.0;

/// Opens the popover from a tray item the way a menu-bar extra does: right
/// edge just past the item, hanging below a top bar or standing above a
/// bottom one, and kept inside the work area. `scale` converts the logical
/// gaps; every rect is physical.
pub fn place_by_tray(tray: Rect, size: Size, area: Rect, scale: f64) -> Placement {
    let margin = PLACEMENT_MARGIN * scale;
    let width = size.width.min(area.width - 2.0 * margin).max(0.0);
    let height = size.height.min(area.height - 2.0 * margin).max(0.0);
    let right = tray.x + tray.width + TRAY_RIGHT_OVERHANG * scale;
    let x = (right - width).clamp(area.x + margin, area.x + area.width - margin - width);
    let from_top = tray.y + tray.height / 2.0 < area.y + area.height / 2.0;
    let y = if from_top {
        area.y.max(tray.y + tray.height) + TRAY_GAP_BELOW * scale
    } else {
        (area.y + area.height).min(tray.y) - TRAY_GAP_ABOVE * scale - height
    }
    .clamp(
        area.y + margin.min(TRAY_GAP_BELOW * scale),
        area.y + area.height - height,
    );
    Placement {
        rect: Rect {
            x,
            y,
            width,
            height,
        },
        horizontal: HorizontalSide::Left,
        vertical: if from_top {
            VerticalSide::Down
        } else {
            VerticalSide::Up
        },
    }
}

/// Opens a surface beside `anchor`, toward the middle of the work area
/// (Placement rules 2–4).
///
/// An anchor in the left half opens to its right, in the bottom half upward.
/// When the preferred side lacks room for the full size the surface flips to
/// the other side; when neither fits it is clamped inside the work area less
/// `margin`. The width is never reduced — the design size is the minimum — but
/// a surface taller than the usable height is cut to it, and the renderer
/// scrolls inside.
///
/// `work_area` must be the usable region — the monitor minus taskbar, dock and
/// menu bar — not the full resolution.
pub fn place_toward_center(
    anchor: Rect,
    size: Size,
    work_area: Rect,
    gap: f64,
    margin: f64,
) -> Placement {
    let inner = inset(work_area, margin);
    let height = size.height.min(inner.height);
    let width = size.width;
    let right_x = anchor.x + anchor.width + gap;
    let left_x = anchor.x - gap - width;
    let fits_right = right_x + width <= inner.x + inner.width;
    let fits_left = left_x >= inner.x;
    let horizontal = if keeps_first(center_x(anchor) < center_x(inner), fits_right, fits_left) {
        HorizontalSide::Right
    } else {
        HorizontalSide::Left
    };
    let up_y = anchor.y + anchor.height - height;
    let down_y = anchor.y;
    let fits_up = up_y >= inner.y;
    let fits_down = down_y + height <= inner.y + inner.height;
    let vertical = if keeps_first(center_y(anchor) >= center_y(inner), fits_up, fits_down) {
        VerticalSide::Up
    } else {
        VerticalSide::Down
    };
    let x = match horizontal {
        HorizontalSide::Right => right_x,
        HorizontalSide::Left => left_x,
    };
    let y = match vertical {
        VerticalSide::Up => up_y,
        VerticalSide::Down => down_y,
    };
    finish(x, y, width, height, inner, horizontal, vertical)
}

/// Resizes the overlay around Bite: Bite keeps its place on screen and the
/// rest of the content extends wherever the renderer laid it out.
///
/// `previous` and `next` are Bite's rect relative to the window before and
/// after the layout change, in physical pixels. When the window changes size
/// the origin moves by the difference, so a layout that shifts Bite inside the
/// window (the Compact card dropping its walking room) does not shift it on
/// screen. When the size is unchanged — Bite walked inside a fixed window — the
/// origin stays put, or the window would follow Bite and the walk would show
/// as the capsule sliding instead.
///
/// The returned sides tell the renderer which way to lay the content out
/// next: toward the work-area centre from Bite (Placement rules 2 and 5).
/// Anything still outside the work area is clamped (rule 4).
pub fn fit_keeping_anchor(
    window: Rect,
    previous: Option<Rect>,
    next: Rect,
    size: Size,
    work_area: Rect,
    margin: f64,
) -> Placement {
    fit_overlay_rect(window, previous, next, size, work_area, margin, false)
}

/// Like [`fit_keeping_anchor`], for the renderer's re-layout after the sides
/// flipped (Bite dropped past the screen midpoint). The window size is often
/// unchanged, yet Bite moved to the capsule's other side, so the origin always
/// follows: unlike a walk, this move is the layout's, not Bite's.
pub fn relayout_keeping_anchor(
    window: Rect,
    previous: Option<Rect>,
    next: Rect,
    size: Size,
    work_area: Rect,
    margin: f64,
) -> Placement {
    fit_overlay_rect(window, previous, next, size, work_area, margin, true)
}

fn fit_overlay_rect(
    window: Rect,
    previous: Option<Rect>,
    next: Rect,
    size: Size,
    work_area: Rect,
    margin: f64,
    relayout: bool,
) -> Placement {
    let inner = inset(work_area, margin);
    let resized =
        (size.width - window.width).abs() >= 1.0 || (size.height - window.height).abs() >= 1.0;
    let (x, y) = match previous {
        Some(previous) if resized || relayout => (
            window.x + previous.x - next.x,
            window.y + previous.y - next.y,
        ),
        _ => (window.x, window.y),
    };
    let anchor = Rect {
        x: x + next.x,
        y: y + next.y,
        width: next.width,
        height: next.height,
    };
    let horizontal = if center_x(anchor) < center_x(inner) {
        HorizontalSide::Right
    } else {
        HorizontalSide::Left
    };
    let vertical = if center_y(anchor) >= center_y(inner) {
        VerticalSide::Up
    } else {
        VerticalSide::Down
    };
    finish(
        x,
        y,
        size.width,
        size.height.min(inner.height),
        inner,
        horizontal,
        vertical,
    )
}

/// Docks a dropped Full widget: an edge within `threshold` of the work area
/// (less `margin`) snaps flush to it, each axis on its own, so dropping near a
/// corner lands in the corner (Style-Full: "24px 안으로 끌면 자석처럼 붙음").
pub fn snap_to_corner(window: Rect, work_area: Rect, threshold: f64, margin: f64) -> Point {
    let inner = inset(work_area, margin);
    let snap = |start: f64, length: f64, lower: f64, extent: f64| {
        let upper = lower + extent - length;
        if start - lower <= threshold {
            lower
        } else if upper - start <= threshold {
            upper
        } else {
            start
        }
    };
    Point {
        x: snap(window.x, window.width, inner.x, inner.width),
        y: snap(window.y, window.height, inner.y, inner.height),
    }
}

/// Picks between two opposite sides: the preferred one unless only the other
/// fits. When neither fits the preference stands and clamping takes over.
fn keeps_first(prefers_first: bool, fits_first: bool, fits_second: bool) -> bool {
    if prefers_first {
        fits_first || !fits_second
    } else {
        fits_first && !fits_second
    }
}

fn finish(
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    inner: Rect,
    horizontal: HorizontalSide,
    vertical: VerticalSide,
) -> Placement {
    let size = Size { width, height };
    let clamped = clamp_to_rect(Point { x, y }, size, inner);
    Placement {
        rect: Rect {
            x: clamped.x,
            y: clamped.y,
            width,
            height,
        },
        horizontal,
        vertical,
    }
}

/// `rect` shrunk by `margin` on every side. A margin the rect cannot afford is
/// dropped rather than producing a negative extent.
fn inset(rect: Rect, margin: f64) -> Rect {
    if !(margin.is_finite() && margin > 0.0)
        || rect.width <= margin * 2.0
        || rect.height <= margin * 2.0
    {
        return rect;
    }
    Rect {
        x: rect.x + margin,
        y: rect.y + margin,
        width: rect.width - margin * 2.0,
        height: rect.height - margin * 2.0,
    }
}

fn center_x(rect: Rect) -> f64 {
    rect.x + rect.width / 2.0
}

fn center_y(rect: Rect) -> f64 {
    rect.y + rect.height / 2.0
}

fn clamp_to_rect(position: Point, size: Size, bounds: Rect) -> Point {
    let maximum_x = (bounds.x + bounds.width - size.width).max(bounds.x);
    let maximum_y = (bounds.y + bounds.height - size.height).max(bounds.y);
    Point {
        x: position.x.clamp(bounds.x, maximum_x),
        y: position.y.clamp(bounds.y, maximum_y),
    }
}

fn distance_squared(point: Point, rect: Rect) -> f64 {
    let dx = if point.x < rect.x {
        rect.x - point.x
    } else if point.x > rect.x + rect.width {
        point.x - rect.x - rect.width
    } else {
        0.0
    };
    let dy = if point.y < rect.y {
        rect.y - point.y
    } else if point.y > rect.y + rect.height {
        point.y - rect.y - rect.height
    } else {
        0.0
    };
    dx * dx + dy * dy
}

fn valid_rect(rect: Rect) -> bool {
    rect.x.is_finite()
        && rect.y.is_finite()
        && rect.width.is_finite()
        && rect.height.is_finite()
        && rect.width > 0.0
        && rect.height > 0.0
}

#[cfg(test)]
mod tests;
