//! Where the v2 surfaces sit on screen: the shared popover (the `panel`
//! window), the overlay as it grows and shrinks, and the Full widget's corner
//! snap. Every rule is a pure function in `window/`; this module only reads the
//! live window and monitor values and hands them over.

use std::sync::Mutex;

use serde::Serialize;
use tauri::{Manager, State};

use super::ipc::{authorize, IpcError};
use crate::{
    store::LogicalPosition,
    window::{
        fit_keeping_anchor, place_toward_center, relayout_keeping_anchor, snap_to_corner,
        HorizontalSide, NativeCommand, Placement, Rect, Size, VerticalSide, PLACEMENT_MARGIN,
    },
};

const PANEL_WIDTH_LOGICAL: f64 = 340.0;
/// Gap between Bite (or the tray icon) and the popover, in logical pixels.
const PANEL_ANCHOR_GAP_LOGICAL: f64 = 12.0;
/// Distance from a work-area edge inside which a dropped Full widget docks
/// (Style-Full: "화면 모서리 24px 안으로 끌면 자석처럼 붙음").
const FULL_SNAP_THRESHOLD_LOGICAL: f64 = 24.0;
/// Upper bound for a renderer-requested overlay size. The largest design
/// surface is the Compact card at about 354×330; anything far past that is a
/// renderer bug, not a layout.
const MAX_OVERLAY_LOGICAL: f64 = 1024.0;

/// What the popover opens beside.
///
/// The overlay window is larger than Bite (the capsule, the widget, the walking
/// room), so the renderer reports Bite's own rect through `fit_overlay`. A
/// popover opened from the tray anchors to the tray icon instead until the next
/// Bite gesture claims it back.
#[derive(Default)]
pub struct PanelAnchor {
    state: Mutex<AnchorState>,
}

#[derive(Clone, Copy, Default)]
struct AnchorState {
    /// Bite's rect in logical pixels relative to the overlay window.
    bite: Option<Rect>,
    /// The tray icon's rect in physical screen pixels.
    tray: Option<Rect>,
    /// The popover content's natural height in logical pixels, as the renderer
    /// last measured it. The window's own height may be clamped to a short
    /// display; reusing that would keep the popover clipped on a taller one.
    panel_height: Option<f64>,
    /// Which way the popover last opened from its anchor; the renderer grows
    /// it out of that side.
    opened: Option<OverlayPlacementDto>,
}

impl PanelAnchor {
    /// Which way the popover last opened, for the open animation.
    pub fn opened(&self) -> Option<OverlayPlacementDto> {
        self.snapshot().opened
    }

    fn set_opened(&self, opened: OverlayPlacementDto) {
        if let Ok(mut state) = self.state.lock() {
            state.opened = Some(opened);
        }
    }

    /// Anchors the next placements to Bite.
    pub fn use_bite(&self) {
        if let Ok(mut state) = self.state.lock() {
            state.tray = None;
        }
    }

    /// Anchors the next placements to the tray icon at `rect` (physical).
    pub fn use_tray(&self, rect: Rect) {
        if let Ok(mut state) = self.state.lock() {
            state.tray = Some(rect);
        }
    }

    /// Records the popover content's natural height (logical).
    pub fn set_panel_height(&self, height: f64) {
        if let Ok(mut state) = self.state.lock() {
            state.panel_height = Some(height);
        }
    }

    /// Records Bite's new rect and returns the one it replaces.
    fn replace_bite(&self, rect: Rect) -> Option<Rect> {
        self.state
            .lock()
            .ok()
            .and_then(|mut state| state.bite.replace(rect))
    }

    fn snapshot(&self) -> AnchorState {
        self.state.lock().map(|state| *state).unwrap_or_default()
    }
}

#[derive(Clone, Copy, Debug, Serialize)]
pub struct OverlayPlacementDto {
    pub horizontal: HorizontalSide,
    pub vertical: VerticalSide,
}

