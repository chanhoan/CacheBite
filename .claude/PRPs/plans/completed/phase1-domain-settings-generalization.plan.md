# Plan: Phase 1 — 도메인·settings 일반화

## Summary
`Provider`에 `Antigravity`를 추가하고, settings를 v7(`selected_providers` 1~3개, `antigravity_group`, `display_as`)로 올린다. v1~v6 파일은 모두 v7으로 마이그레이션한다. Rust 저장소·refresh·IPC DTO와 TS 계약이 3개 provider를 다루게 하되, **렌더러 UI는 v1 모습 그대로** 새 settings 위에 연결만 바꾼다(UI 교체는 Phase 5).

## User Story
CacheBite 개발자로서, provider 수에 의존하지 않는 도메인·settings 계약을 원한다. 그래야 Phase 2(Antigravity 수집기)와 Phase 5(개수별 레이아웃)를 계약 변경 없이 얹을 수 있다.

## Problem → Solution
`primary_provider` + `ring_mode` + `secondaryProvider()`로 2개를 가정 → `selected_providers: Vec<Provider>`(순서 = 표시 순서) + provider별 필드 3개. Antigravity actor는 Phase 1에서 항상 `CliMissing`을 내는 placeholder 수집기로 등록한다.

## Metadata
- **Complexity**: Large (Rust ~12 파일, TS ~14 파일, 대부분 기계적 수정)
- **Source PRD**: `.claude/PRPs/prds/cachebite-v2-multi-provider-host.prd.md`
- **PRD Phase**: 1 — 도메인·settings 일반화
- **Estimated Files**: ~26 (테스트 포함)
- **예상 소요**: 구현 3~4시간 + 테스트 수정 1~2시간

---

## UX Design

N/A — 내부 변경. v1 화면을 그대로 유지한다. Settings의 두 컨트롤만 의미가 바뀐다:

| Touchpoint | Before | After | Notes |
|---|---|---|---|
| Settings "Primary provider" | `primaryProvider` 설정 | `selectedProviders[0]` 설정 | 선택지는 Claude/Codex만(Antigravity 수집기는 Phase 2) |
| Settings "Ring" (Single/Double) | `ringMode` | **"Second ring" select**: None / (첫 번째가 아닌 provider) → `selectedProviders[1]` 유무 | 2개 가정 헬퍼 없이 목록으로 표현 |
| 패널 탭의 "primary로 지정" | `primaryProvider = p` | `selectedProviders = [p, ...나머지(p 제외)]` | 길이 ≤3 유지 |
| 오버레이 위성 링 | `ringMode==='double' ? secondaryProvider(primary) : null` | `selectedProviders[1] ?? null` | 표시 결과는 v1과 동일 |

---

## Mandatory Reading

| Priority | File | Lines | Why |
|---|---|---|---|
| P0 | `src-tauri/src/store/settings.rs` | all (350) | 마이그레이션 체인. 모든 arm을 수정 |
| P0 | `src-tauri/src/domain.rs` | 15-20 | `Provider` enum |
| P0 | `src/lib/api/gateway.ts` | 1-120, 170-270 | wire DTO + 변환 함수 |
| P0 | `src/lib/contracts/domain.ts` | all (57) | `secondaryProvider`, `RingMode` 제거 대상 |
| P1 | `src-tauri/src/store/snapshots.rs` | 50-190, 236-280 | provider별 slot + JSON key 화이트리스트 |
| P1 | `src-tauri/src/store/history.rs` | 40-60, 130-140, 180-215, 270-299 | provider별 slot |
| P1 | `src-tauri/src/refresh/service.rs` | all (54) | handle 2개 → 3개 |
| P1 | `src-tauri/src/refresh/ipc.rs` | 55-135, 200-210, 676-678 | DTO 3종 + emit 루프 |
| P1 | `src-tauri/src/lib.rs` | 150-185, 230-270, 520-540 | 수집기 조립, `MissingCodexCollector` |
| P1 | `src/App.svelte` | 85-100, 244-262, 425-433, 527-560, 778-790 | primary/satellite 배선 |
| P2 | `src/lib/api/fixtureGateway.ts` | 40-155 | `?ring=double`, `?panel=single` 변형 |
| P2 | `src/lib/components/SettingsPanel.svelte` | 25-40, 75-120 | 컨트롤 교체 |
| P2 | `src-tauri/src/store/tests.rs` | 58-270, 640-715 | 마이그레이션 테스트 패턴 |

