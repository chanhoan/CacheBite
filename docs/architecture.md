# CacheBite Architecture

## Purpose

CacheBite is a cross-platform floating desktop pet (Bite) that reports Claude, Codex and Antigravity subscription usage and the host's CPU, RAM and disk load. It targets Windows, macOS, and Linux from one codebase while producing a native package for each operating system.

The first release shows provider-calculated five-hour and weekly usage, remains above normal application windows, hides over full-screen applications, and stays where the user drags it.

## Product boundaries

The initial release includes:

- Claude, Codex and Antigravity subscription usage when the installed CLI exposes compatible authentication; the user selects one to three providers in order.
- Host CPU, RAM and disk: a summary on the overlay, per-volume details in the popover.
- Five-hour and weekly utilization percentages and reset times.
- A transparent, frameless, always-on-top pet window.
- Manual dragging with position persistence and monitor-boundary recovery.
- Automatic hiding while a full-screen application is active.
- Local settings and cached usage snapshots.
- Native packages for Windows, macOS, and Linux.

The initial release does not include:

- A CacheBite cloud service or account system.
- Browser-cookie extraction or web-page scraping.
- API billing analytics for Anthropic Console or OpenAI Platform organizations.
- Uploading credentials, prompts, source code, or session contents.
- Movement around the desktop; Bite walks only inside its home zone within the overlay window.
- A pet picker. v2 bundles Bite alone; retired packages are removed on upgrade.

## Technology

- Desktop runtime: Tauri 2
- Core and native integration: Rust
- UI: Svelte with TypeScript
- Local persistence: versioned JSON for settings and the latest usage snapshot
- CI packaging: GitHub Actions with native Windows, macOS, and Linux runners

Tauri keeps the resident process smaller than an Electron application and allows OS-specific window behavior and credential access to remain in Rust.

## Repository strategy

CacheBite starts as one repository under the owner's personal GitHub account:

```text
github.com/<owner>/CacheBite
```

The repository contains both the Svelte UI and the Rust local backend because they are built, versioned, tested, and released as one desktop application. The Rust backend runs inside the Tauri process and communicates with the renderer through Tauri IPC; it is not a separately deployed HTTP service.

The initial repository layout is:

```text
CacheBite/
  src/                  Svelte UI
  src-tauri/            Rust local backend and platform integration
  pets/                 bundled pet packages
  docs/                 product and engineering documentation
  tests/                cross-layer and packaging tests
  .github/workflows/    native builds for the three operating systems
```

The project does not require a GitHub organization for its initial release. Separate `website`, `cloud-api`, or `pets` repositories are created only if those surfaces later gain independent release cycles. The first release has no CacheBite cloud backend.

## System structure

```text
Pet UI
  -> application state
      -> notification policy
      -> normalized usage service
          -> Claude collector
          -> Codex collector
          -> Antigravity collector (`agy usage --json`)
      -> host metrics sampler
      -> tray mirror (Minimal style only)
      -> window controller
          -> Windows adapter
          -> macOS adapter
          -> Linux adapter
      -> settings and snapshot store
      -> update service
          -> release feed (Tauri updater | fixture)
```

Each component exposes a small interface. Provider-specific response formats never reach the UI, and OS-specific APIs never reach the usage collectors.

## In-app updates

CacheBite updates itself from GitHub Releases with no CacheBite server anywhere in the path.

```text
tag push v0.1.0-beta.5
  -> release.yml derives the version from the tag and builds signed artifacts
  -> draft release; a human publishes it
  -> updater-manifest.yml (on: release published)
       scripts/build_updater_manifest.py
       -> beta.json   (every published release)
       -> stable.json (only when the tag has no pre-release)
       -> uploaded to the fixed-tag `updater` release
  -> CacheBite reads one constant CDN URL and compares with plain semver
```

The manifest is a static file, so there is no API rate limit and no runtime GitHub API call:

```jsonc
{
  "version": "0.1.0-beta.5",
  "notes": "…",
  "pub_date": "2026-08-04T12:00:00Z",
  "platforms": {
    "windows-x86_64":        { "signature": "<minisign>", "url": "https://…-setup.exe" },
    "windows-x86_64-nsis":   { "signature": "<minisign>", "url": "https://…-setup.exe" },
    "windows-x86_64-msi":    { "signature": "<minisign>", "url": "https://….msi" },
    "darwin-aarch64":        { "signature": "<minisign>", "url": "https://…universal.app.tar.gz" },
    "darwin-x86_64":         { "signature": "<minisign>", "url": "https://…universal.app.tar.gz" },
    "linux-x86_64-appimage": { "signature": "<minisign>", "url": "https://….AppImage" },
    "linux-x86_64":          { "signature": "<minisign>", "url": "https://….AppImage" }
  }
}
```

