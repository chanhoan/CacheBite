//! The Windows taskbar island: Minimal's tray mirror drawn *inside* the
//! taskbar, beside the notification area, the way macOS shows it in the menu
//! bar. The Windows tray itself can only show a 16 px icon and a tooltip.
//!
//! The island is a small always-on-top window *owned* by the taskbar
//! (`Shell_TrayWnd`), so it stays above it. It is deliberately not a child of
//! the taskbar: WebView2 parented into another process's window paints but
//! never receives pointer input. A monitor follows the taskbar (moves, a
//! restarted Explorer, auto-hide) and hides the island over fullscreen apps.
//! When no taskbar can be found the tray icon comes back instead.
//!
//! Other platforms compile the same API as no-ops, so callers stay
//! unconditional.

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, Manager};

use crate::refresh::ipc::{authorize, IpcError};
use crate::window::NativeCommand;

pub const LABEL: &str = "island";

/// Logical window width without and with the Tray extra number. The window is
/// transparent; the visible item sizes to its text and hugs the right edge,
/// so `100%` fits as well as `4%`.
#[cfg(any(windows, test))]
const WIDTH: f64 = 84.0;
#[cfg(any(windows, test))]
const WIDTH_WITH_EXTRA: f64 = 124.0;
#[cfg(windows)]
const HEIGHT: f64 = 32.0;
/// Logical gap between the island and the notification area.
#[cfg(windows)]
const GAP: f64 = 8.0;

#[derive(Default)]
pub struct IslandState {
    /// Minimal is on, so the island should be on screen when it can be.
    wanted: AtomicBool,
    /// The island is attached and showing (the tray icon steps aside).
    active: AtomicBool,
}

impl IslandState {
    /// Updates whether the island is actively standing in for the native tray
    /// icon. Returns `Some(tray_icon_visible)` whenever `active` changes so the
    /// caller can hide or restore the native icon.
    #[cfg(any(windows, test))]
    fn apply_ready(&self, island_ready: bool) -> Option<bool> {
        let wanted = self.wanted.load(Ordering::SeqCst);
        let next = wanted && island_ready;
        (self.active.swap(next, Ordering::SeqCst) != next).then_some(wanted && !next)
    }
}

/// Places the island inside a horizontal taskbar just left of its notification
/// area. Returns `None` when notification bounds are missing, the taskbar is
/// vertical (not wider than tall), or the island would not fit before the
/// notification area.
#[cfg(any(windows, test))]
fn place_in_taskbar(
    bar: (i32, i32, i32, i32),
    notify_left: Option<i32>,
    width: i32,
    height: i32,
    gap: i32,
) -> Option<(i32, i32)> {
    let notify_left = notify_left?;
    let (left, top, right, bottom) = bar;
    let bar_width = right.checked_sub(left)?;
    let bar_height = bottom.checked_sub(top)?;
    if bar_width <= 0 || bar_height <= 0 || bar_height >= bar_width {
        return None;
    }
    if notify_left <= left || notify_left > right {
        return None;
    }
    let x = notify_left.checked_sub(width)?.checked_sub(gap)?;
    if x < left {
        return None;
    }
    let y = top + (bar_height - height) / 2;
    Some((x, y))
}

/// Whether the island is currently standing in for the tray icon.
pub fn active(app: &AppHandle) -> bool {
    app.try_state::<IslandState>()
        .is_some_and(|state| state.active.load(Ordering::SeqCst))
}

/// Records whether Minimal is on; the monitor applies it on its next tick,
/// and this applies it at once so a settings change feels immediate.
pub fn sync(app: &AppHandle, minimal: bool) {
    if let Some(state) = app.try_state::<IslandState>() {
        state.wanted.store(minimal, Ordering::SeqCst);
    }
    #[cfg(windows)]
    platform::tick(app);
}

/// Keeps the island pressed while its popover is open, like a menu-bar extra,
/// and lets the panel arm its next open animation while it is hidden.
pub fn panel_visibility(app: &AppHandle, open: bool) {
    use tauri::Emitter;
    let _ = app.emit_to(LABEL, "panel-visibility", open);
    let _ = app.emit_to("panel", "panel-visibility", open);
}

/// Points the popover's anchor at what the current style shows: the island or
/// tray icon in Minimal, Bite otherwise. Called on every style change, so the
/// next open (or `‹ Back` after the change) lands in the right place.
pub fn anchor_for_style(app: &AppHandle) {
    let Some(anchor) = app.try_state::<crate::refresh::placement::PanelAnchor>() else {
        return;
    };
    let minimal = app
        .try_state::<IslandState>()
        .is_some_and(|state| state.wanted.load(Ordering::SeqCst));
    match minimal
        .then(|| rect(app).or_else(|| crate::tray::icon_rect(app)))
        .flatten()
    {
        Some(tray) => anchor.use_tray(tray),
        None => anchor.use_bite(),
    }
}