## External Documentation

No external research needed — feature uses established internal patterns (serde 마이그레이션, Svelte store).

---

## Patterns to Mirror

### NAMING_CONVENTION (provider별 slot = snake_case 필드)
```rust
// SOURCE: src-tauri/src/store/snapshots.rs:53-58
pub struct SnapshotStore {
    pub schema_version: u32,
    pub claude: Option<ProviderRecord>,
    pub codex: Option<ProviderRecord>,
}
```
→ `pub antigravity: Option<ProviderRecord>` 를 같은 방식으로 추가. Map으로 바꾸지 않는다(디스크 포맷·검증 코드가 필드 단위로 짜여 있음).

### SETTINGS_MIGRATION_ARM
```rust
// SOURCE: src-tauri/src/store/settings.rs:213-229
if let Ok(previous) = serde_json::from_slice::<SettingsV5>(&bytes) {
    if previous.schema_version == 5 {
        let migrated = Settings {
            primary_provider: previous.primary_provider,
            ...
            ..Settings::default()
        };
        validate(&migrated)?;
        write_json_atomically(&self.path, &migrated)?;
        return self.load_locked();
    }
}
```
규칙: `schema_version` guard 필수(구조가 같은 버전끼리 구분), 쓰기 전에 `validate`, 쓴 뒤 `self.load_locked()` 재호출(펫 id repair 재사용).

### ERROR_HANDLING (검증 실패 = `io::ErrorKind::InvalidData`)
```rust
// SOURCE: src-tauri/src/store/settings.rs:331-337
if !is_valid_pet_id(&settings.selected_pet_id) {
    return Err(io::Error::new(io::ErrorKind::InvalidData, "pet id is invalid"));
}
```

### SERVICE_DISPATCH
```rust
// SOURCE: src-tauri/src/refresh/service.rs:33-40
pub async fn refresh_provider(&self, provider: Provider) -> Result<(), &'static str> {
    match provider {
        Provider::Claude => &self.claude,
        Provider::Codex => &self.codex,
    }
    .trigger(RefreshReason::Manual)
    .await
}
```
→ arm 하나 추가. 패턴 유지.

### TS_EXHAUSTIVE_MAP (ternary 대신 Record)
```ts
// SOURCE: src/lib/contracts/domain.ts:19-22
export const PROVIDER_NAME: Readonly<Record<Provider, string>> = {
  claude: 'Claude',
  codex: 'Codex',
};
```
→ `Provider` 유니온에 `'antigravity'`를 넣으면 `Record<Provider,…>` 전부 타입 에러로 드러난다. `svelte-check`가 수정 목록이다.

### SETTINGS_WIRE_MAPPING
```ts
// SOURCE: src/lib/api/gateway.ts:194-214
const fromSettingsWire = (wire: SettingsWire): AppSettings => ({
  primaryProvider: wire.primary_provider,
  ...
  ringMode: wire.ring_mode,
});
```

### TEST_STRUCTURE (Rust 마이그레이션)
```rust
// SOURCE: src-tauri/src/store/tests.rs:181-199
fn version_five_settings_migrate_with_ring_mode_single() {
    // 임시 디렉터리에 raw JSON 쓰기 → repository.load() → 필드 assert
    r#"{"schema_version":5,"primary_provider":"codex",...}"#
    assert_eq!(loaded.ring_mode, RingMode::Single);
    assert_eq!(loaded.primary_provider, Provider::Codex);
}
```

### LOGGING
Rust 측 로그는 `#[cfg(debug_assertions)] eprintln!("[CacheBite:{:?}] …")`(`refresh/ipc.rs:681-700`) 하나뿐. Phase 1은 로그를 추가하지 않는다.

---

## Files to Change

