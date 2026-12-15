<p align="center">
  <img src="docs/assets/logo.png" alt="Bite, the CacheBite mascot" width="160" />
</p>

<h1 align="center">CacheBite</h1>

<p align="center">
  <b>Bite</b> is a tiny desktop pet that shows your Claude · Codex · Antigravity usage and this PC's CPU/RAM/Disk at a glance.<br />
  Credentials stay local. CacheBite is currently in beta.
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

- **Claude**: Claude Code must be signed in on this machine.
- **Codex**: the `codex` CLI must be on your `PATH` and signed in.
- **Antigravity**: the `agy` CLI must be on your `PATH` and signed in **with a Google account**. An API-key sign-in has no subscription quota, so it shows as unavailable.
- You don't need all three. Turn on only the providers you use. A provider that isn't signed in shows its state (for example `Claude · Sign in needed`) instead of pretending to have data.

---

## Using CacheBite

1. Launch CacheBite and Bite appears on your desktop. Drag it anywhere; the position is remembered per display.
2. **Click** Bite once to open the usage panel. **Double-click** to open or close it. The panel opens beside Bite, toward the centre of the screen.
3. Right-click Bite for `Show usage panel` / `Hide usage panel`, `Hide pet`, and `Quit CacheBite`.
4. The panel shows each selected provider's 5-hour and weekly usage with time to reset, then CPU, RAM, Disk and per-volume usage. `Refresh now` updates right away.
5. `Settings` is organized into **Style / Providers / General** tabs where you can change:
   - **Style**:
     - `Desktop style`: Minimal / Compact / Full
     - `Minimal` options: `Bite` (On desktop / Tray only — hides desktop Bite and opens Bite with the panel from the tray/taskbar), `Tray extra` (None / CPU / RAM / Disk — appends a smaller secondary host metric beside the main limit)
     - `Show usage as` (Remaining / Used), `Appearance` (Auto / Light / Dark)
     - `Bite`: `Let Bite wander`, speech bubbles
   - **Providers**: turn on up to three of Claude, Codex and Antigravity, and reorder them by dragging (or `Alt + ↑ ↓` / `Option + ↑ ↓` on macOS). The **first provider is the main limit**. For Antigravity, pick the model group to show under `Model group`.
   - **General**: alerts (`Notifications`, include other providers), open at login, global shortcut status, and version/updates

<p align="center">
  <img src="docs/assets/screenshots/panel.png" alt="Usage panel: three providers plus CPU, RAM and Disk" width="320" />
  &nbsp;&nbsp;
  <img src="docs/assets/screenshots/settings.png" alt="Settings: desktop style, provider selection and order, display" width="320" />
</p>

Press `Ctrl+Shift+H` on Windows and Linux, or `Cmd+Shift+H` on macOS, to hide or show Bite from anywhere. Hiding Bite also closes the panel. In `Minimal → Tray only`, the shortcut toggles the tray popover instead. The shortcut is fixed. If another app already holds it, Settings shows the conflict and CacheBite keeps running.

Colour always follows the share **used**; the number follows `Show usage as`. A limit turns orange at 70 % used and red at 90 %. Bite's expression, the Compact capsule, and the Minimal badge/tray follow the **first selected provider**, and Bite sleeps while that provider has no data.

---

## Desktop styles

| Compact                                                                                            | Full                                                                                                                     | Minimal                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/assets/screenshots/compact.png" alt="Compact: a capsule beside Bite" width="260" /> | <img src="docs/assets/screenshots/full.png" alt="Full: per-provider bars plus CPU/RAM/Disk in one widget" width="260" /> | <img src="docs/assets/screenshots/minimal.png" alt="Minimal: Bite with a small number badge" width="180" />                                                                                               |
| Shows the first provider's main limit in a capsule; hover morphs smoothly into a summary card.     | Shows every selected provider's 5-hour and weekly bars plus CPU/RAM/Disk in one widget. Snaps to a screen corner.        | Keeps Bite and a small badge on the desktop, or lives in the tray with `Tray only`. Mirrors the main number and optional `Tray extra` as a Retina menu-bar image on macOS or a taskbar island on Windows. |

The number of selected providers (1, 2 or 3) sets the dots in Compact, the bar columns in Full, and the cards in the panel.

---

## How it works