fn window_rect(window: &tauri::WebviewWindow) -> Option<crate::window::Rect> {
    let position = window.outer_position().ok()?;
    let size = window.outer_size().ok()?;
    Some(crate::window::Rect {
        x: f64::from(position.x),
        y: f64::from(position.y),
        width: f64::from(size.width),
        height: f64::from(size.height),
    })
}

/// The island's click: toggles the popover anchored to the island.
#[tauri::command]
pub fn click_island(window: tauri::WebviewWindow, app: AppHandle) -> Result<(), IpcError> {
    authorize(&window, NativeCommand::ClickIsland)?;
    let rect = window_rect(&window).ok_or(IpcError::PanelUnavailable)?;
    crate::refresh::ipc::toggle_panel_from_tray(&app, rect);
    Ok(())
}

/// The island's screen rect in physical pixels, when it is showing — the
/// hotkey opens the popover from here in the tray-only mode.
pub fn rect(app: &AppHandle) -> Option<crate::window::Rect> {
    if !active(app) {
        return None;
    }
    window_rect(&app.get_webview_window(LABEL)?)
}

/// Creates the hidden island window and starts its monitor (Windows only).
pub fn install(app: &AppHandle) -> tauri::Result<()> {
    app.manage(IslandState::default());
    #[cfg(windows)]
    platform::install(app)?;
    Ok(())
}

/// Logical width for the current tray status.
#[cfg(any(windows, test))]
pub fn width_for(extra: &str) -> f64 {
    if extra.is_empty() {
        WIDTH
    } else {
        WIDTH_WITH_EXTRA
    }
}

#[cfg(windows)]
mod platform {
    use std::sync::atomic::Ordering;
    use std::time::Duration;

    use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
    use windows_sys::Win32::{
        Foundation::{GetLastError, SetLastError, HWND, RECT},
        UI::WindowsAndMessaging::{
            FindWindowExW, FindWindowW, GetWindowLongPtrW, GetWindowRect, SetWindowLongPtrW,
            SetWindowPos, GWLP_HWNDPARENT, HWND_TOPMOST, SWP_NOACTIVATE,
        },
    };

    use super::{IslandState, GAP, HEIGHT, LABEL};