| File | Action | Justification |
|---|---|---|
| `src-tauri/src/domain.rs` | UPDATE | `Provider::Antigravity` |
| `src-tauri/src/store/settings.rs` | UPDATE | v7 스키마, `SettingsV6`, 모든 arm 갱신, `DisplayAs`, 검증 |
| `src-tauri/src/store/mod.rs` | UPDATE | `RingMode` export 제거, `DisplayAs` export |
| `src-tauri/src/store/snapshots.rs` | UPDATE | `antigravity` slot (`#[serde(default)]`), 키 화이트리스트 |
| `src-tauri/src/store/history.rs` | UPDATE | `antigravity` slot (`#[serde(default)]`), prune/validate 루프 |
| `src-tauri/src/refresh/actor.rs` | UPDATE | `spawn_persistent` match arm |
| `src-tauri/src/refresh/service.rs` | UPDATE | handle 3개 |
| `src-tauri/src/refresh/ipc.rs` | UPDATE | `ProviderStatesDto`, `CollectorModeDto`, emit 루프 |
| `src-tauri/src/collectors/mod.rs` | UPDATE | `MissingCliCollector(Provider)` 추가 (lib.rs의 `MissingCodexCollector` 대체) |
| `src-tauri/src/lib.rs` | UPDATE | antigravity handle 조립, `MissingCodexCollector` 삭제 |
| `src-tauri/src/store/tests.rs`, `refresh/tests.rs`, `collectors/tests.rs`, `lib.rs` tests | UPDATE | 새 필드·v6→v7 테스트 |
| `src/lib/contracts/domain.ts` | UPDATE | `'antigravity'`, `PROVIDER_NAME`, `secondaryProvider`·`RingMode` 삭제, `DisplayAs` |
| `src/lib/api/gateway.ts` | UPDATE | settings/history/states/collector-mode wire |
| `src/lib/api/fixtureGateway.ts` | UPDATE | v7 settings, antigravity disconnected state |
| `src/lib/stores/settings.ts`, `stores/providers.ts`, `state/presentation.ts` | UPDATE | 필드 교체, antigravity state |
| `src/lib/components/systemGuidance.ts` | UPDATE | Record에 antigravity |
| `src/lib/components/SettingsPanel.svelte` | UPDATE | "Second ring" select |
| `src/App.svelte` | UPDATE | `primary = selectedProviders[0]`, satellite, consume antigravity |
| TS 테스트 7개 + `tests/e2e/native.spec.ts` | UPDATE | 필드명 교체 |

## NOT Building

- Antigravity 수집기(`agy`) — Phase 2. Phase 1은 placeholder(`CliMissing`)만.
- 개수별 레이아웃, 3번째 링, 패널의 Antigravity 탭 — Phase 5. `UsagePanel`은 계속 `{claude, codex}`만 받는다.
- `display_as`/`antigravity_group`의 UI — 필드와 왕복 저장만. Settings 컨트롤은 Phase 5.
- `secondary_notification_enabled` 이름 변경 — 의미만 "첫 번째 이외의 선택된 provider"로 바꾸고 필드명은 유지(알림 정책은 PRD Open Question).
- 선택되지 않은 provider의 수집 중단 — v1처럼 모든 actor가 돈다. Antigravity 폴링 여부는 Phase 2에서 결정.
- `CLAUDE.md`·docs 불변식 재작성 — Phase 6. 단, Phase 1에서 삭제되는 심볼(`secondaryProvider`, `RingMode`)을 가리키는 문장 목록은 Notes에 남긴다.

---

## Step-by-Step Tasks

### Task 1: `Provider::Antigravity` + 컴파일 에러로 지점 수집
- **ACTION**: `domain.rs`의 enum에 `Antigravity` 추가 → `cargo check --manifest-path src-tauri/Cargo.toml --all-features`
- **IMPLEMENT**: 변형 하나. serde는 `rename_all = "snake_case"`라 wire 값은 `"antigravity"`.
- **GOTCHA**: 비망라 match가 7곳(`actor.rs:202`, `service.rs:34,48`, `history.rs:135`, `snapshots.rs:104,116`, `settings.rs:203` 펫 repair) 터진다. Task 2~5에서 전부 해결.
- **VALIDATE**: Task 5 끝에 `cargo check` 녹색.

