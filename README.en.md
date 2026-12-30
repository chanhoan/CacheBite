<p align="center">
  <img src="docs/assets/logo.png" alt="Bite, the CacheBite mascot" width="160" />
</p>

<h1 align="center">CacheBite</h1>

<p align="center">
  <b>A desktop pet app that shows your Claude · Codex · Antigravity usage.</b><br />
  No more opening a web page or running a command every time you want to check.<br />
  Windows · macOS · Linux · Credentials never pass through a CacheBite server · Beta
</p>

<p align="center">
  <a href="README.md">한국어</a> · English
</p>

<p align="center">
  <img alt="Beta" src="https://img.shields.io/badge/status-beta-orange" />
  <img alt="Local only" src="https://img.shields.io/badge/privacy-local--only-success" />
  <img alt="Windows" src="https://img.shields.io/badge/platform-Windows-blue" />
  <img alt="macOS" src="https://img.shields.io/badge/platform-macOS-lightgrey" />
  <img alt="Linux" src="https://img.shields.io/badge/platform-Linux-yellow" />
  <img alt="Tauri 2" src="https://img.shields.io/badge/runtime-Tauri%202-24C8DB" />
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#using-cachebite">Using CacheBite</a> ·
  <a href="#desktop-styles">Desktop styles</a> ·
  <a href="#features">Features</a> ·
  <a href="#updates">Updates</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#beta-status-and-limitations">Beta status</a>
</p>

<p align="center">
  <img
    src="docs/assets/demo.gif"
    alt="A capsule beside Bite shows the remaining limit, hovering expands it into a card, Bite's expression changes when a limit is almost out, and the usage panel opens"
    width="790"
  /><br />
  <sub>Recorded with demo data.</sub>
</p>

<p align="center">
  <img
    src="docs/assets/screenshots/hero.png"
    alt="The Compact capsule, the Full widget, and the usage panel with three providers and CPU/RAM/Disk"
    width="960"
  />
</p>

---

## Quick start

> **Unsigned beta:** CacheBite builds carry no platform code signature. Windows shows a SmartScreen warning, and macOS Gatekeeper blocks the DMG until you clear its quarantine attribute. Linux uses an AppImage and needs WebKitGTK 4.1 on the system.