Both macOS keys point at the same universal archive because the plugin resolves `{os}-{arch}-{installer}` then `{os}-{arch}` and stops — there is no `darwin-universal` fallback.

Rules that hold regardless of platform:

- Signature verification is owned by `tauri-plugin-updater` and is fail-closed. There is no bypass flag.
- The channel is derived from the running version, never stored.
- The renderer holds no update authority beyond three panel-only commands; it never calls the plugin.
- Every failure is a typed, recoverable status. Usage collection keeps running through all of them.
- Installing is always explicit. Nothing installs in the background.

## Usage model

Every collector produces the same normalized snapshot:

```text
ProviderUsageSnapshot
  provider: claude | codex | antigravity
  plan_type: optional string
  session: optional UsageWindow
  weekly: optional UsageWindow
  captured_at: ISO 8601 timestamp
  source: oauth_api | cli_rpc | cli_pty | cache
  status: fresh | stale | unavailable | error

UsageWindow
  used_percent: number from 0 through 100
  window_minutes: positive integer
  resets_at: optional ISO 8601 timestamp
```

Provider-calculated utilization is authoritative. CacheBite does not derive subscription quota from locally counted input and output tokens because provider plans may weight models, caching, and tasks differently.

Antigravity reports usage per model group; the selected group's 5-hour and weekly buckets map onto `session`/`weekly`. Only group names cross the IPC boundary, never account identifiers.

### v2 selection and presentation

Settings (schema v9) hold `selected_providers` (one to three, ordered, never empty), `antigravity_group`, `display_as` (`remaining`/`used`), `desktop_style` (`compact`/`full`/`minimal`), `appearance`, `bite_wander`, and the Minimal-only `minimal_mode` (`desktop`/`tray_only`) and `tray_extra` (`none`/`cpu`/`ram`/`disk`). The renderer's `state/usageModel.ts` turns provider states into one row per selected provider and derives everything else from those rows:

- **Main limit (`primaryLimit`)** — the top-most visible selected provider's most-used window (weekly wins a tie). It drives the Compact capsule, the Minimal glow and badge, the tray mirror, and Bite's mood (≥ 70 % used warns, ≥ 90 % is critical, no numbers sleeps). When the top-most provider has no numbers, those pinned surfaces show its state rather than falling back to a lower-ranked provider.
- **Tightest limit (`tightest`)** — the most-used window across every row with numbers; ties keep the earlier row. It drives the multi-provider Compact expanded card header, the Popover header, and Compact's 80 % / 90 % auto-open alert (D1).
- **Colour follows the share used; the number follows `display_as`.** These are display preferences: none of them reaches collection, refresh scheduling or notification routing.
- **No-quota vs not-installed.** The engine folds both into `unavailable`; the renderer separates them with `unavailable_reason`. A provider whose CLI is not installed is hidden, unless that would leave no row.
- **No data at all.** While any provider is still loading the capsule reads `Checking…`; once none is loading and none has numbers it names the first provider's state (`Claude · Sign in needed`, `Open for details`).

## Claude collection

The preferred Claude path calls the Claude Code OAuth usage endpoint directly from the desktop process:

```text
GET https://api.anthropic.com/api/oauth/usage
Authorization: Bearer <Claude Code OAuth access token>
anthropic-beta: oauth-2025-04-20
User-Agent: claude-code/<compatible version>
```

The collector reads credentials through a credential broker, in this order:

1. The `CLAUDE_CODE_OAUTH_TOKEN` environment variable.
2. The active `CLAUDE_CONFIG_DIR` credential file.
3. The default `~/.claude/.credentials.json` credential file.

CacheBite reads no platform keychain, so a credential that exists only there is not found.

The broker returns the bearer token together with the `claudeAiOauth.subscriptionType` recorded beside it, which becomes the snapshot's `plan_type`. That tier is a plan grade rather than an authorization value or an account identifier, so only the token is treated as a secret and zeroized. The usage endpoint carries no tier field, and the `CLAUDE_CODE_OAUTH_TOKEN` path never touches the file, so both cases simply report no tier. `rateLimitTier` sits in the same object and is deliberately left unparsed.

The response's `five_hour` and `seven_day` windows are mapped to the normalized model. The parser accepts known field variants defensively and rejects malformed percentages or reset timestamps.

No Claude CLI fallback is enabled. A future fallback requires a pinned, realistically
tested noninteractive protocol and process-tree cleanup before it may be compiled or
selected at runtime.