### Task 2: settings v7
- **ACTION**: `store/settings.rs` 수정
- **IMPLEMENT**:
  1. `SETTINGS_SCHEMA_VERSION = 7`.
  2. `RingMode`는 **v6 파싱 전용으로 private 유지**(이름 유지, `pub` 제거). `pub enum DisplayAs { #[default] Used, Remaining }` (`rename_all = "snake_case"`).
  3. `Settings`: `primary_provider`, `ring_mode` 제거 → `selected_providers: Vec<Provider>`, `antigravity_group: Option<String>`, `display_as: DisplayAs` 추가. 나머지 필드 그대로. Default: `selected_providers: vec![Provider::Claude]`, `antigravity_group: None`, `display_as: DisplayAs::Used`.
  4. `struct SettingsV6` 추가 = 현재(v6) `Settings` 필드 그대로 + `#[serde(deny_unknown_fields)]`.
  5. 기존 arm(v5, v1, v2, v4, v3, legacy)의 `primary_provider: previous.primary_provider,` → `selected_providers: vec![previous.primary_provider],` 로 기계 치환.
  6. v6 arm 추가(현재 스키마 파싱 바로 다음, v5 앞):
     ```rust
     if let Ok(previous) = serde_json::from_slice::<SettingsV6>(&bytes) {
         if previous.schema_version == 6 {
             let mut selected_providers = vec![previous.primary_provider];
             if previous.ring_mode == RingMode::Double {
                 // v6 knew exactly two providers: the satellite was the other one.
                 selected_providers.push(match previous.primary_provider {
                     Provider::Claude => Provider::Codex,
                     _ => Provider::Claude,
                 });
             }
             let migrated = Settings { selected_providers, /* 나머지 필드 복사 */ ..Settings::default() };
             validate(&migrated)?;
             write_json_atomically(&self.path, &migrated)?;
             return self.load_locked();
         }
     }
     ```
  7. 펫 repair(`"idle"`): `match settings.selected_providers[0] { Provider::Codex => "corgi", _ => "tabby" }`. `validate`가 비어 있지 않음을 보장한 뒤라 인덱싱 안전.
  8. `validate`에 추가:
     - `selected_providers.len()` ∈ 1..=3, 아니면 `"provider selection must hold 1 to 3 providers"`
     - 중복 금지: `selected_providers.iter().enumerate().any(|(i,p)| selected_providers[..i].contains(p))` → `"provider selection has duplicates"`
     - `antigravity_group`이 `Some(g)`면 `!g.is_empty() && g.chars().count() <= 64 && !g.chars().any(char::is_control)` → 아니면 `"antigravity group is invalid"`
- **MIRROR**: SETTINGS_MIGRATION_ARM, ERROR_HANDLING
- **GOTCHA**: v6 파일은 `SettingsV6`로만 파싱돼야 한다. 새 `Settings`는 `deny_unknown_fields`라 v6 JSON(`primary_provider` 포함)을 거부하므로 겹치지 않는다. v5 JSON도 `SettingsV6`에서 `ring_mode` 누락으로 실패 → 기존 v5 arm으로 내려간다. 그래도 `schema_version == 6` guard는 넣는다.
- **GOTCHA**: `store/mod.rs:10`의 `pub use settings::{…, RingMode, …}` 를 `DisplayAs`로 교체. 다른 Rust 소비자는 없다(grep 확인됨).
- **VALIDATE**: Task 6의 테스트.

### Task 3: snapshots / history에 antigravity slot
- **ACTION**: `store/snapshots.rs`, `store/history.rs`
- **IMPLEMENT (snapshots)**:
  - `SnapshotStore`에 `#[serde(default)] pub antigravity: Option<ProviderRecord>`. Default에 `None`. `LegacySnapshotStore`는 손대지 않음(마이그레이션 시 `..SnapshotStore::default()`가 채움).
  - `save_provider`의 두 match에 arm 추가.
  - `validate_store`에 claude/codex와 같은 블록 추가(`"antigravity slot mismatch"`).
  - `validate_json_schema`: 비-legacy 키 목록에 `"antigravity"` 추가, `for key in ["claude", "codex", "antigravity"]`.