/// Places the popover beside its anchor, toward the screen centre, inside the
/// work area (Placement rules 1–4, 6, 7).
///
/// Headless runners and some Wayland compositors report no monitor. Skipping
/// placement there is deliberate — promoting it to an error would break the
/// fixture jobs in native-smoke.yml.
pub(crate) fn position_panel(
    overlay: &tauri::WebviewWindow,
    panel: &tauri::WebviewWindow,
) -> Result<(), IpcError> {
    let anchor_state = overlay
        .app_handle()
        .try_state::<PanelAnchor>()
        .map(|anchor| anchor.snapshot())
        .unwrap_or_default();
    let monitor = match anchor_state.tray {
        Some(tray) => overlay.monitor_from_point(tray.x, tray.y),
        None => overlay.current_monitor(),
    };
    let Ok(Some(monitor)) = monitor else {
        if let Some(height) = anchor_state.panel_height {
            panel
                .set_size(tauri::LogicalSize::new(PANEL_WIDTH_LOGICAL, height))
                .map_err(|_| IpcError::PanelUnavailable)?;
        }
        return Ok(());
    };
    let panel_size = panel.inner_size().map_err(|_| IpcError::PanelUnavailable)?;
    let scale = usable_scale(monitor.scale_factor());
    let panel_scale = usable_scale(panel.scale_factor().unwrap_or(scale));
    let (anchor, avoid) = match anchor_state.tray {
        Some(tray) => (tray, None),
        None => {
            let Some(window) = window_rect(overlay) else {
                return Ok(());
            };
            (
                bite_on_screen(window, anchor_state.bite, scale),
                Some(window),
            )
        }
    };
    let current_height = f64::from(panel_size.height) * scale / panel_scale;
    let requested = Size {
        width: (PANEL_WIDTH_LOGICAL * scale).round(),
        height: requested_height(anchor_state.panel_height, current_height, scale),
    };
    let placed = match anchor_state.tray {
        // A tray item opens its popover like a menu-bar extra (tray artboards).
        Some(tray) => crate::window::place_by_tray(tray, requested, usable_area(&monitor), scale),
        None => place_panel(anchor, avoid, requested, usable_area(&monitor), scale),
    };
    // Use logical client dimensions so crossing monitors scales the panel
    // once and Windows frame insets never feed back into the next size.
    if let Some(anchor) = overlay.app_handle().try_state::<PanelAnchor>() {
        anchor.set_opened(OverlayPlacementDto {
            horizontal: placed.horizontal,
            vertical: placed.vertical,
        });
    }
    let size = tauri::LogicalSize::new(PANEL_WIDTH_LOGICAL, placed.rect.height / scale);
    if size.to_physical::<u32>(panel_scale) != panel_size {
        panel
            .set_size(size)
            .map_err(|_| IpcError::PanelUnavailable)?;
    }
    let position =
        tauri::PhysicalPosition::new(placed.rect.x.round() as i32, placed.rect.y.round() as i32);
    if panel.outer_position().ok() != Some(position) {
        panel
            .set_position(position)
            .map_err(|_| IpcError::PanelUnavailable)?;
    }
    Ok(())
}

fn place_panel(anchor: Rect, avoid: Option<Rect>, size: Size, area: Rect, scale: f64) -> Placement {
    let place = |anchor| {
        place_toward_center(
            anchor,
            size,
            area,
            PANEL_ANCHOR_GAP_LOGICAL * scale,
            PLACEMENT_MARGIN * scale,
        )
    };
    let placed = place(anchor);
    match avoid {
        Some(window)
            if placed.rect.x < window.x + window.width
                && placed.rect.x + placed.rect.width > window.x
                && placed.rect.y < window.y + window.height
                && placed.rect.y + placed.rect.height > window.y =>
        {
            // Clear the widget horizontally while keeping Bite's vertical anchor.
            place(Rect {
                x: window.x,
                width: window.width,
                ..anchor
            })
        }
        _ => placed,
    }
}

/// The popover height to place, in physical pixels: the content's natural
/// height when the renderer has reported one, else the window's current one.
fn requested_height(natural_logical: Option<f64>, current_physical: f64, scale: f64) -> f64 {
    natural_logical.map_or(current_physical, |height| (height * scale).ceil())
}