## Codex collection

The preferred Codex path delegates authentication and rate-limit retrieval to the installed Codex CLI:

1. Start `codex -s read-only -a never app-server` as a hidden child process.
2. Complete the JSON-RPC initialization handshake.
3. Call `account/rateLimits/read`.
4. Map `primary` to the five-hour window and `secondary` to the weekly window.
5. Stop the child process after receiving the response or reaching the timeout.

This path lets Codex own token refresh, proxy behavior, and certificate handling.

The approval policy is `never` because codex-cli 0.149.0 removed `untrusted`,
leaving only `on-request` and `never`; `-s read-only` remains the sandbox
boundary, and both flags are root options that must precede the subcommand. A CLI
that rejects this fixed argument list exits nonzero without ever speaking the
protocol, which the collector classifies as `cli_incompatible` rather than a
parse failure — retrying cannot fix a rejected invocation, so the panel says so.

For environments where app-server is unavailable, the collector may call the backend contract used by Codex:

```text
GET https://chatgpt.com/backend-api/wham/usage
Authorization: Bearer <Codex access token>
ChatGPT-Account-Id: <account ID when present>
OpenAI-Beta: codex-1
User-Agent: codex-cli
originator: Codex Desktop
```

The credential broker reads the selected `CODEX_HOME/auth.json` without modifying it.
No Codex status fallback is enabled; app-server remains the sole Codex collection path.

## Credential and network security

- Requests go directly from CacheBite to Anthropic or OpenAI. There is no CacheBite relay server.
- Access and refresh tokens are never written to CacheBite settings, caches, or logs.
- Tokens live only for the duration of a request and are not exposed to the Svelte renderer.
- The renderer receives normalized percentages, reset times, source, and status only.
- CacheBite never reads browser cookies.
- Credential files are read-only. CacheBite does not refresh or rewrite provider credentials in the first release.
- Logs redact authorization headers, account identifiers, home paths, and response bodies.
- Provider responses have size limits, timeouts, schema validation, and HTTPS-only endpoints.
- Custom endpoints are not user-configurable in the first release.

Direct provider endpoints are internal CLI contracts rather than stable public subscription APIs. Each provider implementation is isolated behind a collector interface so contract changes can be shipped without changing the rest of the application.

## Refresh and failure policy

- Refresh immediately after startup when credentials are present.
- Poll every 15 minutes by default.
- Debounce focus, resume, and manual refresh requests to protect provider endpoint budgets.
- Apply exponential backoff after consecutive failures.
- Retain the last successful snapshot for up to 30 minutes.
- Mark retained data as stale and show its capture time.
- Drop expired data after the stale window instead of presenting it as current.
- Preserve independent state per provider so one provider's failure does not hide the others.
- Treat missing CLI installation or sign-in as unavailable, not as an application error.

### v1.1 bounded usage history

v2 keeps recording history but exposes no IPC for it and draws no graph; `get_history` was removed. The store, its migration and its retention rules below stay in force so a later surface can read them.

Usage history is a versioned, local engineering cache rather than a claim about a
provider's billing contract. It records successful, fresh samples only. A sample is
appended only when its UTC `captured_at` is materially newer than the latest stored
sample; duplicate and out-of-order timestamps are ignored. Claude and Codex are
independent, and the 5-hour and weekly windows within a provider are independent.

The nominal collection cadence is 15 minutes. Each provider retains at most 30 days
and 3,000 samples. Retention and the cap are enforced on every append and migration.
Provider reset timestamps define discontinuities: a changed or crossed reset creates
a graph gap, and CacheBite never estimates or interpolates between samples. The
history schema is versioned; older supported shapes are migrated and rewritten,
while invalid or unsupported data follows the normal corrupt-store quarantine path.

## Window behavior

The pet is a transparent, frameless window sized to its visual asset. It stays above normal application windows, does not appear as a normal taskbar or Dock window, and accepts pointer input over its visible content.

Dragging pauses interaction animations, moves the window, and persists the final logical position. At startup and after display changes, the window controller clamps the saved position into the nearest available display.

Platform adapters provide:

```text
set_always_on_top
set_taskbar_visibility
detect_fullscreen_application
show_pet
hide_pet
get_display_bounds
register_start_at_login
```

Full-screen detection hides the pet over games, video, and other exclusive full-screen applications. The first release does not attempt to overlay exclusive full-screen content.

### v2 desktop styles and placement

