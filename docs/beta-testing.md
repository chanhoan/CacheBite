# Beta testing guide

CacheBite is a desktop pet (**Bite**) that shows your Claude, Codex, and
Antigravity subscription usage alongside this PC's CPU, RAM, and Disk load.
This guide covers installing a beta build, what this beta is looking for, and
what must never go into a report.

## Before you install

**Nothing is code-signed yet.** Every platform will warn you, and macOS will
refuse outright until you clear the quarantine flag. That is expected at this
stage, not a sign the download is broken — but it also means you should verify
what you downloaded.

```bash
# from the folder holding the downloaded file and SHA256SUMS.txt
sha256sum --ignore-missing --check SHA256SUMS.txt      # Linux
shasum -a 256 --ignore-missing --check SHA256SUMS.txt  # macOS
```

```powershell
# Windows
(Get-FileHash .\CacheBite_0.2.1-beta.1_x64_en-US.msi -Algorithm SHA256).Hash.ToLower()
# compare against the matching line in SHA256SUMS.txt
```

CacheBite checks automatically for newer signed releases (about 30 seconds
after launch, every hour in the background, and when you open the panel at most
once every 15 minutes) and shows the status on the **Version** row under
**Settings → General**. When an update is ready, clicking
**Update available — \<version\>** downloads the build for your platform,
verifies its signature, installs it over the current one, and restarts
CacheBite. Your settings and usage history are kept. (From v2, Bite is the only
bundled pet; stock v1 pet packages — Tabby, Corgi, and Momo — are moved to
`retired-pets/` in the app data folder rather than deleted.)

Builds up to and including `v0.1.0-beta.3` predate the updater and cannot
update themselves — install an updater-enabled release by hand once, and later
ones arrive in-app.

In-app installation is verified on Windows. On macOS and Linux the artifacts
are published and signed and the app will attempt the install, but replacing an
unsigned macOS bundle and rewriting a running AppImage are not yet confirmed on
real hardware. If it fails there, **Settings → General** shows `Update failed`
and your existing build keeps running — install by hand and report it.

## What CacheBite needs to show data

CacheBite reads usage through local tools you have already signed into. It
never asks for a password, never reads browser cookies, and treats credential
files as read-only.

- **Claude** — Claude Code signed in on this machine. On Windows, if local
  credentials are missing, CacheBite automatically falls back to Claude Code
  credentials inside WSL.
- **Codex** — the `codex` CLI on your `PATH` and signed in. On Windows, if
  `codex` is not on your Windows `PATH`, CacheBite automatically falls back to
  `codex` inside WSL.
- **Antigravity** — the `agy` CLI on your `PATH` and signed in **with a Google
  account**. An API-key sign-in has no subscription quota and reports
  `No quota for this sign-in`.

You do not need all three. Claude starts enabled by default, and you can enable
or reorder providers under **Settings → Providers**. A CLI that is not
installed stays disabled in Settings, and a provider you are not signed into
reports `Sign in needed`. Both are expected behavior, not bugs. A provider you
*are* signed into reporting unavailable is worth reporting.

## Install

### Windows

Two installers are attached; either is fine.

- **MSI** — `CacheBite_<version>_x64_en-US.msi`
- **NSIS** — `CacheBite_<version>_x64-setup.exe`

SmartScreen will show "Windows protected your PC". Choose **More info → Run
anyway**. To upgrade manually, install over your existing version.

Uninstall from **Settings → Apps → Installed apps → CacheBite**.

### macOS

The DMG is a universal binary — the same file runs on Apple Silicon and Intel.

The DMG is unsigned and un-notarized, so Gatekeeper blocks it by default. After
dragging CacheBite to Applications:

```bash
xattr -dr com.apple.quarantine /Applications/CacheBite.app
```

Then open it normally. Right-click → Open also works on some macOS versions.

Uninstall by moving the app to the Trash.

### Linux

The AppImage needs WebKitGTK 4.1 present on the host:

