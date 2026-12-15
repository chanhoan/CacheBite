use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

use serde::{Deserialize, Serialize};

use super::{path_lock, quarantine, write_json_atomically};
use crate::domain::{is_valid_group_name, is_valid_pet_id, Provider};

const SETTINGS_SCHEMA_VERSION: u32 = 9;

/// The only bundled mascot since v2 retired tabby, corgi and momo.
const DEFAULT_PET_ID: &str = "bite";

/// Ids that no longer name a bundled package: `idle` (an animation key an early
/// build wrote as a package id), `cat` (renamed to `tabby`), and the v1 pets v2
/// retired. Each is repaired to Bite on load.
const RETIRED_PET_IDS: &[&str] = &["idle", "cat", "tabby", "corgi", "momo"];

/// Schema v6's ring count, kept only so a v6 file can be migrated: `double`
/// meant "also show the other provider", which becomes a second selection.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
enum RingMode {
    Single,
    Double,
}

/// Whether gauges read as the share used or the share left.
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DisplayAs {
    Used,
    #[default]
    Remaining,
}

/// How much of CacheBite lives on the desktop (Settings → Desktop style).
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DesktopStyle {
    Minimal,
    #[default]
    Compact,
    Full,
}

/// Light, dark, or follow the system (Settings → Appearance).
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Appearance {
    #[default]
    Auto,
    Light,
    Dark,
}

/// Where Bite lives in the Minimal style (Settings → Minimal → Bite).
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MinimalMode {
    /// Bite on the desktop, the number in the tray.
    #[default]
    Desktop,
    /// Only the tray; clicking it opens Bite and the popover together.
    TrayOnly,
}

/// The small second number beside the tray's main one (Settings → Tray extra).
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum TrayExtra {
    #[default]
    None,
    Cpu,
    Ram,
    Disk,
}

const MAX_SELECTED_PROVIDERS: usize = 3;

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct LogicalPosition {
    pub x: f64,
    pub y: f64,
}

impl Default for LogicalPosition {
    fn default() -> Self {
        Self { x: 0.0, y: 0.0 }
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Settings {
    pub schema_version: u32,
    /// One to three providers, in display order, without duplicates.
    pub selected_providers: Vec<Provider>,
    pub selected_pet_id: String,
    pub bubble_enabled: bool,
    pub start_at_login: bool,
    pub notification_enabled: bool,
    /// Notifications for every selected provider after the first.
    pub secondary_notification_enabled: bool,
    pub antigravity_group: Option<String>,
    pub display_as: DisplayAs,
    pub desktop_style: DesktopStyle,
    pub appearance: Appearance,
    /// Whether Bite may pick the walk clips (Settings → Let Bite wander).
    pub bite_wander: bool,
    /// v9. Defaulted so a v8 file still parses and upgrades in place.
    #[serde(default)]
    pub minimal_mode: MinimalMode,
    #[serde(default)]
    pub tray_extra: TrayExtra,
    pub logical_position: LogicalPosition,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            schema_version: SETTINGS_SCHEMA_VERSION,
            selected_providers: vec![Provider::Claude],
            selected_pet_id: DEFAULT_PET_ID.into(),
            bubble_enabled: true,
            start_at_login: false,
            notification_enabled: false,
            secondary_notification_enabled: false,
            antigravity_group: None,
            display_as: DisplayAs::default(),
            desktop_style: DesktopStyle::default(),
            appearance: Appearance::default(),
            bite_wander: true,
            minimal_mode: MinimalMode::default(),
            tray_extra: TrayExtra::default(),
            logical_position: LogicalPosition::default(),
        }
    }
}

