# PR #113 review — CacheBite v2

- **Reviewed** December 3, 2026
- **Author** `chanhoan`
- **Branch** `feat/v2-phase1-domain-settings` into `develop`
- **Head** `254d62743aca377fa80d4632e9eb3e27bb59da48`
- **Base** `22b8b18ec396417fb7faac2ef5b11e371f957655`
- **Decision** REQUEST CHANGES

## Summary

The upgrade can delete customized pet files, rapid Settings changes can overwrite each other, and the new overlay can misrepresent usage. Both failed GitHub E2E jobs stopped at worker startup. [Pull request](https://github.com/chanhoan/CacheBite/pull/113)

## Findings

### High

1. **Retirement can permanently delete customized pet files.** The upgrade newly applies recursive deletion to Tabby, Corgi, and Momo. A matching display name counts as stock even if the user edited frames. Any package load failure also counts as stock, so a renamed custom package with a missing frame can be deleted. Archive the directories or delete only packages whose contents match a known stock release. Test an edited frame under the stock name and a custom package that fails to load. [Retirement logic](../../src-tauri/src/lib.rs#L468)
2. **Rapid Settings changes can silently undo one another.** Each control builds a full settings object from the last committed prop. The queue commits those captured objects in order, so switching off Speech bubbles and then enabling Include other providers while the first write is pending restores Speech bubbles on the second write. Queue patches and apply each to the latest committed settings. Extend the rapid-save test to check that both values survive. [Settings control](../../src/lib/components/SettingsView.svelte#L75) · [Save queue](../../src/App.svelte#L525) · [Existing test](../../src/App.test.ts#L1013)
3. **Antigravity quota can be labeled as the wrong model group.** The collector falls back to the first returned group if the saved group disappears, while usage labels still prefer the saved value. A group switch can also immediately relabel the previously sampled quota while the refresh is pending. Send the sampled group with the snapshot, use it for labels, and avoid comparing severity across groups. Test a missing saved group and a delayed refresh after a switch. [Collector fallback](../../src-tauri/src/collectors/antigravity.rs#L184) · [Usage label](../../src/lib/state/usageModel.ts#L193) · [Transition comparison](../../src/lib/state/engine.ts#L174)
4. **A session reset can announce that weekly quota is full again.** The native actor schedules the earliest deadline, then sends a provider-wide flag. The renderer turns it into an event for every populated window, and the last event wins. With both windows present, Compact can display a weekly reset even when only the session window was due. Carry the due window identities through IPC and assert that a session reset leaves weekly status alone. [Actor deadline](../../src-tauri/src/refresh/actor.rs#L639) · [Event generation](../../src/lib/stores/providers.ts#L170) · [Overlay selection](../../src/App.svelte#L222)

### Medium

1. **Dragging Compact past the screen midpoint can move Bite after release.** Native placement measures the old sides, leaves the window origin in place for equal sizes, and returns the new orientation. Compact reverses its layout without changing the measured root size, shifting Bite across the capsule and leaving the cached popover anchor stale. Preserve Bite’s screen position on orientation changes, remeasure its rect, and cover a cross-midpoint drop followed by opening the popover. [Renderer fit](../../src/lib/components/OverlayStage.svelte#L349) · [Compact layout](../../src/lib/components/CompactIsland.svelte#L60) · [Native positioning](../../src-tauri/src/window/mod.rs#L565)
2. **A short display can leave the popover permanently clipped after it returns to a taller one.** Placement reuses the current native height as the requested height, so a height clamped on the first screen becomes the maximum on the second until content changes. Track natural height separately and test moving between displays with different work areas. [Popover placement](../../src-tauri/src/refresh/placement.rs#L111) · [Renderer measurement](../../src/App.svelte#L439)
3. **A quota-less Antigravity group can hide other selectable groups.** If the first group has no usable quota bucket, the collector returns `NoQuota` before publishing group choices. A fresh user cannot select a later group with valid usage. Preserve the discovered choices on quota-less results or choose the first usable group when no preference has been set. Group changes also trigger a renderer refresh and a native scheduled refresh. Give one layer ownership and assert one collection per change. [Group parsing](../../src-tauri/src/collectors/antigravity.rs#L184) · [Settings choices](../../src/App.svelte#L520) · [Renderer refresh](../../src/App.svelte#L565) · [Native scheduling](../../src-tauri/src/refresh/ipc.rs#L349)
4. **An unselected provider can trigger OS notifications.** The Settings contract limits Include other providers to the other selected providers. The renderer forwards every provider’s events with the global toggle, so an unselected Codex can still generate an alert while Claude and Antigravity are selected. Require selected-provider membership for secondary delivery and test an unselected provider transition. [Notification dispatch](../../src/App.svelte#L237) · [PRD](../../.claude/PRPs/prds/cachebite-v2-multi-provider-host.prd.md#L49)
5. **Compact shows conflicting messages when all selected CLIs are missing.** The fallback row has `not_installed` status, which is missing from the short-copy map. The capsule keeps spinning on “Checking…” and the expanded card says “Plenty left.” Add an explicit missing-CLI state and test both surfaces with no selected CLI installed. [Short-copy map](../../src/lib/state/usageModel.ts#L265) · [Card fallback](../../src/lib/state/usageModel.ts#L381) · [UI contract](../ui-contract.md#L144)
6. **The popover mascot ignores Reduce Motion.** The popover always passes `reducedMotion={false}`, while the overlay honors the OS preference. Pass the live preference to both surfaces and verify that the popover uses a still frame when enabled. [Popover mascot](../../src/App.svelte#L577) · [Sprite playback](../../src/lib/components/BiteSprite.svelte#L49)
7. **The Minimal tray lacks a working Linux action and can keep animating while hidden.** Tauri 2.11.5 does not deliver tray click events on Linux, and some hosts require a menu to show the icon. The builder only installs a click callback. Separately, switching away from Minimal hides the icon while the renderer stops sending tray updates, so a running spinner can continue decoding frames and updating the hidden icon indefinitely. Add a Linux menu action and stop the spinner on style changes, including when a busy update arrives around the transition. [Tray implementation](../../src-tauri/src/tray.rs#L43) · [Renderer updates](../../src/lib/components/OverlayStage.svelte#L383) · [Tauri tray events](https://docs.rs/tauri/latest/tauri/tray/enum.TrayIconEvent.html#platform-specific)
8. **Closing the app with Compact expanded can shift Bite’s saved position.** Expanding the card upward programmatically moves the window origin to hold Bite in place. The renderer persists that origin through the same callback used for user drags. If the app exits while expanded, the collapsed overlay can reopen at the expanded window’s origin. Persist the stable Bite position or save only user-directed placement. Test quitting while the card is pinned open in the lower half of the screen. [Position persistence](../../src/lib/api/gateway.ts#L316) · [Programmatic move](../../src-tauri/src/refresh/placement.rs#L209)

### Critical and low

No change-specific findings at these severities.

## Validation

| Check | Result |
| --- | --- |
| `git diff --check` | Passed for the pinned base and head. |
| `corepack pnpm test:ci` | Passed locally. Type check, ESLint, Prettier, 295 Vitest tests, coverage gates, and the production renderer build passed. Coverage was 95.35% statements, 89.99% branches, 92.37% functions, and 95.35% lines. |
| `corepack pnpm test:e2e:renderer` | Passed locally with fixture mode. All 20 browser tests passed. |
| Rust formatting, Clippy, and tests | Passed locally. Clippy used all targets and features with `-D warnings`. All 202 Rust tests passed. |
| `cargo build --manifest-path src-tauri/Cargo.toml --locked --offline` | Passed locally. The Windows linker emitted informational output that Rust reported as warnings. |
| Python pet asset tests | Three passed, including the Bite manifest and generated-frame checks. Four failures also reproduce on the base with the same Python environment. The base has an additional legacy frame-count failure that the PR removes. |
| `corepack pnpm audit:ci` | Failed on both base and head. The lockfiles produced identical advisory IDs and counts, including 28 high and 3 critical reports. The gate ignores one high advisory. |
| GitHub renderer validation and Linux Wayland | Failed before any app assertions. WebdriverIO 9.30.1 starts an `xvfb-run` worker and errors with `write EINVAL` on the worker’s IPC channel. Disable automatic wrapping for headless Chrome and the existing Weston session, then rerun both jobs. The workflow and WebdriverIO config files have no PR diff. [Renderer CI](https://github.com/chanhoan/CacheBite/actions/runs/47080907992/job/144164266268) · [Wayland job](https://github.com/chanhoan/CacheBite/actions/runs/47080908439/job/144164267878) · [WebdriverIO v9 Xvfb settings](https://webdriver.io/docs/headless-and-xvfb/) |
| Other GitHub native smoke | Windows and macOS fixtures, Linux X11 fixture, and Ubuntu and macOS production-composition checks passed. [Native smoke run](https://github.com/chanhoan/CacheBite/actions/runs/47080908439) |

## Files reviewed and limits

GitHub’s diff endpoint rejected the PR for exceeding its line limit. The local commit and merge base matched the remote metadata, so the review used the pinned local diff. The inventory contains 270 paths. Review focused on the changed Rust collectors, host sampling, refresh, storage, window placement, tray and IPC authorization, the renderer gateway, stores, settings, quota presentation and overlay, and the related tests, dependency manifests, workflows, and v2 contracts. Generated pet images were sampled through asset tests. The 270-path inventory includes retired binary artwork and phase plans that received limited review.

Native E2E results come from GitHub. A local rerun would use the existing native application data directory. Live Antigravity, tray and multi-monitor behavior, Rust dependency advisories, and independent visual comparison to the inaccessible Claude design artifact remain unverified. Findings about those code paths are based on static inspection.
