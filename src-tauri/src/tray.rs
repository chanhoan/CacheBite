//! The Minimal style's tray / menu-bar mirror of the tightest limit.
//!
//! Only Minimal shows it: the other styles already put the number on the
//! desktop. macOS renders Bite, the main number, and the optional smaller
//! `Tray extra` number into a Retina template image via CoreText; Windows draws
//! the taskbar island (or falls back to the 16 px icon + tooltip). A left click
//! opens the popover beside the item.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::image::Image;
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::refresh::ipc::{authorize, toggle_panel_from_tray, IpcError};
use crate::store::DesktopStyle;
use crate::window::{NativeCommand, Rect, PET_MENU_QUIT_ID, PET_MENU_TOGGLE_PANEL_ID};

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

/// The latest tray mirror, kept so the Windows taskbar island can draw it.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct TrayStatusDto {
    pub title: String,
    /// The small second number (Settings → Tray extra), or empty.
    pub extra: String,
    pub tooltip: String,
    pub busy: bool,
}

#[derive(Default)]
pub struct TrayStatusState(pub Mutex<TrayStatusDto>);

/// The menu-bar title: the main number, then the chosen extra if any.
pub fn tray_title(title: &str, extra: &str) -> String {
    if extra.is_empty() {
        title.to_owned()
    } else {
        format!("{title}  {extra}")
    }
}

/// The running refresh spin, if any.
#[derive(Default)]
pub struct TraySpinner {
    task: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    /// Whether the Minimal style (and so the tray) is on. A busy update that
    /// lands just after switching away must not spin a hidden icon.
    minimal: AtomicBool,
}

/// Builds the tray icon, visible only while the Minimal style is on.
pub fn install(app: &AppHandle, style: DesktopStyle) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};

    // Linux delivers no tray click events and some hosts show no icon without
    // a menu, so the popover and Quit are reachable from one there. Elsewhere
    // the menu opens on right-click; the app's `on_menu_event` dispatches both.
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(
                app,
                PET_MENU_TOGGLE_PANEL_ID,
                "Show / hide usage",
                true,
                None::<&str>,
            )?,
            &MenuItem::with_id(app, PET_MENU_QUIT_ID, "Quit CacheBite", true, None::<&str>)?,
        ],
    )?;
    #[cfg(target_os = "macos")]
    let (initial_icon, icon_as_template) =
        match crate::tray_image::render_macos_menu_bar_icon(ICON, "", "") {
            Some(rendered) => (rendered, true),
            None => (Image::from_bytes(ICON)?, false),
        };
    #[cfg(not(target_os = "macos"))]
    let (initial_icon, icon_as_template) = (Image::from_bytes(ICON)?, false);
    let tray = TrayIconBuilder::with_id(TRAY_ID)
        .icon(initial_icon)
        .icon_as_template(icon_as_template)
        .tooltip("CacheBite")
        .menu(&menu)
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
    app.manage(TraySpinner {
        minimal: AtomicBool::new(style == DesktopStyle::Minimal),
        ..TraySpinner::default()
    });
    tray.set_visible(style == DesktopStyle::Minimal)
}

/// Shows the tray in the Minimal style and hides it in the others. Called after
/// every committed settings change; a missing tray (Linux without an indicator
/// host) is not an error.
pub fn sync_visibility(app: &AppHandle, style: DesktopStyle) {
    let minimal = style == DesktopStyle::Minimal;
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    // On Windows the taskbar island stands in for the icon while it is up.
    let _ = tray.set_visible(minimal && !crate::island::active(app));
    if let Some(spinner) = app.try_state::<TraySpinner>() {
        spinner.minimal.store(minimal, Ordering::SeqCst);
        if !minimal {
            // The renderer stops sending tray updates outside Minimal, so a
            // running spinner would otherwise never hear `busy: false`.
            set_spinning(app, &spinner, &tray, false);
        }
    }
}

/// The tray icon's screen rect (physical), where the platform reports one.
pub fn icon_rect(app: &AppHandle) -> Option<crate::window::Rect> {
    let tray = app.tray_by_id(TRAY_ID)?;
    let rect = tray.rect().ok().flatten()?;
    let scale = app
        .get_webview_window("overlay")
        .and_then(|overlay| overlay.scale_factor().ok())
        .unwrap_or(1.0);
    let position = rect.position.to_physical::<f64>(scale);
    let size = rect.size.to_physical::<f64>(scale);
    Some(crate::window::Rect {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
    })
}