/// Schema v7 is v8 minus the desktop style, appearance and wander switches.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SettingsV7 {
    schema_version: u32,
    selected_providers: Vec<Provider>,
    /// Read only to accept old files; v2 always migrates to Bite.
    #[allow(dead_code)]
    selected_pet_id: String,
    bubble_enabled: bool,
    start_at_login: bool,
    notification_enabled: bool,
    secondary_notification_enabled: bool,
    antigravity_group: Option<String>,
    display_as: DisplayAs,
    logical_position: LogicalPosition,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SettingsV6 {
    schema_version: u32,
    primary_provider: Provider,
    /// Read only to accept old files; v2 always migrates to Bite.
    #[allow(dead_code)]
    selected_pet_id: String,
    bubble_enabled: bool,
    start_at_login: bool,
    notification_enabled: bool,
    secondary_notification_enabled: bool,
    ring_mode: RingMode,
    logical_position: LogicalPosition,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LegacySettings {
    primary_provider: Provider,
    #[allow(dead_code)]
    pet_id: String,
    show_bubbles: bool,
    start_at_login: bool,
    position: LogicalPosition,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SettingsV1 {
    schema_version: u32,
    primary_provider: Provider,
    /// Read only to accept old files; v2 always migrates to Bite.
    #[allow(dead_code)]
    selected_pet_id: String,
    bubble_enabled: bool,
    start_at_login: bool,
    logical_position: LogicalPosition,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SettingsV2 {
    schema_version: u32,
    primary_provider: Provider,
    /// Read only to accept old files; v2 always migrates to Bite.
    #[allow(dead_code)]
    selected_pet_id: String,
    bubble_enabled: bool,
    start_at_login: bool,
    notification_enabled: bool,
    logical_position: LogicalPosition,
}

/// Schema v4 carried a persisted hide/show accelerator. It is gone in v5: the
/// binding is a fixed constant, and a stored value could only ever record a
/// failure as a permanent opt-out. The field is still declared here because
/// `deny_unknown_fields` would otherwise reject every v4 file and quarantine it,
/// taking the position and notification settings down with it.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SettingsV4 {
    schema_version: u32,
    primary_provider: Provider,
    /// Read only to accept old files; v2 always migrates to Bite.
    #[allow(dead_code)]
    selected_pet_id: String,
    bubble_enabled: bool,
    start_at_login: bool,
    notification_enabled: bool,
    secondary_notification_enabled: bool,
    logical_position: LogicalPosition,
    #[allow(dead_code)]
    hide_show_hotkey: Option<String>,
}

/// Schema v5 is v6 minus `ring_mode`. Note that a v5 file also parses as
/// `SettingsV4`, because serde fills a missing `Option` field with `None` — the
/// `schema_version` guard on every arm is what keeps the two apart.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SettingsV5 {
    schema_version: u32,
    primary_provider: Provider,
    /// Read only to accept old files; v2 always migrates to Bite.
    #[allow(dead_code)]
    selected_pet_id: String,
    bubble_enabled: bool,
    start_at_login: bool,
    notification_enabled: bool,
    secondary_notification_enabled: bool,
    logical_position: LogicalPosition,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SettingsV3 {
    schema_version: u32,
    primary_provider: Provider,
    /// Read only to accept old files; v2 always migrates to Bite.
    #[allow(dead_code)]
    selected_pet_id: String,
    bubble_enabled: bool,
    start_at_login: bool,
    notification_enabled: bool,
    secondary_notification_enabled: bool,
    logical_position: LogicalPosition,
}

pub struct SettingsRepository {
    path: PathBuf,
    lock: Arc<Mutex<()>>,
}

impl SettingsRepository {
    pub fn new(app_data_dir: impl AsRef<Path>) -> Self {
        let path = app_data_dir.as_ref().join("settings.json");
        let lock = path_lock(&path);
        Self { path, lock }
    }

    pub fn load(&self) -> io::Result<Settings> {
        let _guard = self
            .lock
            .lock()
            .map_err(|_| io::Error::other("settings lock poisoned"))?;
        self.load_locked()
    }

    pub fn save(&self, settings: &Settings) -> io::Result<()> {
        let _guard = self
            .lock
            .lock()
            .map_err(|_| io::Error::other("settings lock poisoned"))?;
        validate(settings)?;
        write_json_atomically(&self.path, settings)
    }

    pub fn save_position(&self, logical_position: LogicalPosition) -> io::Result<()> {
        let _guard = self
            .lock
            .lock()
            .map_err(|_| io::Error::other("settings lock poisoned"))?;
        let current = self.load_locked()?;
        let updated = Settings {
            logical_position,
            ..current
        };
        validate(&updated)?;
        write_json_atomically(&self.path, &updated)
    }

    fn load_locked(&self) -> io::Result<Settings> {
        let bytes = match fs::read(&self.path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Settings::default()),
            Err(error) => return Err(error),
        };
        if let Ok(parsed) = serde_json::from_slice::<Settings>(&bytes) {
            // v8 is v9 minus two defaulted fields: upgrade it in place.
            let upgraded = parsed.schema_version == 8;
            let settings = Settings {
                schema_version: if upgraded {
                    SETTINGS_SCHEMA_VERSION
                } else {
                    parsed.schema_version
                },
                ..parsed
            };
            if validate(&settings).is_ok() {
                let retired = RETIRED_PET_IDS.contains(&settings.selected_pet_id.as_str());
                if retired || upgraded {
                    let migrated = Settings {
                        selected_pet_id: if retired {
                            DEFAULT_PET_ID.into()
                        } else {
                            settings.selected_pet_id
                        },
                        ..settings
                    };
                    write_json_atomically(&self.path, &migrated)?;
                    return Ok(migrated);
                }
                return Ok(settings);
            }
        }
        if let Ok(previous) = serde_json::from_slice::<SettingsV7>(&bytes) {
            if previous.schema_version == 7 {
                let migrated = Settings {
                    selected_providers: previous.selected_providers,
                    bubble_enabled: previous.bubble_enabled,
                    start_at_login: previous.start_at_login,
                    notification_enabled: previous.notification_enabled,
                    secondary_notification_enabled: previous.secondary_notification_enabled,
                    antigravity_group: previous.antigravity_group,
                    display_as: previous.display_as,
                    logical_position: previous.logical_position,
                    ..Settings::default()
                };
                validate(&migrated)?;
                write_json_atomically(&self.path, &migrated)?;
                return self.load_locked();
            }
        }
        if let Ok(previous) = serde_json::from_slice::<SettingsV6>(&bytes) {
            if previous.schema_version == 6 {
                let mut selected_providers = vec![previous.primary_provider];
                if previous.ring_mode == RingMode::Double {
                    // v6 knew exactly two providers: the satellite was the other one.
                    selected_providers.push(match previous.primary_provider {
                        Provider::Claude => Provider::Codex,
                        _ => Provider::Claude,
                    });
                }
                let migrated = Settings {
                    selected_providers,
                    bubble_enabled: previous.bubble_enabled,
                    start_at_login: previous.start_at_login,
                    notification_enabled: previous.notification_enabled,
                    secondary_notification_enabled: previous.secondary_notification_enabled,
                    logical_position: previous.logical_position,
                    ..Settings::default()
                };
                validate(&migrated)?;
                write_json_atomically(&self.path, &migrated)?;
                return self.load_locked();
            }
        }
        if let Ok(previous) = serde_json::from_slice::<SettingsV5>(&bytes) {
            if previous.schema_version == 5 {
                let migrated = Settings {
                    selected_providers: vec![previous.primary_provider],
                    bubble_enabled: previous.bubble_enabled,
                    start_at_login: previous.start_at_login,
                    notification_enabled: previous.notification_enabled,
                    secondary_notification_enabled: previous.secondary_notification_enabled,
                    logical_position: previous.logical_position,
                    ..Settings::default()
                };
                validate(&migrated)?;
                write_json_atomically(&self.path, &migrated)?;
                return self.load_locked();
            }
        }
        if let Ok(previous) = serde_json::from_slice::<SettingsV1>(&bytes) {
            if previous.schema_version == 1 {
                let migrated = Settings {
                    selected_providers: vec![previous.primary_provider],
                    bubble_enabled: previous.bubble_enabled,
                    start_at_login: previous.start_at_login,
                    logical_position: previous.logical_position,
                    ..Settings::default()
                };
                // Validate before writing, as the legacy path does. An old file
                // carrying an unusable value would otherwise be written out and
                // then quarantined on re-read, discarding position and
                // notification settings that migrated across just fine.
                validate(&migrated)?;
                write_json_atomically(&self.path, &migrated)?;
                // Re-read so the current-schema pass above can repair a
                // retired `selected_pet_id` carried over from the old file.
                return self.load_locked();
            }
        }
        if let Ok(previous) = serde_json::from_slice::<SettingsV2>(&bytes) {
            if previous.schema_version == 2 {
                let migrated = Settings {
                    selected_providers: vec![previous.primary_provider],
                    bubble_enabled: previous.bubble_enabled,
                    start_at_login: previous.start_at_login,
                    notification_enabled: previous.notification_enabled,
                    logical_position: previous.logical_position,
                    ..Settings::default()
                };
                validate(&migrated)?;
                write_json_atomically(&self.path, &migrated)?;
                return self.load_locked();
            }
        }
        if let Ok(previous) = serde_json::from_slice::<SettingsV4>(&bytes) {
            if previous.schema_version == 4 {
                let migrated = Settings {
                    selected_providers: vec![previous.primary_provider],
                    bubble_enabled: previous.bubble_enabled,
                    start_at_login: previous.start_at_login,
                    notification_enabled: previous.notification_enabled,
                    secondary_notification_enabled: previous.secondary_notification_enabled,
                    logical_position: previous.logical_position,
                    ..Settings::default()
                };
                validate(&migrated)?;
                write_json_atomically(&self.path, &migrated)?;
                return self.load_locked();
            }
        }
        if let Ok(previous) = serde_json::from_slice::<SettingsV3>(&bytes) {
            if previous.schema_version == 3 {
                let migrated = Settings {
                    selected_providers: vec![previous.primary_provider],
                    bubble_enabled: previous.bubble_enabled,
                    start_at_login: previous.start_at_login,
                    notification_enabled: previous.notification_enabled,
                    secondary_notification_enabled: previous.secondary_notification_enabled,
                    logical_position: previous.logical_position,
                    ..Settings::default()
                };
                validate(&migrated)?;
                write_json_atomically(&self.path, &migrated)?;
                return self.load_locked();
            }
        }
        if let Ok(legacy) = serde_json::from_slice::<LegacySettings>(&bytes) {
            let migrated = Settings {
                selected_providers: vec![legacy.primary_provider],
                bubble_enabled: legacy.show_bubbles,
                start_at_login: legacy.start_at_login,
                logical_position: legacy.position,
                ..Settings::default()
            };
            validate(&migrated)?;
            write_json_atomically(&self.path, &migrated)?;
            return self.load_locked();
        }
        quarantine(&self.path)?;
        Ok(Settings::default())
    }
}

fn validate(settings: &Settings) -> io::Result<()> {
    if settings.schema_version != SETTINGS_SCHEMA_VERSION {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "unsupported settings schema",
        ));
    }
    let providers = &settings.selected_providers;
    if providers.is_empty() || providers.len() > MAX_SELECTED_PROVIDERS {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "provider selection must hold 1 to 3 providers",
        ));
    }
    if providers
        .iter()
        .enumerate()
        .any(|(index, provider)| providers[..index].contains(provider))
    {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "provider selection has duplicates",
        ));
    }
    if settings
        .antigravity_group
        .as_deref()
        .is_some_and(|group| !is_valid_group_name(group))
    {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "antigravity group is invalid",
        ));
    }
    if !is_valid_pet_id(&settings.selected_pet_id) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "pet id is invalid",
        ));
    }
    if !settings.logical_position.x.is_finite() || !settings.logical_position.y.is_finite() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "position must be finite",
        ));
    }
    Ok(())
}