1. CacheBite collects each provider's usage locally. Every provider refreshes on its own 15-minute cycle, so one failing provider never stalls the others.
2. The Rust core normalizes each provider's response into one usage model and samples CPU, RAM and Disk itself.
3. The Svelte renderer receives only that normalized state and draws Bite, the capsule or widget, the panel and Settings.
4. Speech bubbles and notifications react to usage changes detected locally, not to any remote service.

---

## Features

| Area               | What CacheBite does                                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Multiple providers | Pick up to three of Claude, Codex and Antigravity and show them in your order. Antigravity lets you choose a model group.                                          |
| Host resources     | Shows this PC's CPU, RAM and Disk usage on the desktop and in the panel, with per-volume usage in the panel.                                                       |
| Desktop styles     | Minimal (`On desktop` / `Tray only`), Compact and Full, with Light/Dark/Auto appearance.                                                                           |
| Usage panel        | Per-provider 5-hour and weekly usage, time to reset, refresh on demand, and tabbed Settings (Style · Providers · General).                                         |
| Bite               | Changes expression with your first provider's usage, wanders the screen if you let it, and reacts to clicks, drags and tray opens.                                 |
| Tray & taskbar     | In Minimal, mirrors the main limit and optional `Tray extra` (CPU/RAM/Disk) into the macOS menu bar or Windows taskbar island (with tray icon + tooltip fallback). |
| Global shortcut    | `Ctrl/Cmd+Shift+H` hides or shows Bite (or toggles the tray popover in `Tray only`).                                                                               |
| Presentation guard | On Windows, hides Bite and the panel while another app is fullscreen. If you hid Bite yourself, leaving fullscreen does not bring it back.                         |
| In-app updates     | Checks GitHub Releases for signed update files and installs and restarts when you ask.                                                                             |

---

## Updates

CacheBite reads the update manifest published on GitHub Releases and tells you inside the app when a new build with a valid updater signature is available.

- It checks automatically about 30 seconds after launch, every hour in the background, and when you open the panel (at most once every 15 minutes).
- The `Version` row at the bottom of `Settings → General` shows the status. When a build is waiting, click `Update available — <version>` and then `Install and restart`.
- Installing downloads the file for your platform, verifies its signature, installs over the current build and restarts. Settings and history are kept. If anything fails, you only see an error and the running build stays as it is.
- The channel comes from the running version. A pre-release such as `0.2.0-beta.1` checks beta releases; a stable build checks stable releases only.
- In-app installation is verified on Windows. macOS and Linux files are published and signed too, but replacing the app on real hardware is not verified yet.

The renderer never talks to the updater. Checking, downloading, signature verification and installation all run in the Rust core.

---

## Privacy

> CacheBite keeps provider credentials local. Nothing passes through a CacheBite server, and the renderer receives only normalized state.

- CacheBite runs no cloud service.
- Credential access, usage collection, refresh scheduling and storage run in the Rust core.
- Codex and Antigravity usage comes from running each provider's official CLI (`codex`, `agy`) locally.
- CacheBite does not read browser cookies, treats credential files as read-only, and does not estimate quota from token counts.
- Raw provider responses, account identifiers and credential paths never appear in logs or on screen.
- CPU, RAM and Disk figures are read and shown on this machine only.

---

## Beta status and limitations

- Builds carry no platform code signature. Update files carry an updater signature, which is not the same as platform code signing.
- In-app updates are verified on Windows only.
- Fullscreen detection is Windows-only. macOS and Linux show it as unavailable in Settings.
- On Linux, Tauri delivers no tray clicks, so only the tray menu (Show / hide usage, Quit) works and `Tray only` is ignored. Without an indicator host, no tray appears.
- Antigravity usage needs a Google sign-in. If the `agy` CLI changes its output format, Antigravity may show an error until CacheBite is updated.
- The hide/show shortcut is fixed. If another app already holds it, CacheBite reports it as unavailable.
- From v2 the bundled pet is Bite alone. Earlier Tabby, Corgi and Momo packages are moved to `retired-pets/`, never deleted.

---

## Release engineering

- Pushing a tag creates a draft GitHub release with per-platform installers, checksums and signed update files.
- Publishing a release is manual. While a release is a draft, the updater does not offer it.
- Publishing regenerates the channel manifests. Every published release updates `beta.json`; `stable.json` changes only when a non-pre-release version is published.
- macOS ships as one Universal DMG.

---

## License

No project license has been selected yet. Until one is added, all rights are reserved.