    const MONITOR_INTERVAL: Duration = Duration::from_secs(1);

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(Some(0)).collect()
    }

    fn rect_of(hwnd: HWND) -> Option<RECT> {
        let mut rect = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        // SAFETY: `rect` is a valid out-pointer; a stale HWND returns 0.
        (unsafe { GetWindowRect(hwnd, &mut rect) } != 0).then_some(rect)
    }

    /// The primary taskbar and the left edge of its notification area.
    /// Returns `None` for the notification edge when `TrayNotifyWnd` cannot be
    /// located so the island never falls back onto the clock or tray controls.
    fn taskbar() -> Option<(HWND, RECT, Option<i32>)> {
        // SAFETY: lookups by class name; null results are checked.
        unsafe {
            let bar = FindWindowW(wide("Shell_TrayWnd").as_ptr(), std::ptr::null());
            if bar.is_null() {
                return None;
            }
            let bar_rect = rect_of(bar)?;
            let notify = FindWindowExW(
                bar,
                std::ptr::null_mut(),
                wide("TrayNotifyWnd").as_ptr(),
                std::ptr::null(),
            );
            let notify_left = if notify.is_null() {
                None
            } else {
                rect_of(notify).map(|rect| rect.left)
            };
            Some((bar, bar_rect, notify_left))
        }
    }

    pub fn install(app: &AppHandle) -> tauri::Result<()> {
        WebviewWindowBuilder::new(
            app,
            LABEL,
            WebviewUrl::App("index.html?window=island".into()),
        )
        .title("CacheBite")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .resizable(false)
        .focused(false)
        .visible(false)
        .inner_size(super::WIDTH, HEIGHT)
        .build()?;
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                tick(&app);
                tokio::time::sleep(MONITOR_INTERVAL).await;
            }
        });
        Ok(())
    }

    /// One monitor step: attach, place, show or hide, and hand the tray icon
    /// back whenever the island cannot stand in for it.
    pub fn tick(app: &AppHandle) {
        let Some(state) = app.try_state::<IslandState>() else {
            return;
        };
        let Some(window) = app.get_webview_window(LABEL) else {
            set_active(app, &state, false);
            return;
        };
        let wanted = state.wanted.load(Ordering::SeqCst);
        let placement = wanted
            .then(taskbar)
            .flatten()
            .filter(|_| !crate::window::foreground_window_is_fullscreen());
        let Some((bar, bar_rect, notify_left)) = placement else {
            let _ = window.hide();
            set_active(app, &state, false);
            return;
        };
        let Ok(hwnd) = window.hwnd() else {
            let _ = window.hide();
            set_active(app, &state, false);
            return;
        };
        let scale = window.scale_factor().unwrap_or(1.0);
        let extra = app
            .try_state::<crate::tray::TrayStatusState>()
            .and_then(|status| status.0.lock().ok().map(|latest| latest.extra.clone()))
            .unwrap_or_default();
        let width = (super::width_for(&extra) * scale).round() as i32;
        let height = (HEIGHT * scale).round() as i32;
        let gap = (GAP * scale).round() as i32;
        let Some((x, y)) = super::place_in_taskbar(
            (bar_rect.left, bar_rect.top, bar_rect.right, bar_rect.bottom),
            notify_left,
            width,
            height,
            gap,
        ) else {
            let _ = window.hide();
            set_active(app, &state, false);
            return;
        };
        let hwnd = hwnd.0;
        // SAFETY: both HWNDs are live; owning by the taskbar keeps the island
        // above it, and a restarted Explorer is picked up by re-owning each tick.
        let placed = unsafe {
            let owned = if GetWindowLongPtrW(hwnd, GWLP_HWNDPARENT) != bar as isize {
                SetLastError(0);
                SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, bar as isize) != 0 || GetLastError() == 0
            } else {
                true
            };
            owned && SetWindowPos(hwnd, HWND_TOPMOST, x, y, width, height, SWP_NOACTIVATE) != 0
        };
        let shown = placed
            && (window.is_visible().unwrap_or(false)
                || (window.show().is_ok() && window.is_visible().unwrap_or(false)));
        if !shown {
            let _ = window.hide();
        }
        set_active(app, &state, shown);
    }

    fn set_active(app: &AppHandle, state: &IslandState, island_ready: bool) {
        if let Some(icon_visible) = state.apply_ready(island_ready) {
            crate::tray::set_icon_visible(app, icon_visible);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_island_grows_only_when_a_tray_extra_is_shown() {
        assert_eq!(width_for(""), WIDTH);
        assert!(width_for("23%") > WIDTH);
    }

    #[test]
    fn place_in_taskbar_rejects_missing_notification_bounds_and_vertical_or_tight_bars() {
        // Normal horizontal bottom taskbar: fits to the left of TrayNotifyWnd.
        assert_eq!(
            place_in_taskbar((0, 1032, 1920, 1080), Some(1700), 84, 32, 8),
            Some((1608, 1040)),
        );
        // Negative-coordinate horizontal taskbar still places cleanly.
        assert_eq!(
            place_in_taskbar((-1920, 1032, 0, 1080), Some(-220), 124, 32, 8),
            Some((-352, 1040)),
        );
        // Missing notification bounds must not fall back to the taskbar's right edge.
        assert_eq!(
            place_in_taskbar((0, 1032, 1920, 1080), None, 84, 32, 8),
            None
        );
        // Narrow vertical taskbar has no guaranteed horizontal slot.
        assert_eq!(
            place_in_taskbar((0, 0, 80, 1080), Some(80), 84, 32, 8),
            None,
        );
        // Even a wider vertical taskbar (taller than wide) is rejected.
        assert_eq!(
            place_in_taskbar((0, 0, 200, 1080), Some(200), 84, 32, 8),
            None,
        );
        // Horizontal bar where the island would extend past the bar's left edge.
        assert_eq!(
            place_in_taskbar((0, 1032, 1920, 1080), Some(90), 84, 32, 8),
            None,
        );
    }

    #[test]
    fn island_state_keeps_icon_visible_on_failed_show_and_restores_it_after_window_loss() {
        let state = IslandState::default();
        state.wanted.store(true, Ordering::SeqCst);

        // Failed placement/show never activates the island or hides the tray icon.
        assert_eq!(state.apply_ready(false), None);
        assert!(!state.active.load(Ordering::SeqCst));

        // Successful show activates the island and hides the native tray icon.
        assert_eq!(state.apply_ready(true), Some(false));
        assert!(state.active.load(Ordering::SeqCst));

        // Subsequent loss of the island window (or failed show) clears active
        // and restores the native tray icon while Minimal is still selected.
        assert_eq!(state.apply_ready(false), Some(true));
        assert!(!state.active.load(Ordering::SeqCst));

        // Turning Minimal off clears active and leaves the tray icon hidden.
        assert_eq!(state.apply_ready(true), Some(false));
        state.wanted.store(false, Ordering::SeqCst);
        assert_eq!(state.apply_ready(false), Some(false));
        assert!(!state.active.load(Ordering::SeqCst));
    }
}