```bash
chmod +x CacheBite_<version>_amd64.AppImage
./CacheBite_<version>_amd64.AppImage
```

On Debian/Ubuntu the runtime dependency is `libwebkit2gtk-4.1-0`. In the
**Minimal** style, CacheBite registers a tray icon with a menu
(`Show / hide usage`, `Quit CacheBite`) when an AppIndicator/StatusNotifier
host is present; because Tauri does not deliver tray clicks on Linux,
**Tray only** is ignored and Bite stays on the desktop.

Uninstall by deleting the AppImage.

## First run

- Bite appears on screen in the default **Compact** style. Drag Bite anywhere —
  the position is saved per display.
- **Opening the summary card and usage panel:**
  - **Compact:** hover over Bite or the capsule to morph into a summary card
    (it also auto-opens for 6 seconds when a limit crosses 80% or 90% used).
    **Single-click** Bite to pin or unpin the summary card, and click the card
    to open the full usage panel. **Double-click** Bite to toggle the usage
    panel directly.
  - **Full** and **Minimal (`On desktop`):** **single-click** Bite to open the
    usage panel, or **double-click** Bite to toggle it open or closed.
  - **Minimal (`Tray only`):** click the macOS menu bar item or Windows taskbar
    island (or native tray icon) to toggle the reveal popover with Bite perched
    at the top.
- **Usage panel:** displays each selected provider's 5-hour and weekly usage
  with reset countdowns, followed by CPU, RAM, Disk, and per-volume disk usage.
  The footer has **Refresh now** and **Settings**. Close the panel with **×**
  at its top-right, by double-clicking Bite, or with the hide/show shortcut.
- **Settings** is split into three tabs:
  - **Style:** `Desktop style` (`Minimal` / `Compact` / `Full`), `Minimal`
    options (`Bite`: `On desktop` / `Tray only`; `Tray extra`: `None` / `CPU` /
    `RAM` / `Disk` with a live `Tray` preview), and `Display` (`Show usage as`:
    `Remaining` / `Used`; `Appearance`: `Auto` / `Light` / `Dark`).
  - **Providers:** toggle 1 to 3 of Claude, Codex, and Antigravity; reorder by
    dragging or clicking then pressing `Alt + ↑ ↓` (`Option + ↑ ↓` on macOS) —
    the **top provider** drives Bite's expression, the Compact capsule, and the
    Minimal badge/tray; pick Antigravity's `Model group`; and configure
    **Alerts** (`Notifications` and `Include other providers`).
  - **General:** **Bite** (`Let Bite wander`, `Speech bubbles`), **General**
    (`Open at login`, read-only `Show / hide` shortcut, `Version` and in-app
    updates), and **Quit CacheBite**.
- **Global hide/show shortcut:** fixed at `Ctrl+Shift+H` on Windows/Linux and
  `Cmd+Shift+H` on macOS, displayed read-only under **Settings → General →
  Show / hide**. Pressing it hides or shows Bite and closes the panel (or
  toggles the tray popover in `Minimal → Tray only`). Usage polling keeps
  running in the background while hidden.
- **Quitting CacheBite:** use **Quit CacheBite** at the bottom of
  **Settings → General**, right-click Bite (`Show/Hide usage panel`,
  `Hide pet`, `Quit CacheBite`), or right-click the native tray icon in
  Minimal. You should never need Task Manager.

## What this beta is looking for

1. **Desktop styles and Minimal tray / taskbar island.** Switching between
   `Compact`, `Full`, and `Minimal`; Compact hover morphing and single-click
   pinning; Full snapping flush within 24 px of a work-area corner; Minimal
   `On desktop` glow and 70%+ badge versus `Tray only` reveal popover; macOS
   menu-bar Retina rendering; Windows taskbar island placement, DPI scaling,
   Explorer restarts, and fallback to the native tray icon when the taskbar is
   vertical or crowded; and `Tray extra` (`None` / `CPU` / `RAM` / `Disk`).
