# Implementation Report: Phase 2 Antigravity Collector

## Summary

CacheBite runs `agy usage --json` and maps a selected Antigravity group's 5-hour and weekly quota to the existing snapshot. The renderer receives a bounded list of group names and can select Antigravity as the second ring. A CLI response with no subscription quota maps to `no_quota`, which shows an unavailable badge even if a last-good snapshot is still cached.

## Assessment vs Reality

| Metric | Plan | Actual |
| --- | --- | --- |
| Complexity | Large | Large |
| Scope | Collector, scheduler, storage, and renderer | All four paths plus tests for selection races and past reset times |
| Dependencies | Existing Rust and TypeScript stack | No dependency changes |

## Tasks Completed

| Task | Result |
| --- | --- |
| CLI and parser | PATH resolution, bounded stdout, 18-second timeout, typed outcomes, group fallback, and reset normalization |
| Scheduler and settings | Antigravity only polls while selected. Manual refresh works while unselected. Selection and group changes request an immediate refresh |
| Storage and API | Backward-compatible snapshot decoding and persisted `groups` / `no_quota` validation |
| Renderer | Second-ring setting, typed group list, and quota-aware unavailable state |

## Validation

| Check | Result |
| --- | --- |
| Rust | 191 tests passed on Windows, including 17 new tests. Rustfmt and all-target Clippy with warnings denied passed |
| Frontend | `pnpm test:ci` passed type checks, lint, formatting, production build, and 388 Vitest tests. Branch coverage was 91.4% |
| Browser E2E | 11 renderer tests passed |
| Windows native | WebDriver build passed, and all nine fixture smoke tests passed in an isolated app profile |
| Windows actual CLI | A signed-in `agy` supplied live data to the second ring. Changing the group through settings IPC produced a new successful snapshot. Removing Antigravity from the selection removed the ring |
| Unix CLI tests | All 13 Antigravity tests passed in WSL, including the three Unix-only cases for fixed arguments, timeout, and oversized stdout. The temporary test crate compiled copies of the repository's collector and domain sources without the desktop stack |

## Decisions and Deviations

- The scheduler uses a Tokio watch channel for selection and group changes. This keeps the latest decision available even when the ordinary command queue is busy. Before launching automatic work, the actor checks the current selection and settings revision. An in-flight collection may finish after deselection.
- Antigravity ignores focus and resume triggers and discards past reset timestamps individually. This prevents immediate duplicate usage calls while keeping a future reset in another window.
- Phase 5 still owns the group selector and the Antigravity panel column. Changing `antigravity_group` through the existing settings command already persists the value and refreshes the selected provider.
- A remaining fraction of 0.7153 corresponds to 28.47% used. The test uses that value.
- The isolated Windows overlay initially showed a startup error during WebDriver validation. Its existing Retry action hydrated the overlay, and the live collector, settings change, and rendering checks then passed. The 15-minute no-call interval was verified with a paused Rust test clock.
