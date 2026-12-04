# Implementation Report: Phase 3 Host Resource Collector

## Summary

The native app samples CPU and RAM every two seconds and disk capacity every 30 seconds. Both windows can read the latest in-memory snapshot through `get_host_metrics`. The panel also receives numbered writable volumes with total and available bytes. Missing, invalid, and expired readings serialize as `null`. The renderer fixture exposes the same contract.

## Assessment vs Reality

| Metric | Plan | Actual |
| --- | --- | --- |
| Complexity | Medium | Medium |
| Confidence | 8/10 before implementation | Windows end-to-end path verified. macOS and Linux smoke remain open |
| Implementation and test files | 11 | 11 |

## Tasks Completed

| Task | Status | Result |
| --- | --- | --- |
| Native sampling | Implemented | Independent workers, CPU warm-up, expired snapshot handling, and disk aggregation |
| IPC policy | Implemented | Both builds register one authorized cached read. Volume details are available to the panel |
| Renderer gateway | Implemented | Typed read, deterministic fixture, and tests for both projections |
| Native smoke | Implemented | The shared spec checks both windows in the existing platform workflow |

## Validation Results

| Check | Result |
| --- | --- |
| Rust | 174 tests passed with all features. The build without WebDriver also passed `cargo check`, and `cargo fmt --check` passed |
| Frontend | Svelte check reported zero errors and warnings. ESLint and Prettier passed on source. Vitest passed all 384 tests. Global coverage was 96.66% statements and lines, 91.21% branches, and 92.54% functions |
| Builds | Vite production build and Windows Tauri debug build with WebDriver passed |
| Windows native smoke | 9 tests passed in the available-update scenario and 8 in the failed-update scenario. Both exercised live host readings and the panel volume projection |
| Windows accuracy | Four comparisons against Windows performance counters and volume capacity. The absolute difference between CPU means was 4.11 percentage points. The largest RAM and disk differences were 0.063 and less than 0.001 percentage points respectively |
| macOS and Linux | Native smoke and the PRD's ±5 percentage-point comparisons remain open. The local Ubuntu WSL environment lacks WebKitGTK build tools |

## Files Changed

| Area | Files |
| --- | --- |
| Native sampler and composition | `src-tauri/src/host.rs`, `src-tauri/src/lib.rs`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` |
| Authorization | `src-tauri/src/window/mod.rs`, `src-tauri/src/window/tests.rs` |
| Renderer contract and fixtures | `src/lib/api/gateway.ts`, `src/lib/api/fixtureGateway.ts`, `src/lib/api/gateway.test.ts`, `src/App.test.ts` |
| Native smoke | `tests/e2e/native.spec.ts` |

## Tests Written

| Coverage | Tests |
| --- | --- |
| Rust sampler | Five unit tests cover warm-up, valid idle, invalid readings, severity boundaries, volume privacy and eviction, expiry, cadence, and retry |
| Window authorization | Existing test now asserts both authorized labels and an unknown label |
| Gateway | Two tests cover a no-argument native read with unavailable fields and overlay versus panel fixture details |
| Native smoke | One test confirms real samples and the window-specific payload on the native fixture path |

## Deviations and Issues

- Windows native smoke used an isolated Tauri app-data identifier so it could exercise existing settings flows alongside the new host command without touching the normal profile.
- Physical volume hot-plug was not exercised. The sampler tests verify that a replaced volume list removes prior rows.
- The one-shot `pnpm test:ci` invocation picked up a generated JavaScript file under the concurrent local `src-tauri/target-idx` directory. ESLint was verified with that directory excluded, and Prettier was checked on repository source and configuration. The remaining CI stages passed separately.
- The feature was implemented on the existing `feat/v2-phase1-domain-settings` worktree. The PRD marks Phase 3 complete, and the plan is archived. The macOS and Linux verification results are still pending.
