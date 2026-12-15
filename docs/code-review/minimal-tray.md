# Minimal tray local review

**Resolved** · 2026-12-15 · Base `61d7d38`

## Findings (all resolved)

1. **[HIGH — Resolved] `src-tauri/src/island.rs`: island activation and tray icon fallback**
   - *Original finding*: The monitor marked the island active even when positioning or showing it failed, and returned early when the island window disappeared without restoring the native tray icon, risking losing both entry points in Tray only mode.
   - *Resolution*: Verified taskbar ownership (`SetWindowLongPtrW` with `SetLastError`/`GetLastError`), placement (`SetWindowPos`), and visibility (`show()` + `is_visible()`) before activating the island via `IslandState::apply_ready`. On any failure or missing window, the island hides, clears active state, and restores the native tray icon while Minimal is selected. Added unit test `island_state_keeps_icon_visible_on_failed_show_and_restores_it_after_window_loss`.

2. **[MEDIUM — Resolved] `src-tauri/src/island.rs`: notification area fallback and vertical taskbar**
   - *Original finding*: When `TrayNotifyWnd` lookup failed, placement fell back to the taskbar's right edge (overlapping the clock/tray controls) and did not guard against vertical or tight taskbars.
   - *Resolution*: `taskbar()` now returns `Option<i32>` for the notification edge without falling back to `bar_rect.right`, and `place_in_taskbar()` rejects missing notification bounds, vertical taskbars (`bar_height >= bar_width`), and bars where the island would overflow past `bar_rect.left`. Added unit test `place_in_taskbar_rejects_missing_notification_bounds_and_vertical_or_tight_bars`.

3. **[MEDIUM — Resolved] `src-tauri/src/lib.rs` & `src-tauri/src/window/mod.rs`: Tray only hotkey target**
   - *Original finding*: The Tray only hotkey fell back directly to the pet menu on macOS and on Windows without an active island, anchoring to the hidden pet's monitor and skipping `tray-opened`.
   - *Resolution*: Added `window::tray_only_hotkey_target(island_rect, tray_icon_rect)` and routed `toggle_overlay_visibility` through `toggle_panel_from_tray` whenever either the active island or `tray::icon_rect(app)` is available. Added unit test `tray_only_hotkey_uses_native_tray_rect_when_no_island_is_active`.

## Follow-up included before release

- Added `src-tauri/src/tray_image.rs` to compose `[Bite]  42%  23%` into a 2x Retina macOS menu-bar template image using CoreText + CoreGraphics (`13 pt` menu-item font at full alpha + `10.5 pt` system font at `0.58` alpha for `Tray extra`, including spinning frames while refreshing), with cross-platform layout/blit unit tests and macOS CoreText unit tests.
