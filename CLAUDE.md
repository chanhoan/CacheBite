# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

CacheBite is a local Tauri 2 desktop pet (Bite) that surfaces Claude, Codex and Antigravity subscription usage plus host CPU/RAM/Disk **without sending credentials through any CacheBite server**. Credentials never reach the renderer. The Svelte/TypeScript renderer is a pure presentation layer; all credential access, provider collection, refresh scheduling, persistence, and platform policy live in Rust under `src-tauri/`.

## Commands

Prereqs: Node 22, pnpm 10.15.1 (via `corepack`), Rust toolchain pinned in `rust-toolchain.toml`. Linux native build also needs WebKitGTK 4.1, AppIndicator, librsvg, `patchelf`.

```bash
pnpm install --frozen-lockfile
pnpm dev                      # renderer only (Vite, port 1420)
pnpm tauri dev                # full desktop app
pnpm tauri build --debug      # debug bundles under src-tauri/target/debug/bundle/
pnpm test:ci                  # svelte-check + eslint + prettier + vitest coverage + vite build
pnpm test                     # vitest run (renderer unit tests)
pnpm test:coverage            # vitest run --coverage
pnpm check                    # svelte-check only
pnpm lint                     # eslint + prettier --check

# single renderer test file / single test
pnpm vitest run src/lib/interaction/petPointer.test.ts
pnpm vitest run -t "clamps inside the selected display"

# native (Rust) tests
cargo test --manifest-path src-tauri/Cargo.toml --all-features
cargo test --manifest-path src-tauri/Cargo.toml window::tests   # single module

# E2E (WebdriverIO): renderer-only vs full native
pnpm test:e2e:renderer        # wdio.browser.conf.ts

# Native E2E drives an already-built debug binary — it does not build one, and
# wdio.conf.ts throws at config load unless the expected mode is declared.
pnpm tauri build --debug --no-bundle --features webdriver
CACHEBITE_E2E_FIXTURES=1 CACHEBITE_EXPECTED_COLLECTOR_MODE=fixture pnpm test:e2e
# the production-composition smoke instead uses CACHEBITE_EXPECTED_COLLECTOR_MODE=production
# with no fixtures; override the binary path with CACHEBITE_APPLICATION

python3 scripts/build-pet-packages.py   # regenerate the bundled Bite package and tray icons from docs/UI-plan/assets/pet/bite
python3 scripts/build_updater_manifest.py --self-test   # updater channel-manifest generator assertions
```

Coverage gate is 80% on branches/functions/lines/statements (`vite.config.ts`); `test:ci` enforces it.

## Architecture

**Renderer ↔ native boundary is the spine.** The renderer only ever talks to Rust through one typed gateway:

- `src/lib/api/gateway.ts` — `AppGateway` interface + `tauriGateway` implementation. Every wire DTO (`ProviderBackendStateWire`, `AppSettings`, `HostMetricsWire`, `PlatformCapabilities`, `CollectorMode`, …) is defined here. This is the contract; changes must stay in sync with the Rust IPC commands.
- Native commands registered in `src-tauri/src/lib.rs` `invoke_handler!`: `get_collector_mode`, `get_provider_states`, `get_host_metrics`, `get_settings`, `get_pet_package`, `get_platform_capabilities`, `save_position`, `refresh_provider`, `update_settings`, `toggle_panel`, `open_panel`, `fit_overlay`, `update_tray`, `show_pet_menu`, `resize_panel`, `hide_panel`, `quit`, `get_update_state`, `check_for_update`, `install_update`, `get_tray_status`, `click_island`. Implementations live in `refresh/ipc.rs`, with `fit_overlay` in `refresh/placement.rs`, `update_tray` in `tray.rs`, the update commands in `update/ipc.rs` and `get_host_metrics` in `host/` — split out because `refresh/ipc.rs` sits near the 800-line ceiling. `get_history` was removed in v2 (history is still recorded, nothing reads it). `apply_invoke_handler` is duplicated under `#[cfg(feature = "webdriver")]` / `#[cfg(not(...))]` — the webdriver build additionally exposes `get_window_states` and `get_update_probe_count` for E2E assertions. Adding a command means editing **both** arms plus `NativeCommand`/`command_allowed` in `window/mod.rs`.
- `src/lib/api/fixtureGateway.ts` is the deterministic renderer-side fixture used in tests/E2E — mirror the real gateway shape when adding methods. Query parameters pick the variant: `?providers=1|2|3`, `?scenario=healthy|calm|mixed|offline|loading`, `?style=compact|full|minimal`, `?displayAs=remaining|used`, `?minimal=desktop|tray_only`, `?extra=none|cpu|ram|disk`. Every number comes from the design artifact's scenarios, so a fixture screen can be compared with its artboard value for value.