/// Shows or hides the icon alone, for the island's monitor handing it back.
#[cfg(windows)]
pub fn set_icon_visible(app: &AppHandle, visible: bool) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_visible(visible);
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
    extra: String,
    tooltip: String,
    busy: bool,
) -> Result<(), IpcError> {
    authorize(&window, NativeCommand::UpdateTray)?;
    if !tray_text_valid(&title, MAX_TITLE_CHARS)
        || !tray_text_valid(&extra, MAX_TITLE_CHARS)
        || !tray_text_valid(&tooltip, MAX_TOOLTIP_CHARS)
    {
        return Err(IpcError::InvalidTrayText);
    }
    let status = TrayStatusDto {
        title: title.clone(),
        extra: extra.clone(),
        tooltip: tooltip.clone(),
        busy,
    };
    if let Some(state) = app.try_state::<TrayStatusState>() {
        if let Ok(mut latest) = state.0.lock() {
            *latest = status.clone();
        }
    }
    let _ = app.emit_to("island", "tray-status", &status);
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return Ok(());
    };
    // Best-effort like the panel's focus: some platforms ignore titles or
    // tooltips, and the popover still carries every number.
    let _ = tray.set_tooltip(Some(tooltip.as_str()));
    let busy = busy && spinner.minimal.load(Ordering::SeqCst);
    set_spinning(&app, &spinner, &tray, busy);
    #[cfg(target_os = "macos")]
    if !busy {
        apply_macos_visual(&tray, ICON, &title, &extra);
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = tray.set_title(Some(tray_title(&title, &extra).as_str()));
    }
    Ok(())
}

/// The island's first paint: the status `update_tray` last stored.
#[tauri::command]
pub fn get_tray_status(
    window: tauri::WebviewWindow,
    state: State<'_, TrayStatusState>,
) -> Result<TrayStatusDto, IpcError> {
    authorize(&window, NativeCommand::GetTrayStatus)?;
    Ok(state
        .0
        .lock()
        .map(|latest| latest.clone())
        .unwrap_or_default())
}

#[cfg(target_os = "macos")]
fn latest_text(app: &AppHandle) -> (String, String) {
    app.try_state::<TrayStatusState>()
        .and_then(|state| {
            state
                .0
                .lock()
                .ok()
                .map(|latest| (latest.title.clone(), latest.extra.clone()))
        })
        .unwrap_or_default()
}

#[cfg(target_os = "macos")]
fn apply_macos_visual(tray: &TrayIcon, frame: &[u8], title: &str, extra: &str) {
    if let Some(rendered) = crate::tray_image::render_macos_menu_bar_icon(frame, title, extra) {
        let _ = tray.set_title(None::<&str>);
        let _ = tray.set_icon_as_template(true);
        let _ = tray.set_icon(Some(rendered));
        return;
    }
    if let Ok(image) = Image::from_bytes(frame) {
        let _ = tray.set_icon_as_template(false);
        let _ = tray.set_icon(Some(image));
    }
    let _ = tray.set_title(Some(tray_title(title, extra).as_str()));
}

fn set_spinning(app: &AppHandle, spinner: &TraySpinner, tray: &TrayIcon, busy: bool) {
    let Ok(mut task) = spinner.task.lock() else {
        return;
    };
    #[cfg(not(target_os = "macos"))]
    let _ = app;
    match (busy, task.is_some()) {
        (true, false) => {
            let tray = tray.clone();
            #[cfg(target_os = "macos")]
            let app = app.clone();
            *task = Some(tauri::async_runtime::spawn(async move {
                for frame in SPIN.iter().cycle() {
                    #[cfg(target_os = "macos")]
                    {
                        let (title, extra) = latest_text(&app);
                        apply_macos_visual(&tray, frame, &title, &extra);
                    }
                    #[cfg(not(target_os = "macos"))]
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
            #[cfg(target_os = "macos")]
            {
                let (title, extra) = latest_text(app);
                apply_macos_visual(tray, ICON, &title, &extra);
            }
            #[cfg(not(target_os = "macos"))]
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
    fn tray_title_appends_the_extra_only_when_chosen() {
        assert_eq!(tray_title("42%", ""), "42%");
        assert_eq!(tray_title("42%", "23%"), "42%  23%");
    }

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