- **IMPLEMENT (history)**: `HistoryStore`에 `#[serde(default)] pub antigravity: HistoryProvider`, Default, `append_success_batch` match arm, 모든 `prune(&mut store.claude…)` 옆에 antigravity, `for provider in [&store.claude, &store.codex, &store.antigravity]`(line ~272).
- **GOTCHA**: `#[serde(default)]`가 있어야 **스키마 버전을 올리지 않고** 기존 v1 파일이 그대로 읽힌다. 스키마 버전 상수는 유지. `deny_unknown_fields`는 새 키를 아는 이상 문제없다.
- **GOTCHA**: snapshots는 serde 파싱 전에 `validate_json_schema`로 키 화이트리스트를 먼저 검사한다. 여기 빠뜨리면 antigravity를 한 번 저장한 뒤 다음 로드에서 **파일 전체가 quarantine**된다.
- **VALIDATE**: Task 6의 왕복 테스트.

### Task 4: refresh·IPC 3-provider
- **ACTION**: `refresh/actor.rs`, `refresh/service.rs`, `refresh/ipc.rs`
- **IMPLEMENT**:
  - `actor.rs:202`: `Provider::Antigravity => store.antigravity,`
  - `service.rs`: `ProviderStates`/`RefreshService`에 `antigravity` 필드, `new(claude, codex, antigravity)` + `debug_assert_eq!`, 두 match arm, `focus_or_resume`은 `tokio::join!` 3개 후 `claude.and(codex).and(antigravity)`.
  - `ipc.rs`: `ProviderStatesDto`·`CollectorModeDto`에 `antigravity`, `for_fixture_gate`·`get_provider_states` 채우기, `emit_provider_states` 루프 배열에 `Provider::Antigravity`.
- **MIRROR**: SERVICE_DISPATCH
- **GOTCHA**: `ipc.rs`는 808줄(상한 800 근처). 필드 추가 몇 줄만, 리팩터 금지.
- **VALIDATE**: `cargo check`.

### Task 5: placeholder 수집기 + 조립
- **ACTION**: `collectors/mod.rs`, `lib.rs`
- **IMPLEMENT**:
  - `collectors/mod.rs`에 `pub struct MissingCliCollector(pub Provider);` — `collect`는 `CollectionOutcome::CliMissing`. `UnavailableFixtureCollector` 바로 아래, 같은 모양.
  - `lib.rs`: `MissingCodexCollector` 삭제 → `MissingCliCollector(domain::Provider::Codex)`로 교체(2곳, `production_collectors` 안).
  - antigravity 수집기: fixture 모드면 `UnavailableFixtureCollector(Provider::Antigravity)`, 아니면 `MissingCliCollector(Provider::Antigravity)`. `production_collectors`의 반환(`CollectorPair`)은 **건드리지 않는다** — antigravity는 setup 안에서 별도 변수로 만들고 세 번째 `spawn_persistent`에 넘긴다(Phase 2에서 이 한 줄만 교체).
  - `lib.rs` 테스트 중 `MissingCodexCollector`를 참조하는 것(`grep -n MissingCodexCollector src-tauri/src/lib.rs`)을 새 타입으로 교체.
- **GOTCHA**: `collector_mode_distinguishes_...` 테스트는 `CollectorModeDto` 필드를 비교한다 — antigravity 필드도 기대값에 추가.
- **GOTCHA**: `lib.rs`는 이미 916줄. 순증 최소(삭제가 더 많게).
- **VALIDATE**: `cargo check --all-features` 녹색, `cargo clippy --all-features -- -D warnings`.