Download the latest beta from [GitHub Releases](https://github.com/chanhoan/CacheBite/releases).

| Platform | Installer               | Notes                                                    |
| -------- | ----------------------- | -------------------------------------------------------- |
| Windows  | MSI and NSIS installers | Install over your existing version to upgrade.           |
| macOS    | Unsigned Universal DMG  | One file for Apple Silicon and Intel. Not notarized.     |
| Linux    | AppImage                | Needs WebKitGTK 4.1 and the usual desktop prerequisites. |

Before installing, check the download against `SHA256SUMS.txt`. Per-platform install steps and how to report beta issues are in [docs/beta-testing.md](docs/beta-testing.md).

If you already run `v0.1.0-beta.4` or later, you can update from inside the app. See [Updates](#updates).

### Before first launch

- **Claude**: Claude Code must be signed in on this machine. On Windows, if local credentials are missing, CacheBite automatically falls back to Claude Code credentials inside WSL.
- **Codex**: the `codex` CLI must be on your `PATH` and signed in. On Windows, if `codex` is not on your Windows `PATH`, CacheBite automatically falls back to `codex` inside WSL.
- **Antigravity**: the `agy` CLI must be on your `PATH` and signed in **with a Google account**. An API-key sign-in has no subscription quota, so it shows `No quota for this sign-in`.
- You don't need all three. Claude starts enabled by default, and you can enable and reorder the providers you use under `Settings → Providers`. Uninstalled CLIs stay disabled in Settings, and a provider that isn't signed in shows its state (for example `Claude · Sign in needed`) instead of pretending to have data.

---

## Using CacheBite

1. Launch CacheBite and Bite appears on your desktop in the default `Compact` style. Drag it anywhere; the position is remembered per display.
2. Opening the summary card and usage panel depends on the style:
   - **Compact**: hover over Bite or the capsule to smoothly morph into a summary card (it also auto-opens for 6 seconds when a limit crosses 80% or 90% used). **Single-click** Bite to pin or unpin the summary card, and click the expanded card to open the full usage panel. **Double-click** Bite to toggle the usage panel directly.
   - **Full · Minimal (`On desktop`)**: **single-click** Bite to open the usage panel, or **double-click** Bite to toggle it open or closed.
   - **Minimal (`Tray only`)**: click the macOS menu bar item or Windows taskbar island (or tray icon) to toggle the reveal popover with Bite perched at the top.
   - The panel opens beside Bite toward the centre of the screen (or beside the tray/taskbar item when opened from there). Close it with `×`, by double-clicking Bite, or with the global shortcut.
3. Right-click Bite for `Show usage panel` / `Hide usage panel`, `Hide pet`, and `Quit CacheBite`. Right-click the native tray icon in Minimal for `Show / hide usage` and `Quit CacheBite`.
4. The usage panel shows each selected provider's 5-hour and weekly usage with time to reset, followed by CPU, RAM, Disk, and per-volume disk usage. Click `Refresh now` to refresh immediately, or `Settings` to configure CacheBite.

<p align="center">
  <img src="docs/assets/screenshots/panel.png" alt="Usage panel: three providers plus CPU, RAM, Disk, and per-volume usage" width="320" />
</p>

5. `Settings` is organized into **Style / Providers / General** tabs:
   - **Style**:
     - `Desktop style`: `Minimal` / `Compact` / `Full`
     - `Minimal` options (shown when `Minimal` is selected): `Bite` (`On desktop` / `Tray only`), `Tray extra` (`None` / `CPU` / `RAM` / `Disk` — appends a smaller secondary host metric beside the main limit, previewed live in the `Tray` chip below)
     - `Display`: `Show usage as` (`Remaining` / `Used`), `Appearance` (`Auto` / `Light` / `Dark`)
   - **Providers**:
     - `Providers`: enable 1 to 3 of Claude, Codex, and Antigravity (at least one stays on), and reorder them by dragging or clicking then pressing `Alt + ↑ ↓` (`Option + ↑ ↓` on macOS). The **top provider is the main limit**. When Antigravity is enabled, pick its model group under `Model group`.
     - `Alerts`: `Notifications` (desktop alerts on critical, exhausted, or sign-in-required states) and `Include other providers` (extend alerts to other selected providers beyond the first)
   - **General**:
     - `Bite`: `Let Bite wander` (walk inside its home zone) and `Speech bubbles`
     - `General`: `Open at login`, `Show / hide` (read-only platform shortcut), and `Version` (current version and update status / one-click install)
     - `Quit CacheBite`: exit the app

| Style                                                                                                                                                       | Providers                                                                                                                                                                | General                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/assets/screenshots/settings.png" alt="Settings Style tab: desktop style, Minimal tray options with live preview, and display" width="250" /> | <img src="docs/assets/screenshots/settings-providers.png" alt="Settings Providers tab: provider toggles, reordering, Antigravity model group, and alerts" width="250" /> | <img src="docs/assets/screenshots/settings-general.png" alt="Settings General tab: Bite behaviour, open at login, shortcut, version, and quit" width="250" /> |

Press `Ctrl+Shift+H` on Windows and Linux, or `Cmd+Shift+H` on macOS, to hide or show Bite from anywhere. Hiding Bite also closes the panel. In `Minimal → Tray only`, the shortcut toggles the tray popover instead. The shortcut is fixed and shown read-only under `Settings → General → Show / hide`. If another app already holds the combination, CacheBite keeps running without losing other settings.

Colour always follows the share **used**; the number follows `Show usage as`. A provider limit turns orange at 70% used and red at 90% (host CPU/RAM/Disk turn orange above 70% and red above 90%). Bite's expression, the Compact capsule, and the Minimal glow, badge, and tray mirror follow the **first selected provider**, and Bite sleeps when that provider has no data or after 5 minutes without pointer input.

---

## Desktop styles

| Compact                                                                                                                                | Full                                                                                                                                                                                                                      | Minimal                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/assets/screenshots/compact.png" alt="Compact: a capsule beside Bite" width="260" />                                     | <img src="docs/assets/screenshots/full.png" alt="Full: per-provider bars plus CPU/RAM/Disk in one widget" width="260" />                                                                                                  | <img src="docs/assets/screenshots/minimal.png" alt="Minimal: Bite with a severity glow and 70%+ number badge" width="190" />                                                                                                                                                                                  |
| Shows the first provider's main limit and per-provider status dots in a capsule. Hover or click to morph smoothly into a summary card. | Shows every selected provider's 5-hour and weekly bars (one provider: big number + horizontal bars; two or three: vertical capsules) plus CPU/RAM/Disk in one widget. Snaps magnetically within 24 px of a screen corner. | In `On desktop`, keeps Bite in a severity glow and shows a badge only at 70%+ used (or briefly after a reset). `Tray only` hides desktop Bite. Mirrors the main number and optional `Tray extra` in the macOS menu bar (Retina template image) or Windows taskbar island (with tray icon + tooltip fallback). |

| Compact summary card (hover · click · 80%/90% alert)                                                                                                                   | Minimal · `Tray only` popover                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| <img src="docs/assets/screenshots/compact-card.png" alt="Compact summary card expanded on hover" width="260" />                                                        | <img src="docs/assets/screenshots/tray-only.png" alt="Minimal Tray only reveal popover with Bite above usage" width="250" />               |
| Hovering the capsule or clicking Bite reveals 5-hour and weekly bars for every selected provider plus CPU, RAM, and Disk. Click the card to open the full usage panel. | In `Minimal → Tray only`, clicking the menu bar item or taskbar island reveals Bite in its glow right above the usage panel in one motion. |

The number of selected providers (1, 2, or 3) sets the dots in Compact, the bar layout in Full, and the cards in the panel.

---

## How it works

1. CacheBite collects each provider's usage locally. Every provider refreshes on its own 15-minute cycle, so one failing provider never stalls the others. Antigravity auto-refreshes while selected in `Settings → Providers` and refreshes once immediately when you change `Model group`.
2. The Rust core normalizes each provider's response into one usage model and samples CPU/RAM (every 2 seconds) and Disk (every 30 seconds) directly.
3. The Svelte renderer receives only that normalized state and draws Bite, the capsule or widget, the panel, Settings, and the Windows taskbar island.
4. Speech bubbles and notifications react to usage changes detected locally, not to any remote service.

---

## Features

| Area                   | What CacheBite does                                                                                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Multiple providers     | Pick 1 to 3 of Claude, Codex, and Antigravity in your order. Antigravity lets you pick a model group, and Windows supports WSL fallback for Claude and Codex.      |
| Host resources         | Shows this PC's CPU, RAM, and Disk usage on the desktop and in the panel, with per-volume usage in the panel.                                                      |
| Desktop styles         | Minimal (`On desktop` / `Tray only`), Compact, and Full, with Auto/Light/Dark appearance.                                                                          |
| Usage panel & Settings | Per-provider 5-hour and weekly usage, time to reset, refresh on demand, and tabbed Settings (Style · Providers · General).                                         |
| Bite                   | Changes expression with your first provider's usage, wanders its home zone if you let it, and reacts to clicks, drags, refreshes, resets, and tray opens.          |
| Tray & taskbar         | In Minimal, mirrors the main limit and optional `Tray extra` (CPU/RAM/Disk) into the macOS menu bar or Windows taskbar island (with tray icon + tooltip fallback). |
| Global shortcut        | `Ctrl/Cmd+Shift+H` hides or shows Bite and the panel (or toggles the tray popover in `Tray only`).                                                                 |
| Presentation guard     | On Windows, hides Bite, the panel, and the taskbar island while another app is fullscreen. If you hid Bite yourself, leaving fullscreen does not bring it back.    |
| In-app updates         | Checks GitHub Releases automatically for signed update files and installs and restarts in one click from `Settings → General`.                                     |

---

## Updates

CacheBite reads the update manifest published on GitHub Releases and tells you inside the app when a new build with a valid updater signature is available.

- It checks automatically about 30 seconds after launch, every hour in the background, and when you open the panel (at most once every 15 minutes).
- The `Version` row in `Settings → General` shows the status. When a build is waiting, click `Update available — <version>` to start installing right away.
- Installing downloads the file for your platform, verifies its signature, installs over the current build, and restarts. Settings and history are kept. If anything fails, the row shows `Update failed` and the running build stays as it is.
- The channel comes from the running version. A pre-release such as `0.2.1-beta.1` checks beta releases; a stable build checks stable releases only.
- In-app installation is verified on Windows. macOS and Linux files are published and signed too, but replacing the app on real hardware is not verified yet.

The renderer never talks to the updater. Checking, downloading, signature verification, and installation all run in the Rust core.

---

## Privacy

> CacheBite keeps provider credentials local. Nothing passes through a CacheBite server, and the renderer receives only normalized state.

- CacheBite runs no cloud service.
- Credential access, usage collection, refresh scheduling, and storage run in the Rust core.
- Codex and Antigravity usage comes from running each provider's official CLI (`codex`, `agy`) locally.
- CacheBite does not read browser cookies, treats credential files as read-only, and does not estimate quota from token counts.
- Raw provider responses, account identifiers, and credential paths never appear in logs or on screen.
- CPU, RAM, and Disk figures are read and shown on this machine only.

---

## Beta status and limitations

- Builds carry no platform code signature. Update files carry an updater signature, which is not the same as platform code signing.
- In-app updates are verified on Windows only.
- Fullscreen auto-hide is Windows-only. On macOS and Linux, Bite stays visible when another app enters fullscreen — use `Cmd/Ctrl+Shift+H` instead.
- The Windows taskbar island requires a horizontal taskbar with room beside the notification area. On a vertical or tight taskbar, it automatically falls back to the native tray icon and tooltip.
- On Linux, Tauri delivers no tray clicks, so only the tray menu (`Show / hide usage`, `Quit CacheBite`) works and `Tray only` is ignored. Without an indicator host (AppIndicator/StatusNotifier), no tray icon appears.
- Antigravity usage needs a Google sign-in. If the `agy` CLI changes its output format, Antigravity may show an error until CacheBite is updated.
- The hide/show shortcut (`Ctrl/Cmd+Shift+H`) is fixed. If another app already holds it, CacheBite keeps running without the shortcut; closing the conflicting app and restarting CacheBite restores it.
- From v2 the bundled pet is Bite alone. Earlier v1 Tabby, Corgi, and Momo packages are moved to `retired-pets/` in the app data folder, never deleted.

---

## Release engineering

- Pushing a tag creates a draft GitHub release with per-platform installers, checksums, and signed update files.
- Publishing a release is manual. While a release is a draft, the updater does not offer it.
- Publishing regenerates the channel manifests. Every published release updates `beta.json`; `stable.json` changes only when a non-pre-release version is published.
- macOS ships as one Universal DMG.

---

## License

[MIT](LICENSE). Provider names and logos are trademarks of their respective owners and are not covered by this license.