/// Bite's rect on screen: the reported rect offset by the window origin, or the
/// whole window before the renderer has reported one.
fn bite_on_screen(window: Rect, bite: Option<Rect>, scale: f64) -> Rect {
    match bite {
        Some(bite) => Rect {
            x: window.x + bite.x * scale,
            y: window.y + bite.y * scale,
            width: bite.width * scale,
            height: bite.height * scale,
        },
        None => window,
    }
}

/// Resizes the overlay to the renderer's measured content, keeping Bite where
/// it stands on screen, and reports which way the content should extend so the
/// renderer can lay it out toward the screen centre.
#[tauri::command]
pub fn fit_overlay(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    anchor: State<'_, PanelAnchor>,
    width: f64,
    height: f64,
    bite: Rect,
    relayout: Option<bool>,
) -> Result<OverlayPlacementDto, IpcError> {
    authorize(&window, NativeCommand::FitOverlay)?;
    if !valid_extent(width) || !valid_extent(height) || !valid_bite(bite) {
        return Err(IpcError::InvalidOverlaySize);
    }
    let previous = anchor.replace_bite(bite);
    let fallback = OverlayPlacementDto {
        horizontal: HorizontalSide::Right,
        vertical: VerticalSide::Up,
    };
    let (Ok(Some(monitor)), Some(current)) = (window.current_monitor(), window_rect(&window))
    else {
        window
            .set_size(tauri::LogicalSize::new(width.ceil(), height.ceil()))
            .map_err(|_| IpcError::PanelUnavailable)?;
        return Ok(fallback);
    };
    let scale = usable_scale(monitor.scale_factor());
    let physical = |rect: Rect| Rect {
        x: rect.x * scale,
        y: rect.y * scale,
        width: rect.width * scale,
        height: rect.height * scale,
    };
    // Bite keeps its place on screen; the window moves around it.
    let fit = if relayout.unwrap_or(false) {
        relayout_keeping_anchor
    } else {
        fit_keeping_anchor
    };
    let placed = fit(
        current,
        previous.map(physical),
        physical(bite),
        Size {
            width: (width * scale).ceil(),
            height: (height * scale).ceil(),
        },
        usable_area(&monitor),
        PLACEMENT_MARGIN * scale,
    );
    apply_overlay_bounds(&window, placed.rect)?;
    if let Some(panel) = app.get_webview_window("panel") {
        if panel.is_visible().unwrap_or(false) {
            position_panel(&window, &panel)?;
        }
    }
    Ok(OverlayPlacementDto {
        horizontal: placed.horizontal,
        vertical: placed.vertical,
    })
}