### Task 6: Rust 테스트
- **ACTION**: `store/tests.rs`, `refresh/tests.rs`, `collectors/tests.rs`
- **IMPLEMENT**:
  - 기존 마이그레이션 테스트의 `loaded.primary_provider == X` → `loaded.selected_providers == vec![X]`. `ring_mode` 관련 테스트 2개(`version_five_…_ring_mode_single`, `ring_mode_round_trips…`)는 v7 의미로 고쳐 쓴다: v5 → `selected_providers == [primary]`; round-trip 테스트 → `selected_providers`·`antigravity_group`·`display_as` 왕복.
  - 신규:
    1. `version_six_single_ring_migrates_to_one_selected_provider` — v6 `{"primary_provider":"codex","ring_mode":"single",…}` → `[Codex]`, 나머지 필드 보존.
    2. `version_six_double_ring_migrates_to_two_selected_providers` — `primary=codex, double` → `[Codex, Claude]`; `primary=claude, double` → `[Claude, Codex]`.
    3. `settings_reject_empty_oversized_or_duplicate_selection` — `save()`가 `[]`, 4개(`[Claude,Codex,Antigravity,Claude]`), `[Claude,Claude]`를 `InvalidData`로 거부.
    4. `settings_reject_invalid_antigravity_group` — `Some("")`, 65자, `"a\nb"` 거부; `Some("Gemini 3 Pro")` 허용.
    5. `snapshot_store_without_antigravity_key_still_loads` — 기존 v1 JSON(claude/codex만) 로드 성공, `antigravity == None`, quarantine 없음.
    6. `antigravity_snapshot_round_trips_without_quarantine` — `save_provider(antigravity record)` 후 `load()` 성공.
    7. history: antigravity 키 없는 파일 로드 성공 + antigravity snapshot append 왕복.
  - `refresh/tests.rs`: `RefreshService::new` 호출부에 세 번째 handle(`UnavailableFixtureCollector(Provider::Antigravity)` 등 기존 테스트 수집기 패턴 사용).
- **MIRROR**: TEST_STRUCTURE
- **VALIDATE**: `cargo test --manifest-path src-tauri/Cargo.toml --all-features` 전부 녹색.

### Task 7: TS 계약
- **ACTION**: `contracts/domain.ts`, `api/gateway.ts`
- **IMPLEMENT**:
  - `domain.ts`: `Provider = 'claude' | 'codex' | 'antigravity'`; `PROVIDER_NAME.antigravity = 'Antigravity'`; `secondaryProvider`·`RingMode` 삭제; `export type DisplayAs = 'used' | 'remaining';`.
  - `gateway.ts`:
    - `AppSettings`: `primaryProvider`·`ringMode` 제거 → `selectedProviders: readonly Provider[]`, `antigravityGroup: string | null`, `displayAs: DisplayAs`. `export type { RingMode }` 제거.
    - `SettingsWire`: `selected_providers: Provider[]`, `antigravity_group: string | null`, `display_as: DisplayAs`. `fromSettingsWire`/`toSettingsWire` 매핑.
    - `HistoryModels`/`HistoryWire`, `getProviderStates` 반환 타입, `CollectorModeDiagnostic`에 `antigravity`.
  - 이후 `pnpm check` 에러 목록을 따라 Task 8로.
- **MIRROR**: TS_EXHAUSTIVE_MAP, SETTINGS_WIRE_MAPPING
- **GOTCHA**: `schemaVersion` 기본값/fixture도 7로.
- **VALIDATE**: Task 9 후 `pnpm check` 0 에러.