**Native layers (`src-tauri/src/`):**

- `collectors/` — provider collection. `claude.rs` (fixed HTTPS Claude Code OAuth usage endpoint), `codex.rs` (`codex -s read-only -a never app-server` + JSON-RPC `initialize` handshake then `account/rateLimits/read`), `broker.rs` (read-only credential selection), `fallback.rs`, `wsl.rs`. Parsers are isolated, size/time-bounded, and fail with typed provider-scoped outcomes rather than propagating raw errors.
- `refresh/` — one independent refresh **actor** per provider (`actor.rs`), the orchestrating `service.rs`, `ipc.rs` (the Tauri command surface, emits `provider-refreshing` when a refresh starts) and `placement.rs` (popover anchoring, `fit_overlay`, Full-widget corner snap). Providers refresh independently; one failing collector must not stall the others.
- `store/` — persistence: `settings.rs` (schema v9; v8 upgrades in place because the two v9 fields are `#[serde(default)]`), `history.rs`, `snapshots.rs`, `pets.rs`. v2 bundles Bite alone: every package under `resources/pets/` installs into the app-data pet directory on first launch (`install_bundled_pet_packages` in `lib.rs`), repairing incomplete installs. Retired ids (`RETIRED_PETS`: cat, tabby, corgi, momo) that still look stock are moved to `retired-pets/`, never deleted — a stock display name cannot prove the frames are unedited.
- `window/` — display geometry, pointer policy, **and platform visibility policy**. Geometry (all against the _work area_, monitor minus taskbar/dock): DPI conversion, clamping to the nearest remaining display incl. negative coords, `place_toward_center` (popover opens toward screen centre, flips and clamps by `PLACEMENT_MARGIN` 8 px), `fit_keeping_anchor` (overlay resize keeps Bite's screen position), `snap_to_corner` (Full widget, 24 px). Policy: the per-window command allowlist (`command_allowed`), the hide/show hotkey constant and its capability mapping, `panel_toggle`, `apply_fullscreen`, and `should_restore_overlay_after_fullscreen`. These are pure functions so both branches stay test-covered; `lib.rs` calls them from single expressions with no conditional of its own.
- `update/` — in-app updates. `channel.rs` (pure: `channel_for_version`, `manifest_url`, `should_check` and the three cadence constants), `state.rs` (pure: `UpdateStatus`/`UpdateFailure`/`UpdateStateDto`, note truncation), `feed.rs` (`ReleaseFeed` trait + `TauriUpdaterFeed` + `FixtureFeed`, mirroring the `Collector` split), `service.rs` (the actor and its `watch` channel), `ipc.rs` (commands + `emit_update_state`). Cadence: startup +30 s, background sweep every 1 h, on panel reveal with a 15-minute floor, and the manual Settings button with no floor — all four share one `should_check`, differing only by interval.
- `tray.rs` — the Minimal style's tray / menu-bar mirror (`update_tray`, `get_tray_status`, refresh spinner).
- `island.rs` — the Windows taskbar island (`island` window, `click_island`): an always-on-top window **owned by** `Shell_TrayWnd` beside the notification area, drawing the tray mirror the way macOS shows it in the menu bar. Never a child of the taskbar — WebView2 parented into another process paints but gets no input. A 1 s monitor follows the taskbar, re-owns after an Explorer restart, hides over fullscreen apps, and hands the tray icon back whenever it cannot attach.
- `host/` — CPU/RAM/Disk sampler (`get_host_metrics`; per-volume details only for the panel).
- `domain.rs` — normalized provider state shared across layers.

**Renderer layers (`src/lib/`):**

- `contracts/domain.ts` + `state/` (`engine.ts`, `usageModel.ts`, `hostModel.ts`, `updatePresentation.ts`, `theme.ts`) — normalize gateway DTOs into the one usage model every surface reads (rows, tightest limit, per-surface copy). Pure, heavily unit-tested.
- `interaction/` — pointer/drag, bubble, notification, and event **policies** as pure reducers (`petPointer.ts`, `bubblePolicy.ts`, `notificationPolicy.ts`, `eventPolicy.ts`). Behavior tested here, not in Svelte components.
- `motion/` — Bite's motion rules (`biteMotion.ts`: `pickNextClip`, `walkTarget`, `homeZone`, auto-open) and frame timing (`clipPlayer.ts`). Pure.
- `assets/` — pet manifest validation (`manifest.ts`) and frame URL resolution (`resolver.ts`) against the locked asset-protocol scope.
- `stores/` — Svelte stores wiring gateway → components (`providers.ts`, `settings.ts`, `interaction.ts`).
- `components/` — Svelte views: `OverlayStage` (overlay root) with `CompactIsland`, `FullShelf`, `MinimalAmbient` and `BiteSprite`; `Popover` (the panel) with `HostSection` and `SettingsView`; small controls `Switch`, `Segmented`, `SpeechBubble`; copy helper `systemGuidance.ts`.

**Two windows** (`src-tauri/tauri.conf.json`): `overlay` (transparent, always-on-top, frameless pet) and `panel` (the shared popover, hidden until `open_panel`/`toggle_panel` or a tray click). Both load `index.html` with a `?window=` query param that selects which surface mounts.

## Invariants — do not break

- **Privacy contract:** renderer DTOs and logs must exclude authorization values, raw provider bodies, account identifiers, and credential paths. CacheBite does not read browser cookies, rewrite credential files, or estimate quota from token counts. CI has secret/renderer-endpoint guards (`ci.yml`).
- **Fixture vs production collector modes:** tests set `CACHEBITE_E2E_FIXTURES=1` to swap every collector for deterministic _unavailable_ fixtures. The separate production-composition smoke runs the real composition with credentials absent and Codex pointed at a nonexistent path — it does not request a manual refresh. Keep these two modes distinct (`collector_mode_distinguishes_...` test in `lib.rs`).
- **Unverified platform capabilities report `unavailable`**, never a provider failure. Fullscreen detection is implemented on **Windows only** (`cfg!(windows)` gate in `refresh/ipc.rs`); every other platform reports `unavailable` rather than pretending it works. The same rule covers the hotkey: a failed global-shortcut registration becomes a `HideShowHotkeyCapability` diagnostic surfaced through `get_platform_capabilities` — it is never written to the settings file.
- **Renderer command authority is per-window.** `window::command_allowed(window_label, command)` is the allowlist: `overlay` may only read state, save its position, `toggle_panel` (double-click), `open_panel` (single click, open-only), `fit_overlay`, `update_tray`, and `show_pet_menu` (the popup request — item actions run in Rust via `pet_menu_action`); `panel` owns `refresh_provider`, `update_settings`, `resize_panel`, `hide_panel`, `quit` and the update commands; `island` may only `get_tray_status` and `click_island`. Native → renderer events: provider states, `settings-updated`, update state, `provider-refreshing`. Pet-menu **ids and dispatch** live in `window/mod.rs` (policy); the menu's **UI copy** lives in `refresh/ipc.rs` so wording changes never touch policy tests. Menu build/popup failures surface as `IpcError::MenuUnavailable`. The menu's "Hide pet" is an explicit hide (`hide_overlay_from_menu`), not a toggle — the hotkey stays live while the popup is open, so a toggle could surprise-reshow a pet the user just hid. Any other label is denied outright. A new command must be added to `NativeCommand`, to this allowlist, to both `apply_invoke_handler` arms, and to `AppGateway` — skipping the allowlist silently denies it at runtime.
- **Pet manifest contract:** packages require a valid `idle` state; asset protocol scope is locked to `$APPDATA/pets/*/frames/*.png` (`tauri.conf.json`). Directory names must satisfy `is_valid_pet_id` or the installer skips them. Bite's 11 clips play by name; `click`, `happy` and `nibble` are one-shot (`ONE_SHOT_CLIPS`, a renderer constant — the manifest schema is unchanged). `docs/UI-plan/` art is _source only_ — never bundled into a release directly; it flows through `scripts/build-pet-packages.py`.
- **Desktop style is display-only.** `desktop_style` (compact/full/minimal), `appearance`, `bite_wander` and `display_as` change only what is drawn; they never reach collection, refresh scheduling or notification routing. Colour always follows the share _used_; the number follows `display_as`. With no numbers and nothing loading, the capsule names the first provider's state (`Claude · Sign in needed`) instead of `Checking…`.
- **Bite's motion rules are pure and pinned by tests** (`motion/biteMotion.ts`): clip priority click/drag → critical → warn → nibble/happy → weighted random; walks never head into the home-zone wall, are cut to the room left and dropped below `MIN_WALK_PX` (8), direction is weighted toward the middle, and Bite sleeps while no provider has data.
- **Placement.** The popover opens beside Bite (or the tray icon) toward screen centre, flips and clamps inside the work area, and never shrinks its width. The renderer measures its content's natural height, never the window's (that ratchets the height upward), and the window scrolls what does not fit. An overlay resize goes through `fit_overlay` and keeps Bite where it stood; same-size moves such as walking need no correction, except the re-layout after the sides flip (`relayout: true`). Only user drags persist the window position — layout moves (the card growing upward) never do.
- **Tray** exists only in the Minimal style: macOS shows the number as the menu-bar title, Windows in the tooltip (D2). Its menu (Show / hide usage, Quit) is the only action on Linux, where Tauri delivers no tray clicks. Leaving Minimal stops the refresh spinner; a late `busy` update cannot restart it. `update_tray` rejects a title over 8 or a tooltip over 64 characters, or any control character (`invalid_tray_text`). A missing tray host (Linux without an indicator) only logs; nothing may assume the tray exists.
- **Codex `initialize` RPC requires `clientInfo{name,version}`** or the provider drops to error (stderr is nulled, so no debug logs surface).
- **Panel visibility policy:** the panel is always-on-top and is dismissed only by explicit gestures — its `✕` control, a pet double-click, a tray click, or the hide/show hotkey — never by focus loss or an outside click. A single click on Bite calls `open_panel`, which only ever opens. `toggle_panel` decides via `panel_toggle(visible, reveal_pending)` from the panel's real visibility **plus any pending reveal**, so the renderer never keeps its own copy of the panel state. A reveal is deferred until the renderer reports its content height or `PANEL_LAYOUT_GRACE` (150 ms) elapses; without counting that pending reveal as visible, a second double-click inside the window would re-arm the reveal instead of cancelling it. The footer `Quit` is `app.exit(0)`, not a panel hide.
- **Update authority and channel.** The renderer never talks to `tauri-plugin-updater`; the capability files must contain no `updater:*` permission, or the webview gains a bypass around `command_allowed`. The channel is derived from the running version (`update::channel_for_version`) and never persisted — a stored channel could record a beta opt-in no migration would undo. `stable.json` never lists a pre-release, so a release build cannot be pulled onto beta. `bundle.createUpdaterArtifacts` stays `false` in the committed config; CI enables it through the generated `src-tauri/tauri.release.conf.json` so a contributor without the signing key can still build. That same generated config makes the **git tag** the source of truth for `version` — the committed `0.1.0` ranks _above_ every `0.1.0-beta.N`, so shipping it would make the updater offer nothing. The MSI additionally needs a numeric `bundle.windows.wix.version` because WiX rejects a non-numeric pre-release. A manifest missing this platform's key returns `ArtifactMissing` on **every** check, including when the client already matches the manifest version — `Updater::check` resolves the artifact before it consumes the version comparison — so `ArtifactMissing` is never evidence that an update is waiting.
- **Overlay visibility has two independent drivers and one latch.** The global hotkey is `DEFAULT_HIDE_SHOW_HOTKEY` = `CommandOrControl+Shift+H`, deliberately **not** user-configurable — a stored binding could record itself as disabled and no migration would undo it. The Windows fullscreen monitor (`start_fullscreen_monitor`, spawned in `lib.rs` setup) hides the overlay independently. `OverlayHideGate.user_hidden` is the latch both consult: `should_restore_overlay_after_fullscreen` returns `false` when the user hid the pet explicitly, so leaving fullscreen must never resurrect it. Usage collection keeps running while the overlay is hidden. `OverlayHideGate` must be `manage`d before the shortcut can fire, or a hotkey press panics on `app.state()`.

## Authoritative docs

`docs/architecture.md` and `docs/ui-contract.md` are the source of truth for architecture and presentation contracts — consult before changing the boundary or view models. The design artifact (https://claude.ai/artifact/FvHUSornvQ7TuJ9j3CqnsD) is the single source for UI copy, sizes and states; when the docs disagree with it, the artifact wins.

## CI / release

- `ci.yml`: frontend checks, ≥80% coverage gates, renderer E2E, Rust fmt/clippy/tests, dependency audit, license inventory, secret guards.
- `native-smoke.yml`: Windows, macOS, Linux X11, headless Wayland fixture jobs + credential-free Linux production-composition smoke.
- `release.yml`: MSI, NSIS, validation DMG, AppImage, SHA-256 artifacts. Signed/notarized macOS requires manual opt-in + protected `production-macos-signing` environment.
- The Windows MSI is built on the Windows toolchain via WSL interop inside the `.tmp-msi-build` staging copy.
- Every GitHub Action is pinned to a full commit SHA (Dependabot tracks Actions/npm/Cargo).