- **Desktop style.** Compact (Bite beside a capsule that opens into a card), Full (a widget with one column per provider, 220/240/360 px wide for 1/2/3 providers, snapped to a work-area corner within 24 px), Minimal (Bite in a 240 px glow with a badge past 70 % used, plus the tray mirror). Sizes and copy come from the design artifact.
- **Overlay fit.** The renderer measures its surface and calls `fit_overlay(width, height, bite)`. `window::fit_keeping_anchor` resizes the window so Bite keeps its screen position; moves that do not change the size, such as walking, need no correction. When the sides flip (Bite dropped past the screen midpoint) the renderer measures again and sends `relayout: true`, so Bite stays where it was dropped. Only moves during or just after a user drag persist the window position; layout moves never do.
- **Popover placement.** `window::place_toward_center` opens the popover beside Bite (or the tray icon) toward the screen centre, flips and clamps it inside the work area with an 8 px margin, and never narrows it. The renderer reports its content's natural height through `resize_panel`; measuring the window instead would ratchet the height upward. The window scrolls whatever does not fit.
- **Gestures.** A single click calls `open_panel` (open-only), a double-click `toggle_panel`, a tray click toggles the popover beside the icon, a right-click asks for the native pet menu.
- **Tray.** Present only in the Minimal style. macOS shows the number as the menu-bar title; Windows shows it in the tooltip because its tray cannot draw text. `update_tray` bounds the title to 8 and the tooltip to 64 characters and rejects control characters. Where no tray host exists (Linux without an indicator) the failure is logged and Bite's own click still opens the popover. Tauri delivers no tray clicks on Linux, so the tray carries a menu (Show / hide usage, Quit). Leaving Minimal stops the refresh spinner.
- **Refresh signal.** The native side emits `provider-refreshing` when a refresh starts, so the overlay can show Bite nibbling and the capsule spinner while only the popover starts refreshes.
- **Startup.** The config windows load while setup is still building collectors, and the state their first reads need is managed only at its end. The renderer therefore retries a rejected startup read briefly (10 × 300 ms) before it shows `CacheBite could not start`.

Linux support targets X11 and Wayland where the compositor permits the required behavior. Unsupported Wayland capabilities degrade visibly: CacheBite reports the unavailable feature rather than silently pretending it is active.

## Asset contract

The visual package is independent of the application core. A pet package contains a manifest plus frame images; the manifest declares the pet identifier, display name, default size, each animation's frames and timing, and optional states. A valid `idle` animation is required, and the asset protocol scope is limited to `$APPDATA/pets/*/frames/*.png`.

v2 ships Bite: `scripts/build-pet-packages.py` cuts the source sheets under `docs/UI-plan/assets/pet/bite` into 87 frames and 11 named clips (`idle`, `walk_left`, `walk_right`, `sit`, `sleep`, `nibble`, `happy`, `click`, `drag`, `warn`, `critical`) and generates the tray icons. `docs/UI-plan/` is source only and never bundled directly. Which clip plays is renderer policy (`motion/biteMotion.ts`); `click`, `happy` and `nibble` play once.

## Packaging

- Windows: MSI and NSIS installer
- macOS: signed and notarized application in a DMG
- Linux: AppImage first, with DEB support after the portable build is stable

Each target is built on its native GitHub Actions runner. Release automation produces checksums. Code signing credentials are supplied only through CI secrets and are never stored in the repository.

## Testing

Unit tests cover response normalization, field variants, invalid payloads, reset timestamps, stale-state transitions, backoff, position clamping, and settings migration.

Integration tests use local mock HTTP servers and fake Claude/Codex executables. They verify headers without recording secret values, RPC handshakes, PTY timeouts, malformed output, missing credentials, and provider isolation.

UI tests verify dragging, persisted position, stale and unavailable states, and animation loading. The renderer E2E (`tests/e2e/renderer.spec.ts`, fixture gateway) checks each desktop style with 1, 2 and 3 providers, the Compact card width, offline dimming, first launch, the Minimal badge, Korean line breaking and the popover's five states. The native E2E (`tests/e2e/native.spec.ts`) drives the real binary: overlay startup, the per-window allowlist in both directions, input validation for `fit_overlay` and `update_tray`, provider counts 1/2/3 and the Full/Minimal sizes in the fixture composition, the update states in Settings, and the credential-free production composition. Platform smoke tests run on Windows, macOS, Linux X11, and at least one Wayland compositor. Packaging tests install, launch, and uninstall each produced artifact.

No test contacts production Anthropic or OpenAI endpoints by default.

## Source precedent

The provider strategy is based on the MIT-licensed Orca implementation at `stablyai/orca`, inspected at commit `319ae4e9eafe8505212851709d70e3c663368a59`. If substantial Orca code is copied rather than independently implemented, its copyright notice and MIT license must accompany that code.