### Task 8: TS 소비자
- **ACTION**: stores·presentation·guidance·fixture·SettingsPanel·App
- **IMPLEMENT**:
  - `stores/settings.ts`: `SettingsState`와 `defaultSettings`에서 `primaryProvider`→`selectedProviders: ['claude']`, `ringMode` 삭제, `antigravityGroup: null`, `displayAs: 'used'`(주석 "Must match the Rust default" 유지). `setPrimary` 삭제(사용처 grep: 테스트만이면 삭제, 아니면 `selectedProviders` 기반으로).
  - `state/presentation.ts`: `SettingsStoreState` Pick 목록과 `toSettingsStoreState` 교체. `source` 폴백은 `state.provider === 'claude' ? 'oauth_api' : 'cli_rpc'` 그대로(antigravity도 CLI).
  - `stores/providers.ts`: `antigravity: createProviderState('antigravity')`, `refreshing`에 `antigravity: false`.
  - `components/systemGuidance.ts`: `CLI_NAME.antigravity = 'Antigravity'`, `SIGN_IN_COMMAND.antigravity = 'agy'` (실제 로그인 명령은 Phase 2에서 확인 후 수정 — Notes 참고).
  - `api/fixtureGateway.ts`: `getCollectorMode`에 antigravity, `getProviderStates`에 `antigravity: disconnected('antigravity')`(`disconnected` 파라미터 타입을 `Provider`로), settings는 `schemaVersion: 7`, `selectedProviders: ring==='double' ? ['claude','codex'] : ['claude']`, `antigravityGroup: null`, `displayAs: 'used'`. history에 `antigravity: []`.
  - `SettingsPanel.svelte`: "Primary provider" select → `selectedProviders[0]` 변경 시 `[value, ...rest.filter(p => p !== value)]`; "Ring" select → "Second ring" select(옵션: `none` + 첫 번째가 아닌 Claude/Codex), 변경 시 `[first]` 또는 `[first, value]`. `asRingMode` 삭제, `asProvider` 유지. help 문구: "Adds a small ring for a second provider."
  - `App.svelte`:
    - 기본 settings 객체(85-100) 교체.
    - `const primaryProvider = $derived(appSettings.selectedProviders[0]);` 를 두고 `appSettings.primaryProvider` 사용처(248, 258, 531, 632, 633)를 교체.
    - `satelliteProvider = $derived(appSettings.selectedProviders[1] ?? null)`; `secondaryProvider` import 삭제.
    - startup에 `consume(states.antigravity);`.
    - UsagePanel: `primary={$settingsStore.selectedProviders[0]}`, `onPrimary={(p) => changeSettings({ ...$settingsStore, selectedProviders: [p, ...$settingsStore.selectedProviders.filter((x) => x !== p)].slice(0, 3) })}`.
- **GOTCHA**: 알림 — `handleNotificationEvent(…, primary, …, secondaryEnabled)`는 그대로. 선택되지 않은 provider(placeholder antigravity)는 `CliMissing`만 내고 `auth_required`/severity 이벤트를 만들지 않으므로 Phase 1에서 알림이 새로 생기지 않는다. 선택 여부 필터는 Phase 5.
- **GOTCHA**: `UsagePanel`은 `{claude, codex}`만 받는다. `selectedProviders[0]`이 `antigravity`인 파일(수동 편집)이면 탭이 선택되지 않을 수 있다 — Phase 1의 알려진 한계, Phase 5에서 해소.
- **VALIDATE**: `pnpm check` 0 에러, `pnpm lint` 통과.

### Task 9: TS 테스트 + E2E
- **ACTION**: `App.test.ts`, `gateway.test.ts`, `PetOverlay.test.ts`, `SettingsPanel.test.ts`, `state/domain.test.ts`, `presentation.test.ts`, `settings.test.ts`, `tests/e2e/native.spec.ts`
- **IMPLEMENT**:
  - 필드명 치환(`primaryProvider: 'x'` → `selectedProviders: ['x']`, `ringMode: 'double'` → 두 번째 provider 추가).
  - `domain.test.ts`의 `secondaryProvider` 테스트 삭제, 대신 `PROVIDER_NAME`이 3개 키를 갖는지 1줄.
  - `gateway.test.ts`: v7 wire 왕복(`selected_providers`, `antigravity_group`, `display_as`) 1개.
  - `SettingsPanel.test.ts`: "Second ring" select → `onChange`가 `['claude','codex']` / `['claude']` 를 받는지, "Primary" 변경 시 순서 교체.
  - `native.spec.ts`: `NativeSettings.primary_provider` → `selected_providers`; 166-176의 primary 비교는 `selected_providers[0]`.
- **VALIDATE**: `pnpm test:ci` 녹색(커버리지 ≥80%).

---

## Testing Strategy

### Unit Tests
| Test | Input | Expected Output | Edge Case? |
|---|---|---|---|
| v6 single → v7 | `primary=codex, single` | `[Codex]` | |
| v6 double → v7 | `primary=codex, double` | `[Codex, Claude]` | ✓ |
| v5/v4/v3/v2/v1/legacy → v7 | 기존 픽스처 | `[primary]` | |
| 빈 선택 | `[]` | `InvalidData` | ✓ |
| 4개 선택 | 길이 4 | `InvalidData` | ✓ |
| 중복 | `[Claude, Claude]` | `InvalidData` | ✓ |
| 그룹 검증 | `""`, 65자, 제어문자 | `InvalidData` | ✓ |
| snapshots 구파일 | antigravity 키 없음 | 로드 성공, quarantine 없음 | ✓ |
| snapshots 왕복 | antigravity record 저장 | 재로드 성공 | ✓ |
| history 구파일/왕복 | 동일 | 동일 | ✓ |
| idle 펫 repair | v7 `[Antigravity]` + `idle` | `tabby` | ✓ |
| TS wire 왕복 | v7 settings | 필드 보존 | |
| SettingsPanel | Second ring 변경 | 목록 1↔2개 | |

