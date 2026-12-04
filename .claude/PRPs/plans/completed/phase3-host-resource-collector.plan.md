# Plan: Host resource collector

## Summary

Sample system CPU and RAM every 2 seconds and mounted volume capacity every 30 seconds on Windows, macOS, and Linux. Expose the latest sanitized reading through a read-only Tauri command and the typed gateway, with deterministic renderer fixtures and live native smoke coverage.

## User Story

As a developer running coding agents, I want CacheBite to supply CPU, RAM, and disk usage so I can gauge my computer's headroom from the overlay and open the panel for volume details.

## Problem → Solution

CacheBite's renderer currently receives provider quotas. Add an independent host sampling path so both windows can read host usage even when every provider is disconnected.

## Metadata

- **Complexity** — Medium
- **Source PRD** — [CacheBite v2 multi-provider and host resources](../../prds/cachebite-v2-multi-provider-host.prd.md#implementation-phases)
- **PRD phase** — Phase 3, 호스트 리소스 수집기
- **Estimated files** — 11 implementation and test files in 4 tasks
- **Dependencies** — None on Phases 1 and 2. Their changes may touch the same handler list and gateway objects. Add host entries around existing code and retain all provider changes in the worktree.

## UX Design

### Before

N/A for this internal phase. Host readings have no renderer contract.

### After

N/A for this internal phase. Phase 5 will render the overlay summary and panel detail using this contract.

| Touchpoint | Before | After | Notes |
| --- | --- | --- | --- |
| Overlay gateway | Provider data | CPU, RAM, and disk percentages with severity | Volume details are `null` in this window |
| Panel gateway | Provider data | Same summary plus individual volume capacity | Missing readings are represented independently as `null` |
| Browser fixture | Provider fixtures | Fixed host values through the same gateway | Can cover warning, danger, and unavailable states without native access |

## Mandatory Reading

Paths are repository-relative. Line numbers refer to the planning snapshot with Phase 1 edits in progress.

| Priority | File | Lines | Why |
| --- | --- | --- | --- |
| 1 | `.claude/PRPs/prds/cachebite-v2-multi-provider-host.prd.md`, `AGENTS.md`, `CLAUDE.md` | PRD 35–41, 103–110, 127–170, 181–185. CLAUDE 50–77, 91–99 | Cadences, accuracy, privacy, and phase boundaries |
| 2 | `src-tauri/Cargo.toml`, `rust-toolchain.toml`, `src-tauri/src/lib.rs` | Cargo 5–12, 21–37. lib 13–61, 102–136, 200–239 | Dependency floor, dual handler registration, and managed service setup |
| 3 | `src-tauri/src/window/mod.rs`, `src-tauri/src/window/tests.rs`, `src-tauri/src/refresh/ipc.rs` | Window 63–119, tests 370–405, IPC 147–159 and 193–214 | Authorization, denial semantics, and window label allowlist |
| 4 | `src-tauri/src/refresh/actor.rs`, `src-tauri/src/update/ipc.rs`, `src-tauri/src/update/service.rs` | Actor 90–101, 186–241, 333–343. Update IPC 1–6, 32–39. Update service 74–90 | Cached snapshot, command shape, and logging |
| 5 | `src/lib/api/gateway.ts`, `src/lib/api/fixtureGateway.ts`, `src/App.svelte`, `src/App.test.ts`, `src/lib/api/gateway.test.ts` | Gateway 116–148, 229–255. Fixture 41–61. App 66–80. App test 90–105. Gateway test 90–155 | Typed caller, fixture window label, and every gateway implementation |
| 6 | `tests/e2e/native.spec.ts`, `.github/workflows/native-smoke.yml`, `package.json` | Spec 44–87, 128–160, 410–425. Workflow 12–93, 95–139. Package 6–17 | Reuse current WebDriver composition and platform matrix |

## External Documentation

Context7 resolved `/guillaumegomez/sysinfo` and returned the v0.33.1 docs. The tagged source and versioned Rustdoc pin the APIs used in this plan.

| Topic | KEY_INSIGHT | APPLIES_TO | GOTCHA | Source |
| --- | --- | --- | --- | --- |
| Cargo and platform support | `system` and `disk` can be enabled independently. v0.33.1 supports the three target OSes and declares Rust 1.74 | `src-tauri/Cargo.toml` | Keep default features off, including unused multithreading and network collection. Keep both the declared project Rust floor and the CI toolchain | [Crate manifest](https://docs.rs/crate/sysinfo/0.33.1/source/Cargo.toml), [Platform support](https://docs.rs/sysinfo/0.33.1/sysinfo/) |
| CPU and RAM | CPU usage requires two samples on the same `System` at least `MINIMUM_CPU_UPDATE_INTERVAL` apart. RAM can be refreshed independently and byte values use the platform's available-memory definition | CPU/RAM sampler | Initial CPU can look idle. Treat it as unavailable until the second valid sample. Report RAM independently from CPU | [System methods](https://docs.rs/sysinfo/0.33.1/sysinfo/struct.System.html) |
| Disk capacity | `Disks::new_with_refreshed_list_specifics` accepts a storage-only `DiskRefreshKind`. `Disk` reports volume capacity and read-only state | Disk sampler | Re-enumerate each tick so removed volumes disappear. Common Linux remote mounts require an opt-in feature. Windows enumeration selects mounted fixed and removable volumes | [Disk API source](https://github.com/guillaumegomez/sysinfo/blob/v0.33.1/src/common/disk.rs), [Linux source](https://github.com/guillaumegomez/sysinfo/blob/v0.33.1/src/unix/linux/disk.rs), [Windows source](https://github.com/guillaumegomez/sysinfo/blob/v0.33.1/src/windows/disk.rs) |

## Patterns to Mirror

### Naming convention

`src/lib/api/gateway.ts:229–231` pairs a camelCase gateway method with the snake_case command.

```ts
export const tauriGateway: AppGateway = {
  getCollectorMode: () => invokeNative('get_collector_mode'),
  getProviderStates: () => invokeNative('get_provider_states'),
```

### Error handling

`src-tauri/src/refresh/ipc.rs:193–200` maps an unmatched window label to the existing IPC error.

```rust
pub(crate) fn authorize(
    window: &tauri::WebviewWindow,
    command: NativeCommand,
) -> Result<(), IpcError> {
    command_allowed(window.label(), command)
        .then_some(())
        .ok_or(IpcError::Forbidden)
}
```

### Logging pattern

`src-tauri/src/lib.rs:235–236` emits fixed diagnostic text. If a sampler worker fails, log a fixed message per failure with only the metric family. Exclude raw OS errors and identifiers.

```rust
#[cfg(debug_assertions)]
eprintln!("[CacheBite:native] setup:ready");
```

### Data access pattern

`src-tauri/src/refresh/actor.rs:341` publishes the latest in-memory state for readers.

```rust
state_tx.send_replace(state.clone());
```

### Service pattern

`src-tauri/src/update/ipc.rs:32–39` authorizes a read before calling the managed service's cached snapshot getter.

```rust
#[tauri::command]
pub fn get_update_state(
    window: tauri::WebviewWindow,
    service: State<'_, UpdateService>,
) -> Result<UpdateStateDto, IpcError> {
    authorize(&window, NativeCommand::GetUpdateState)?;
    Ok(service.snapshot())
}
```

### Test structure

`src-tauri/src/window/tests.rs:371–375` asserts allowlist behavior, and `src/lib/api/gateway.test.ts:150–152` asserts the gateway command and its arguments.

```rust
assert!(command_allowed("overlay", NativeCommand::GetProviderStates));
```

```ts
expect(invoked).toHaveBeenCalledWith('refresh_provider', {
  provider: 'codex',
});
```

## Files to Change

| File | Action | Justification |
| --- | --- | --- |
| `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` | Edit and regenerate | Add `sysinfo` with only the required features |
| `src-tauri/src/host.rs` | Add | Own sampling, snapshot DTOs, and authorized getter. Colocate focused Rust tests |
| `src-tauri/src/lib.rs` | Edit | Register the command in both build variants and manage the single host service in setup |
| `src-tauri/src/window/mod.rs`, `src-tauri/src/window/tests.rs` | Edit | Add and test the allowed window labels |
| `src/lib/api/gateway.ts`, `src/lib/api/fixtureGateway.ts`, `src/lib/api/gateway.test.ts`, `src/App.test.ts` | Edit | Add one typed read, fixture response, command mapping check, and injected gateway mock |
| `tests/e2e/native.spec.ts` | Edit | Exercise the real sampler and window projections in the existing matrix |

## Scope Boundaries

- Phase 4 owns design and Phase 5 owns host UI, gauge colors, and renderer polling lifecycle. Phase 3 supplies a pull contract that either window can use.
- Host readings stay in memory. Provider scheduling, history, settings, and notifications stay outside the host data path.
- Disk means mounted writable volume capacity. The summary reports the fullest measurable volume, which avoids double-counting shared APFS capacity and keeps a nearly full volume visible. Volume order is local to the current list and can change after hot-plug.
- Network throughput, periodic history graphs, and remote hosts remain outside the PRD scope.

## Step-by-Step Tasks

### Task 1 — Add the sampler and snapshot contract

- **ACTION** Write the Rust tests first, then add `host.rs` and `sysinfo = { version = "0.33.1", default-features = false, features = ["system", "disk"] }`. Regenerate the lockfile with Cargo and review its dependency diff.
- **IMPLEMENT** Serialize this shape with `serde::Serialize` and explicit `null` for absent `Option`s. Use the same snake_case field names in TypeScript.

  ```ts
  type HostReadingWire = {
    used_percent: number;
    level: 'normal' | 'warning' | 'danger';
  };
  type HostVolumeWire = HostReadingWire & {
    volume_number: number;
    total_bytes: number;
    available_bytes: number;
  };
  type HostMetricsWire = {
    cpu: HostReadingWire | null;
    ram: HostReadingWire | null;
    disk: HostReadingWire | null;
    volumes: HostVolumeWire[] | null;
  };
  ```

- **IMPLEMENT** Keep a persistent `System::new()` in the CPU/RAM sampler. Prime `refresh_cpu_usage()` on the initial tick and only publish `global_cpu_usage()` after another refresh at least `MINIMUM_CPU_UPDATE_INTERVAL` later on a supported system with CPUs. Use `refresh_memory_specifics(MemoryRefreshKind::nothing().with_ram())` and `100 × (total − available) / total` for RAM. CPU zero after the baseline is a valid reading.
- **IMPLEMENT** Enumerate fresh disks via `Disks::new_with_refreshed_list_specifics(DiskRefreshKind::nothing().with_storage())`. Restrict to writable volumes reported by `sysinfo`, use `total_space()` and `available_space()` for capacity, and discard invalid records. Sort by mount path internally, then assign one-based `volume_number` values after filtering. Serialize only the fields above. Take the maximum valid volume percentage for `disk`. Publish `disk: null, volumes: null` when no valid volume is reported.
- **IMPLEMENT** Validate percentages as finite and in `0..=100`. Treat zero capacity and `available > total` as unavailable before subtraction. Classify the full-precision percentage as `danger` above 90, `warning` above 70, and `normal` otherwise. The PRD uses strict thresholds.
- **IMPLEMENT** Spawn two app-scoped async samplers with immediate first ticks and 2-second and 30-second periods. Use `tauri::async_runtime::spawn_blocking` per sample and await it inside each loop, keeping at most one in-flight read per family. Skip missed ticks without catch-up bursts and check actual CPU elapsed time before a second refresh. Move the `System` into and back out of the CPU/RAM blocking job on each tick. Hold only the latest data in two `watch` channels, and keep sampling independent of loaded windows. Store completion instants internally and return `null` for a family after two of its sampling periods without completion. Keep watch borrows out of OS calls and across await points. On join failure, publish unavailable for that family and reinitialize it on its next scheduled tick. The tasks should finish when their managed receivers close. Blocking OS calls already in progress may finish after receiver closure.
- **MIRROR** Data access and logging patterns.
- **IMPORTS** `sysinfo::{DiskRefreshKind, Disks, MemoryRefreshKind, System, IS_SUPPORTED_SYSTEM, MINIMUM_CPU_UPDATE_INTERVAL}`, `serde::Serialize`, `tokio::{sync::watch, time}`, and `tauri::async_runtime`.
- **GOTCHA** A slow disk enumeration must leave the CPU/RAM worker and cached command responsive. Skip unsupported work via `IS_SUPPORTED_SYSTEM`. Exclude paths, names, volume labels, hostnames, device IDs, and raw platform errors from DTOs and logs.
- **VALIDATE** `cargo test --manifest-path src-tauri/Cargo.toml --all-features host::` passes. Drive cadence and expired-read cases with Tokio's paused clock and injected sample results at the scheduler boundary. Use real sensors in native smoke.

### Task 2 — Register and authorize the read

- **ACTION** Extend the existing window policy tests before wiring the new Tauri command.
- **IMPLEMENT** Add `NativeCommand::GetHostMetrics` and allow it in the `overlay` and `panel` branches. Register `host::get_host_metrics` in both `apply_invoke_handler` arrays in `lib.rs`. Manage one `HostMetricsService` in app setup independently of `CACHEBITE_E2E_FIXTURES` and provider setup branches.
- **IMPLEMENT** Implement the synchronous no-argument IPC read with `WebviewWindow` and `State<'_, HostMetricsService>`. Call `authorize` first, then return the cached DTO. Include `volumes` only for the panel and serialize `null` for the overlay. Use `IpcError::Forbidden` for unknown labels. Sensor unavailability stays in the successful payload.
- **MIRROR** Error handling and service patterns.
- **IMPORTS** `crate::refresh::ipc::{authorize, IpcError}`, `crate::window::NativeCommand`, `tauri::{State, WebviewWindow}`.
- **GOTCHA** `src-tauri/capabilities/{overlay,panel}.json` governs the existing plugin and core permissions. This app command uses the runtime allowlist. Both build variants need the handler, including the production build without `webdriver`.
- **VALIDATE** Run the window authorization test and compile both `--all-features` and `--no-default-features --features tauri-ipc` builds.

### Task 3 — Add the typed gateway and fixture

- **ACTION** Add a mocked bridge test for `get_host_metrics` with no argument object.
- **IMPLEMENT** Export the host wire types from `gateway.ts`. Add `getHostMetrics(): Promise<HostMetricsWire>` to `AppGateway`, with `getHostMetrics: () => invokeNative('get_host_metrics')` on `tauriGateway`. Update the complete `AppGateway` mock in `App.test.ts` with an all-null snapshot and return fixed valid values in `rendererFixtureGateway`. Use the `window` query parameter already read by `App.svelte:80`. `?window=panel` gets volume rows and the default overlay gets `null`. Cover both fixture projections directly in the gateway test, and use the mocked IPC response to cover unavailable fields.
- **MIRROR** Naming convention and test structure.
- **IMPORTS** `HostMetricsWire` where explicit typing is useful, existing `invokeNative` and `mockIPC`.
- **GOTCHA** `App.svelte` injects the gateway at lines 73–79. Its existing startup and provider updates can keep using the current methods until the host UI consumes the new one in Phase 5.
- **VALIDATE** `pnpm check` and `pnpm test src/lib/api/gateway.test.ts src/App.test.ts` pass.

### Task 4 — Verify live data across the existing native matrix

- **ACTION** Add one smoke case to `tests/e2e/native.spec.ts` shared by fixture and production composition. Reuse `invokeFromCurrentWindow`, `switchToCacheBiteWindow`, and the panel toggle helper inside that spec.
- **IMPLEMENT** In the overlay, wait up to 10 seconds for CPU warm-up and usable RAM and disk on the existing native runners with writable mounted volumes. Assert finite percentages, valid severity, and `volumes: null`. Open the panel, assert sanitized volume rows have valid numeric capacities and the disk summary matches the max percentage of those rows within the same response. Assert allowed field names on each response to catch leaking metadata. Use broad validity assertions against live data and unit tests for exact unavailable and boundary values. Keep this case separate from the credential-free provider test located by `src/nativeWorkflow.test.ts:173–193`.
- **MIRROR** Native smoke's typed invoke and readiness polling, plus the existing window switching fixture.
- **IMPORTS** `import type { HostMetricsWire } from '../../src/lib/api/gateway'` to check the wire shape without loading the renderer runtime.
- **GOTCHA** Native provider fixture mode must still use real host sampling. Renderer fixture mode supplies the deterministic host readings. Avoid comparing snapshots from different windows for exact values because independent reads can cross a tick.
- **VALIDATE** Run existing native-smoke jobs for Windows, macOS, Linux X11 and Wayland. Record the manual OS comparisons below as part of the Phase 3 evidence.

## Testing Strategy

| Test | Input | Expected output |
| --- | --- | --- |
| CPU warm-up and range | Baseline, valid second sample at the minimum interval, `0`, `NaN`, `101` | `null` initially and for invalid input. Idle `0` is valid after warm-up |
| RAM and disk capacity | Equal available/total, no available space, zero total, available greater than total | `0%`, `100%`, `null`, `null` respectively |
| Severity | `70`, `70.1`, `90`, `90.1` | Normal, warning, warning, danger |
| Disk projection | Two valid writable volumes, one invalid record, and a changed mount list | Sanitized rows, max percentage summary, and removed rows gone on the next disk tick |
| Scheduling and failure | Start, 2-second and 30-second ticks, slow or failed disk worker, closed receiver | Independent cadence, latest data only, stale disk expires, shutdown stops scheduling |
| IPC and fixture | Overlay, panel, unknown label, and fixture snapshot | Two allowed projections, forbidden unknown label, deterministic fixture payload |

### Edge cases checklist

- [ ] Invalid or missing readings, including an empty disk list, serialize as `null`.
- [ ] Concurrent reads return cached data without scheduling extra samples or exposing partially updated disk rows.
- [ ] Permission-restricted or unsupported sensors degrade independently. Verify the blocked window gets the existing IPC error.
- [ ] Disk labels and mount paths never appear in the rendered contract or sampler diagnostics.

## Validation Commands

### Static analysis and unit tests

```powershell
pnpm check
pnpm test src/lib/api/gateway.test.ts src/App.test.ts
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo test --manifest-path src-tauri/Cargo.toml --all-features host::
cargo test --manifest-path src-tauri/Cargo.toml --all-features
cargo check --manifest-path src-tauri/Cargo.toml --no-default-features --features tauri-ipc
```

Expect zero type and formatting errors, the new tests to pass, and both invoke handler variants to compile.

### Full CI and build

```powershell
pnpm test:ci
pnpm tauri build --debug --no-bundle --features webdriver
```

Expect the coverage gates and production renderer build to pass, with a native executable for the existing WebDriver smoke workflow. Use that workflow's fixture environment for `pnpm test:e2e` and its existing Linux display setup.

### Manual validation

1. On Windows, macOS, and Linux, capture `get_host_metrics` from the matching WebDriver window while viewing the OS tool, using Task Manager and drive properties, Activity Monitor and `df -k`, or the system monitor and `df -k` respectively.
2. Compare CPU after the 2-second warm-up and use a steady load for several samples. Compare RAM and volume usage with matching definitions and units. For disk compare the same volume and calculate used percent from total and available capacity, including any OS reservation semantics. Record comparisons against the PRD's ±5 percentage point target. Mark unverified platform metrics unavailable per the PRD if investigation cannot substantiate their values.
3. With the panel open, attach or remove a writable volume where practical, wait one disk period, and verify the panel payload updates. Record baselines and deltas without saving machine paths or volume names.

## Acceptance Criteria

- [ ] CPU/RAM and disk refresh on independent 2-second and 30-second schedules with bounded in-flight work.
- [ ] Both windows can read the sanitized snapshot in both build variants. Only the panel gets per-volume data, and unknown labels are forbidden.
- [ ] The contract distinguishes legitimate zero from unavailable and covers the PRD severity thresholds.
- [ ] Renderer fixture and native smoke exercise the same schema. Platform observations and accuracy results are recorded for Windows, macOS, and Linux.
- [ ] Type checks, lint, coverage, Rust tests, and native smoke pass.

## Completion Checklist

- [ ] Write failing tests before the sampler, policy, and gateway changes.
- [ ] Match the existing authorization, typed gateway, and watch snapshot patterns.
- [ ] Check the lockfile diff and run `git diff --check`.
- [ ] Preserve the Phase 1/2 work in shared files and keep the changes within Phase 3.

## Risks

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| macOS memory pressure and platform RAM accounting differ from the sampled RAM usage | Medium | An apparent accuracy failure | Compare the equivalent byte counters. Document measurement semantics and use the PRD's unavailable state if accuracy cannot be verified |
| Slow filesystem or a removable mount delays disk enumeration | Medium | Disk data ages past one refresh | Isolate disk reads, expire the cached disk snapshot, and keep one in-flight enumeration |
| Volume capacity can be shared by multiple mounts | Medium | Summed totals would overstate capacity | Use fullest volume for summary and report volume capacity separately |
| Phase 1 touches native setup and gateway surfaces | High | Conflicts or accidental provider regressions | Apply additive hunks on the current tree and run the existing provider and gateway checks |

## Notes

The plan uses a pull command because an authorized cached read is enough to deliver host values in this phase. Phase 5 can use that method from each window's existing lifecycle. Estimated implementation and local verification time is 4–6 hours, plus native runner and manual platform comparison time.
