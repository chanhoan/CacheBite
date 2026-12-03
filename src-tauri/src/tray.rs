//! The Minimal style's tray / menu-bar mirror of the tightest limit.
//!
//! Only Minimal shows it: the other styles already put the number on the
//! desktop. macOS shows the number as the menu-bar title; the Windows tray
//! cannot draw text beside its icon, so there the number lives in the tooltip
//! (product decision D2). A left click opens the popover beside the icon.

use std::sync::Mutex;
use std::time::Duration;

use tauri::image::Image;
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, State};

use crate::refresh::ipc::{authorize, toggle_panel_from_tray, IpcError};
use crate::store::DesktopStyle;
use crate::window::{NativeCommand, Rect};

const TRAY_ID: &str = "bite";
const ICON: &[u8] = include_bytes!("../icons/tray-bite-16.png");
/// The icon turned in 45-degree steps, cycled while a refresh runs.
const SPIN: [&[u8]; 8] = [
    include_bytes!("../icons/tray-bite-spin-0.png"),
    include_bytes!("../icons/tray-bite-spin-1.png"),
    include_bytes!("../icons/tray-bite-spin-2.png"),
    include_bytes!("../icons/tray-bite-spin-3.png"),
    include_bytes!("../icons/tray-bite-spin-4.png"),
    include_bytes!("../icons/tray-bite-spin-5.png"),
    include_bytes!("../icons/tray-bite-spin-6.png"),
    include_bytes!("../icons/tray-bite-spin-7.png"),
];
const SPIN_INTERVAL: Duration = Duration::from_millis(120);
/// "100%" plus room for a sign; the title is only ever a percentage.
const MAX_TITLE_CHARS: usize = 8;
/// "Antigravity 5-hour · 100% used" is 30; leave slack, refuse anything else.
const MAX_TOOLTIP_CHARS: usize = 64;

/// The running refresh spin, if any.
#[derive(Default)]
pub struct TraySpinner {
    task: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
}

/// Builds the tray icon, visible only while the Minimal style is on.
pub fn install(app: &AppHandle, style: DesktopStyle) -> tauri::Result<()> {
    let tray = TrayIconBuilder::with_id(TRAY_ID)
        .icon(Image::from_bytes(ICON)?)
        .tooltip("CacheBite")
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                rect,
                ..
            } = event
            {
                let app = tray.app_handle();
                let scale = app
                    .get_webview_window("overlay")
                    .and_then(|overlay| overlay.scale_factor().ok())
                    .unwrap_or(1.0);
                let position = rect.position.to_physical::<f64>(scale);
                let size = rect.size.to_physical::<f64>(scale);
                toggle_panel_from_tray(
                    app,
                    Rect {
                        x: position.x,
                        y: position.y,
                        width: size.width,
                        height: size.height,
                    },
                );
            }
        })
        .build(app)?;
    app.manage(TraySpinner::default());
    tray.set_visible(style == DesktopStyle::Minimal)
}

/// Shows the tray in the Minimal style and hides it in the others. Called after
/// every committed settings change; a missing tray (Linux without an indicator
/// host) is not an error.
pub fn sync_visibility(app: &AppHandle, style: DesktopStyle) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_visible(style == DesktopStyle::Minimal);
    }
}

/// Mirrors the tightest limit into the tray. The renderer formats the strings;
/// this only bounds them, so nothing but a short percentage line ever reaches
/// the OS shell.
#[tauri::command]
pub fn update_tray(
    window: tauri::WebviewWindow,
    app: AppHandle,
    spinner: State<'_, TraySpinner>,
    title: String,
    tooltip: String,
    busy: bool,
) -> Result<(), IpcError> {
    authorize(&window, NativeCommand::UpdateTray)?;
    if !tray_text_valid(&title, MAX_TITLE_CHARS) || !tray_text_valid(&tooltip, MAX_TOOLTIP_CHARS) {
        return Err(IpcError::InvalidTrayText);
    }
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return Ok(());
    };
    // Best-effort like the panel's focus: some platforms ignore titles or
    // tooltips, and the popover still carries every number.
    let _ = tray.set_title(Some(title.as_str()));
    let _ = tray.set_tooltip(Some(tooltip.as_str()));
    set_spinning(&spinner, tray, busy);
    Ok(())
}

fn set_spinning(spinner: &TraySpinner, tray: TrayIcon, busy: bool) {
    let Ok(mut task) = spinner.task.lock() else {
        return;
    };
    match (busy, task.is_some()) {
        (true, false) => {
            *task = Some(tauri::async_runtime::spawn(async move {
                for frame in SPIN.iter().cycle() {
                    if let Ok(image) = Image::from_bytes(frame) {
                        let _ = tray.set_icon(Some(image));
                    }
                    tokio::time::sleep(SPIN_INTERVAL).await;
                }
            }));
        }
        (false, true) => {
            if let Some(running) = task.take() {
                running.abort();
            }
            if let Ok(image) = Image::from_bytes(ICON) {
                let _ = tray.set_icon(Some(image));
            }
        }
        _ => {}
    }
}

/// Short, single-line text only: no control characters, bounded length.
fn tray_text_valid(text: &str, max_chars: usize) -> bool {
    text.chars().count() <= max_chars && !text.chars().any(char::is_control)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tray_text_accepts_a_percentage_line_and_refuses_anything_else() {
        assert!(tray_text_valid("19%", MAX_TITLE_CHARS));
        assert!(tray_text_valid("", MAX_TITLE_CHARS));
        assert!(tray_text_valid(
            "Codex weekly · 42% left",
            MAX_TOOLTIP_CHARS
        ));
        assert!(!tray_text_valid("123456789", MAX_TITLE_CHARS));
        assert!(!tray_text_valid("19%\n", MAX_TITLE_CHARS));
        assert!(!tray_text_valid("tab\there", MAX_TOOLTIP_CHARS));
        assert!(!tray_text_valid(&"x".repeat(65), MAX_TOOLTIP_CHARS));
    }

    #[test]
    fn every_bundled_tray_image_decodes() {
        assert!(Image::from_bytes(ICON).is_ok());
        for frame in SPIN {
            assert!(Image::from_bytes(frame).is_ok());
        }
    }
}