### Edge Cases Checklist
- [x] 빈 선택 / 최대 초과 / 중복
- [x] 잘못된 그룹 문자열(제어문자, 길이)
- [x] 구버전 파일(키 없음) 하위 호환
- [ ] 동시 접근 — 기존 `path_lock` 유지, 신규 없음
- [ ] 네트워크 실패 — 해당 없음(Phase 2)

---

## Validation Commands

```bash
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-features -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --all-features
```
EXPECT: 0 경고, 전부 통과

```bash
pnpm check        # svelte-check, 0 에러
pnpm test:ci      # check + lint + vitest coverage ≥80% + build
pnpm test:e2e:renderer
```
EXPECT: 회귀 없음. `?ring=double` 스펙이 그대로 통과(위성 링 = `selectedProviders[1]`).

### Manual Validation
- [ ] v6 `settings.json`(double)을 app-data에 두고 `pnpm tauri dev` → 위성 링이 그대로 보임, 파일이 v7으로 다시 쓰임
- [ ] Settings에서 Second ring None ↔ Codex 전환 → 링이 사라지고/나타남
- [ ] 패널에서 다른 provider를 primary로 → 큰 링이 바뀜

---

## Acceptance Criteria
- [ ] v1~v6 파일이 v7으로 마이그레이션(테스트로 증명)
- [ ] `secondaryProvider`, `RingMode`(TS), `primary_provider`/`ring_mode`(v7 Settings) 0개
- [ ] 2값 binary 분기(`=== 'claude' ? … : 'codex'` 류) 신규 0개; 남는 것은 v6 마이그레이션의 1곳과 `source` 폴백뿐
- [ ] `cargo test`, `pnpm test:ci`, renderer E2E 녹색
- [ ] v1 화면·동작 회귀 없음

## Completion Checklist
- [ ] 마이그레이션 arm 패턴(guard → validate → write → reload) 준수
- [ ] 새 persisted 키는 `#[serde(default)]` + snapshots 화이트리스트
- [ ] `Record<Provider,…>`로 망라성 확보, ternary 신규 없음
- [ ] TODO/skip/only 없음
- [ ] 파일 상한: `lib.rs`·`ipc.rs` 순증 최소

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| snapshots 화이트리스트 누락 → 저장 후 quarantine | M | H (마지막 스냅샷 유실) | Task 6 #6 왕복 테스트 |
| v5 JSON이 `SettingsV6`로 잘못 파싱 | L | M | `ring_mode` 필수 + `schema_version` guard |
| TS 테스트 대량 수정 중 커버리지 하락 | M | M | 삭제한 `secondaryProvider` 테스트 자리에 SettingsPanel 목록 테스트 추가 |
| 수동 편집으로 `[antigravity]`가 첫 번째 → 패널 탭 미선택 | L | L | Phase 5에서 해소, 이 문서에 명시 |

## Notes
- **Phase 2 인계**: `lib.rs`의 antigravity 수집기 변수 한 줄(`MissingCliCollector(Provider::Antigravity)`)을 실제 수집기로 교체. `SIGN_IN_COMMAND.antigravity`의 실제 명령 확인. 선택되지 않은 Antigravity를 폴링할지 결정(Google 제재 위험, PRD Open Question).
- **Phase 6 인계 (CLAUDE.md 불변식 중 무효가 되는 것)**: "Ring mode is display-only", "Each ring carries its own orbiting mark…"의 `secondaryProvider(primary)` 언급, "Pet selection is independent of the primary provider", fixtureGateway `?ring=double` 설명.
- `secondary_notification_enabled`는 "첫 번째 이외의 선택된 provider 알림"으로 읽는다. 이름 변경은 알림 정책 확정 후.