/// Docks the Full widget to a nearby corner and returns the logical position
/// to persist, or `None` when it was left where it was dropped.
// ponytail: runs on the renderer's debounced save, which also fires during a
// drag that pauses for 250 ms; a drag-end signal from the OS would be exact.
pub(crate) fn snap_full_widget(window: &tauri::WebviewWindow) -> Option<LogicalPosition> {
    let monitor = window.current_monitor().ok()??;
    let current = window_rect(window)?;
    let scale = usable_scale(monitor.scale_factor());
    let snapped = snap_to_corner(
        current,
        usable_area(&monitor),
        FULL_SNAP_THRESHOLD_LOGICAL * scale,
        PLACEMENT_MARGIN * scale,
    );
    if snapped.x == current.x && snapped.y == current.y {
        return None;
    }
    window
        .set_position(tauri::PhysicalPosition::new(
            snapped.x.round() as i32,
            snapped.y.round() as i32,
        ))
        .ok()?;
    Some(LogicalPosition {
        x: snapped.x / scale,
        y: snapped.y / scale,
    })
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct OverlayFrame {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

fn overlay_frame(rect: Rect) -> OverlayFrame {
    OverlayFrame {
        x: rect.x.round() as i32,
        y: rect.y.round() as i32,
        width: rect.width.round().max(1.0) as u32,
        height: rect.height.round().max(1.0) as u32,
    }
}

/// Applies the overlay's next position and size.
///
/// On Windows, calling `set_size` then `set_position` emits two separate
/// `SetWindowPos` commits: an upward-growing Compact card expands downward
/// first and then jumps up, and collapsing shrinks while still high on screen.
/// Combining both into one `SetWindowPos` keeps the move and resize atomic.
fn apply_overlay_bounds(window: &tauri::WebviewWindow, rect: Rect) -> Result<(), IpcError> {
    let target = overlay_frame(rect);
    let size = tauri::PhysicalSize::new(target.width, target.height);
    let position = tauri::PhysicalPosition::new(target.x, target.y);
    let size_changed = window.inner_size().ok() != Some(size);
    let position_changed = window.outer_position().ok() != Some(position);
    if !size_changed && !position_changed {
        return Ok(());
    }
    #[cfg(windows)]
    if size_changed && position_changed {
        if let Ok(hwnd) = window.hwnd() {
            use windows_sys::Win32::UI::WindowsAndMessaging::{
                SetWindowPos, SWP_NOACTIVATE, SWP_NOCOPYBITS, SWP_NOOWNERZORDER, SWP_NOZORDER,
            };
            let (frame_w, frame_h) = match (window.outer_size(), window.inner_size()) {
                (Ok(outer), Ok(inner)) => (
                    outer.width.saturating_sub(inner.width),
                    outer.height.saturating_sub(inner.height),
                ),
                _ => (0, 0),
            };
            // SAFETY: `hwnd` belongs to this live Tauri window; combining move
            // and resize into one `SetWindowPos` avoids the intermediate DWM
            // frame between separate size and position calls, and
            // `SWP_NOCOPYBITS` prevents DWM from blitting stale top-left bits
            // to the new origin before WebView2 paints the resized surface.
            let applied = unsafe {
                SetWindowPos(
                    hwnd.0,
                    std::ptr::null_mut(),
                    target.x,
                    target.y,
                    target.width.saturating_add(frame_w) as i32,
                    target.height.saturating_add(frame_h) as i32,
                    SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_NOCOPYBITS,
                )
            };
            if applied != 0 {
                return Ok(());
            }
        }
    }
    if size_changed {
        window
            .set_size(size)
            .map_err(|_| IpcError::PanelUnavailable)?;
    }
    if position_changed {
        window
            .set_position(position)
            .map_err(|_| IpcError::PanelUnavailable)?;
    }
    Ok(())
}

fn window_rect(window: &tauri::WebviewWindow) -> Option<Rect> {
    let position = window.outer_position().ok()?;
    let size = window.outer_size().ok()?;
    Some(Rect {
        x: f64::from(position.x),
        y: f64::from(position.y),
        width: f64::from(size.width),
        height: f64::from(size.height),
    })
}

fn valid_extent(value: f64) -> bool {
    value.is_finite() && value > 0.0 && value <= MAX_OVERLAY_LOGICAL
}

fn valid_bite(rect: Rect) -> bool {
    [rect.x, rect.y]
        .iter()
        .all(|value| value.is_finite() && *value >= 0.0)
        && valid_extent(rect.width)
        && valid_extent(rect.height)
}

/// The monitor area left over once the taskbar, dock and menu bar are excluded.
///
/// Backends that cannot report a work area hand back `PhysicalRect::default()`,
/// which is all zeroes. Taking that literally would clamp the panel into the
/// top-left corner, so fall back to the full monitor instead.
fn usable_area(monitor: &tauri::Monitor) -> Rect {
    let work_area = monitor.work_area();
    if work_area.size.width > 0 && work_area.size.height > 0 {
        return Rect {
            x: f64::from(work_area.position.x),
            y: f64::from(work_area.position.y),
            width: f64::from(work_area.size.width),
            height: f64::from(work_area.size.height),
        };
    }
    let position = monitor.position();
    let size = monitor.size();
    Rect {
        x: f64::from(position.x),
        y: f64::from(position.y),
        width: f64::from(size.width),
        height: f64::from(size.height),
    }
}

fn usable_scale(scale_factor: f64) -> f64 {
    if scale_factor.is_finite() && scale_factor > 0.0 {
        scale_factor
    } else {
        1.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bite_rect_is_offset_by_the_window_and_scaled() {
        let window = Rect {
            x: 100.0,
            y: 200.0,
            width: 600.0,
            height: 300.0,
        };
        let bite = Rect {
            x: 10.0,
            y: 20.0,
            width: 52.0,
            height: 52.0,
        };
        assert_eq!(
            bite_on_screen(window, Some(bite), 1.5),
            Rect {
                x: 115.0,
                y: 230.0,
                width: 78.0,
                height: 78.0
            }
        );
        assert_eq!(bite_on_screen(window, None, 1.5), window);
    }

    #[test]
    fn a_panel_clears_the_widget_without_losing_bites_vertical_anchor() {
        let area = Rect {
            x: -1920.0,
            y: 0.0,
            width: 1920.0,
            height: 1040.0,
        };
        let widget = Rect {
            x: -633.0,
            y: 172.0,
            width: 240.0,
            height: 238.0,
        };
        let bite = Rect {
            x: -463.0,
            y: 172.0,
            width: 48.0,
            height: 48.0,
        };
        let size = Size {
            width: 340.0,
            height: 511.0,
        };
        let panel = place_panel(bite, Some(widget), size, area, 1.0);
        assert_eq!(panel.rect.x + panel.rect.width, widget.x - 12.0);
        assert_eq!(panel.rect.y, bite.y);
        assert_eq!(
            place_panel(bite, Some(bite), size, area, 1.0),
            place_panel(bite, None, size, area, 1.0),
        );
    }

    #[test]
    fn a_popover_clamped_on_a_short_display_regrows_on_a_tall_one() {
        let short = Rect {
            x: 0.0,
            y: 0.0,
            width: 1280.0,
            height: 400.0,
        };
        let tall = Rect {
            height: 1400.0,
            ..short
        };
        let bite = Rect {
            x: 600.0,
            y: 200.0,
            width: 52.0,
            height: 52.0,
        };
        let natural = Some(640.0);
        let size = |current: f64| Size {
            width: 340.0,
            height: requested_height(natural, current, 1.0),
        };
        let clamped = place_toward_center(bite, size(640.0), short, 12.0, PLACEMENT_MARGIN);
        assert!(clamped.rect.height < 640.0);
        // The window is now short, but the request still uses the natural height.
        let regrown = place_toward_center(
            bite,
            size(clamped.rect.height),
            tall,
            12.0,
            PLACEMENT_MARGIN,
        );
        assert_eq!(regrown.rect.height, 640.0);
        assert_eq!(requested_height(None, 512.0, 1.5), 512.0);
        assert_eq!(requested_height(Some(100.2), 512.0, 1.5), 151.0);
    }

    #[test]
    fn overlay_requests_outside_the_design_range_are_rejected() {
        assert!(valid_extent(354.0));
        assert!(!valid_extent(0.0));
        assert!(!valid_extent(-1.0));
        assert!(!valid_extent(f64::NAN));
        assert!(!valid_extent(MAX_OVERLAY_LOGICAL + 1.0));
        let bite = |x: f64, width: f64| Rect {
            x,
            y: 0.0,
            width,
            height: 52.0,
        };
        assert!(valid_bite(bite(0.0, 52.0)));
        assert!(!valid_bite(bite(-1.0, 52.0)));
        assert!(!valid_bite(bite(f64::INFINITY, 52.0)));
        assert!(!valid_bite(bite(0.0, 0.0)));
    }

    #[test]
    fn overlay_frame_rounds_physical_coordinates_and_keeps_positive_extent() {
        assert_eq!(
            overlay_frame(Rect {
                x: -120.6,
                y: 44.4,
                width: 353.6,
                height: 329.2,
            }),
            OverlayFrame {
                x: -121,
                y: 44,
                width: 354,
                height: 329,
            }
        );
        assert_eq!(
            overlay_frame(Rect {
                x: 0.0,
                y: 0.0,
                width: 0.2,
                height: 0.0,
            }),
            OverlayFrame {
                x: 0,
                y: 0,
                width: 1,
                height: 1,
            }
        );
    }
}
