# Implementation Report: Windows Provider Reorder Fix & Primary-Provider Usage Pinning

## Summary

Fixed Windows provider reordering in Settings (both drag-and-drop and `Alt + ↑ / ↓`) and pinned Compact capsule, Minimal glow/badge/tray, and Bite's mood strictly to the top-most provider ordered in Settings:
- Replaced HTML5 `draggable` (blocked on Windows WebView2 by Tauri v2's default `dragDropEnabled: true` OLE drop target) with a pure pointer-event reorder policy (`src/lib/interaction/providerReorder.ts`) and visual drag/drop-line feedback in `SettingsView.svelte`, preserving Tauri's default protection against external file-drop navigation.
- Added capture-phase row-wide `Alt + ↑ / ↓` reordering across `.handle`, clicked row body, and `<Switch>`, with async-safe focus restoration after Svelte keyed DOM moves (`insertBefore`), `Alt + ← / →` browser navigation suppression, and Windows `Alt` keyup menu-mnemonic (`SC_KEYMENU`) suppression.
- Introduced `primaryLimit(rows)` and `primaryNoDataTitle(first)` in `src/lib/state/usageModel.ts` so Compact capsule, Minimal glow/badge, Minimal tray, and Bite's mood strictly follow the top-most visible selected provider without falling back to lower providers, while keeping Compact expanded card header, Popover header, and D1 80%/90% auto-open on `tightest(rows)`.
- Also resolved a latent startup bug surfaced by the new tests in `OverlayStage.svelte:282` where Bite stayed in `sleep` on mount when the main provider hydrated directly into calm (`idle`, `< 70%`) usage.

## Assessment vs Reality

| Metric | Predicted (Plan) | Actual |
|---|---|---|
| Complexity | Medium | Medium |
| Confidence | 9/10 | 9/10 |
| Files Changed | 12 (2 created, 10 modified) | 12 (2 created, 10 modified) |

## Tasks Completed

| # | Task | Status | Notes |
|---|---|---|---|
| 1 | Create pure provider reorder policy (`providerReorder.ts` + tests) | [done] Complete | 9 unit tests, 100% coverage across all metrics |
| 2 | Replace HTML5 DnD and fix `Alt + ↑ / ↓` in `SettingsView.svelte` | [done] Complete | Used `$derived(drag !== null)` (`dragActive`) so pointermove does not rebind window listeners |
| 3 | Pin Compact capsule, Minimal (glow/badge/tray), and Bite mood to `primaryLimit(rows)` | [done] Complete | Deviated — also fixed latent `OverlayStage.svelte:282` startup `sleep`→`idle` wake guard |
| 4 | Update and expand unit & component tests (`usageModel.test.ts`, `App.test.ts`) | [done] Complete | Added 17 new tests across `providerReorder.test.ts`, `usageModel.test.ts`, and `App.test.ts` |
| 5 | Extend renderer E2E fixture & browser E2E suite (`fixtureGateway.ts`, `renderer.spec.ts`) | [done] Complete | Added `?order=` query support and 2 real-Chrome E2E tests |
| 6 | Sync authoritative product & architecture docs (`docs/ui-contract.md`, `docs/architecture.md`) | [done] Complete | Documented `primaryLimit` vs `tightest` split and reorder tests |

## Validation Results

| Level | Status | Notes |
|---|---|---|
| Static Analysis (`svelte-check`, `eslint`, `prettier --check`) | [done] Pass | 0 errors, 0 warnings; all files Prettier-clean |
| Unit & Component Tests (`vitest run --coverage`) | [done] Pass | 22 test files, 319/319 passed; 95.87% Stmts, 88.9% Branch, 93.33% Funcs, 95.87% Lines |
| Build (`vite build`) | [done] Pass | Production bundle built cleanly in 2.37s |
| Integration / Renderer E2E (`wdio run ./wdio.browser.conf.ts`) | [done] Pass | 2 spec files, 24/24 passed in Chrome 157 on Windows |
| Native Rust Sanity (`cargo test --all-features`) | [done] Pass | 210/210 passed (no Rust source files modified) |
| Edge Cases | [done] Pass | Empty/single/NaN bands, clamping, AltGr/Ctrl+Alt exclusion, Escape/cancel/buttons=0 release, strict non-fallback, stale lower-provider non-dimming, consecutive focus preservation |

## Files Changed

| File | Action | Lines |
|---|---|---|
| `src/lib/interaction/providerReorder.ts` | CREATED | +116 |
| `src/lib/interaction/providerReorder.test.ts` | CREATED | +132 |
| `src/lib/components/SettingsView.svelte` | UPDATED | +270 / -24 |
| `src/lib/state/usageModel.ts` | UPDATED | +27 / -13 |
| `src/lib/components/OverlayStage.svelte` | UPDATED | +2 / -2 |
| `src/lib/components/CompactIsland.svelte` | UPDATED | +1 / -1 |
| `src/lib/api/fixtureGateway.ts` | UPDATED | +14 / -4 |
| `src/lib/state/usageModel.test.ts` | UPDATED | +171 / -7 |
| `src/App.test.ts` | UPDATED | +273 / -8 |
| `tests/e2e/renderer.spec.ts` | UPDATED | +89 / -4 |
| `docs/ui-contract.md` | UPDATED | +13 / -11 |
| `docs/architecture.md` | UPDATED | +2 / -1 |

## Deviations from Plan

1. **`src/lib/components/OverlayStage.svelte:282` (`wasAsleep` initialization guard)**
   - **WHAT**: Changed `const wasAsleep = previousMood === 'sleep';` to `const wasAsleep = previousMood === null || previousMood === 'sleep';`.
   - **WHY**: `OverlayStage` mounts only after `App.svelte` finishes initial state hydration, starting with `clip = 'sleep'` and `previousMood = null`. Previously, default fixtures always mounted with Claude at 81% (`warn`), masking the bug. Once Codex (58%, `idle`) was pinned as the top-most provider, `wasAsleep` evaluated to `false` and left Bite permanently stuck in `sleep` (`Bite is napping`) on startup instead of waking to `idle`.
2. **`SettingsView.svelte` `dragActive` `$derived` guard**
   - **WHAT**: Used `const dragActive = $derived(drag !== null);` as the `$effect` guard for active `window` pointer listeners instead of reading `drag` directly in the guard.
   - **WHY**: Reading `drag` directly inside `$effect` would tear down and re-register all four `window` listeners on every `pointermove` update (`drag = next`).

## Issues Encountered

- **Initial test failure on `OverlayStage.svelte` calm startup**: Caught immediately by the new `App.test.ts` primary-pinning test (`expected 'sleep' to be 'idle'`); fixed via the `previousMood === null || previousMood === 'sleep'` guard above.
- **Prettier formatting check**: One line-length wrap in `src/lib/state/usageModel.test.ts`; fixed with `prettier --write` and verified clean via `corepack pnpm test:ci`.
- **Report/archive path**: Saved under `.claude/PRPs/reports/` and `.claude/PRPs/plans/completed/` to match the repository's existing `.claude/PRPs` artifact root.

## Tests Written

| Test File | Tests | Coverage |
|---|---|---|
| `src/lib/interaction/providerReorder.test.ts` | 9 tests | 100% Stmts / 100% Branch / 100% Funcs / 100% Lines |
| `src/lib/state/usageModel.test.ts` | +5 new tests (28 total) | `usageModel.ts`: 100% Stmts / 97.6% Branch / 100% Funcs / 100% Lines |
| `src/App.test.ts` | +3 new tests (47 total) | `SettingsView.svelte`: 96.89% Lines; `App.svelte`: 96.64% Lines |
| `tests/e2e/renderer.spec.ts` | +2 new specs (23 total) | Real-Chrome pointer drag, consecutive `Alt + ↑` reorder, Compact/Minimal primary pinning |

## Next Steps
- [ ] Manual verification on Windows desktop via `corepack pnpm tauri dev` (see plan's Manual Validation checklist)
- [ ] Code review via `$code-review`
- [ ] Create PR targeting `develop` via `$prp-pr`