2. **Providers, ordering, and Antigravity model groups.** Enabling and
   reordering providers by dragging or `Alt/Option + ↑ ↓`; confirming the top
   provider drives Bite, Compact, and Minimal; switching Antigravity
   `Model group`; checking `Remaining` vs `Used` numbers while colors always
   follow share used (70% orange, 90% red); verifying signed-out, no-quota,
   offline, stale, and Windows WSL fallback states.
3. **Host resource readings.** Confirming CPU, RAM, Disk, per-volume figures in
   the panel, and `Tray extra` match your system monitor and stay responsive.
4. **Drag behavior and panel toggle.** Drag Bite, release it, then move the
   mouse — Bite must return to its usage animation and never stay stuck in the
   drag pose. Verify Compact single-click pin vs double-click panel toggle,
   Full/Minimal single-click open vs double-click toggle, and repeated rapid
   double-clicks alternating open and closed cleanly.
5. **Multi-monitor, DPI, and panel placement.** Mixed-scaling setups, displays
   arranged to the left of or above the primary monitor, unplugging a display
   while Bite sits on it, and confirming the panel flips toward the center and
   stays inside the work area without overflowing.
6. **Hide/show shortcut and conflicts.** Confirm `Ctrl/Cmd+Shift+H` hides Bite
   and the panel (or toggles the tray popover in `Tray only`). If another app
   already owns the combination, confirm CacheBite keeps running with your
   other settings untouched, and that closing the conflicting app and
   restarting CacheBite brings the shortcut back on its own.
7. **Fullscreen auto-hide (Windows only).** Put another app fullscreen — a
   game, a video, a slide deck. Bite, the panel, and the Windows taskbar island
   must disappear, and come back when you leave fullscreen. Repeat the other
   way round: hide Bite deliberately with `Ctrl+Shift+H` or `Hide pet` (or use
   `Minimal → Tray only`), enter fullscreen, and exit. Leaving fullscreen must
   never resurrect a hidden or tray-only Bite.
8. **In-app updates.** Clicking **Update available — \<version\>** under
   **Settings → General** should download, verify, install, and restart while
   preserving settings and history — especially on macOS and Linux, where
   real-hardware replacement is still unverified.

## Reporting

Open an issue with the **Beta report** template. Include your OS and version,
the build and installer you used, your desktop style, which providers are
enabled (and which is first), and the steps that led to what you saw.
Screenshots of Bite, the widget, or the panel are welcome.

### Never include

CacheBite is built so that credentials never reach the screen or the logs, and
a report must not undo that.

- Credential files, API keys, OAuth tokens, or session cookies — in any form,
  including screenshots of a terminal showing them.
- Raw provider API responses.
- Account identifiers, email addresses, or local credential paths belonging to
  your provider accounts.

If a report seems to need any of those to be understood, say so in the issue
and we will find another way to reproduce it.

## Known limits at this stage

- No platform code signing on any platform (updater signatures are separate
  from OS code signing).
- In-app updates are verified on Windows only; macOS and Linux update artifacts
  are published and signed but unverified on real hardware.
- Fullscreen auto-hide works on Windows only. On macOS and Linux, Bite stays
  visible during fullscreen apps — use `Cmd/Ctrl+Shift+H` instead.
- On Windows, the Minimal taskbar island needs a horizontal taskbar with room
  beside the notification area; vertical or tight taskbars fall back to the
  native tray icon and tooltip.
- On Linux, Tauri delivers no tray clicks, so only the tray menu
  (`Show / hide usage`, `Quit CacheBite`) works and `Tray only` is ignored.
  Without an AppIndicator/StatusNotifier host, no tray icon appears.
- Antigravity usage requires a Google sign-in and depends on the `agy` CLI
  output format.
- The hide/show shortcut (`Ctrl/Cmd+Shift+H`) is fixed. If another app holds it
  at launch, CacheBite keeps running without the shortcut until the conflict is
  cleared and CacheBite is restarted.
- From v2, Bite is the only bundled pet; retired v1 packages are archived in
  `retired-pets/`.
- macOS is validation-only until the signing and notarization environment is
  configured.
