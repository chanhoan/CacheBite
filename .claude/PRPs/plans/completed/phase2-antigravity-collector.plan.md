# Plan: Phase 2 — Antigravity 수집기

구현과 검증 결과는 [Phase 2 구현 보고서](../../reports/phase2-antigravity-collector-report.md)에 기록했다.

## Summary
`agy usage --json`을 실행해 Antigravity 할당량을 가져오는 수집기를 추가한다. 사용자가 고른 모델 그룹 하나를 기존 `session`(5h)/`weekly` 구조에 매핑한다. 전체 그룹 이름 목록은 snapshot의 `groups`로 함께 내보낸다. **Antigravity는 `selected_providers`에 들어 있을 때만 자동으로 조회한다**(15분 주기). 수동 Refresh는 항상 허용한다. API key 로그인은 새 unavailable 사유 `no_quota`로 표시한다.

## User Story
Antigravity 구독자로서, 다른 provider와 같은 오버레이와 패널에서 Antigravity 모델 그룹의 5시간/주간 사용량을 보고 싶다. 그래야 `agy`를 따로 열지 않아도 된다.

## Problem → Solution
Phase 1에서 넣은 임시 수집기 `MissingCliCollector(Provider::Antigravity)`는 항상 `CliMissing`을 돌려준다 → `AntigravityCollector`로 교체한다. 수집기는 `agy usage --json`을 실행하고, 선택한 그룹의 5h/weekly 값을 snapshot으로 만든다. actor에는 `auto` 게이트를 둬서 선택되지 않은 동안 자동 조회를 막는다.

## Metadata
- **Complexity**: Large (Rust 9개 파일 + TS 6개 파일, 새 모듈 1개)
- **Source PRD**: `.claude/PRPs/prds/cachebite-v2-multi-provider-host.prd.md`
- **PRD Phase**: 2 — Antigravity 수집기
- **Estimated Files**: ~17 (테스트 포함)
- **예상 소요**: 구현 3시간 + 테스트 1.5시간

## Decisions (이 계획에서 확정)

| 결정 | 선택 | 근거 |
|---|---|---|
| 자동 조회 | **선택된 경우에만 15분마다 + 수동은 항상** | 제품 오너가 2026-12-03 결정. Paseo 주석에 따르면 `agy` 사용량 호출은 매번 Google 백엔드에서 할당량을 새로 계산하고, Google CLI 관리자들은 사용자가 요청할 때만 호출해 달라고 요구한다. 선택되지 않은 동안 호출 0회를 보장한다 |
| 호출 형식 | `agy usage --json` | `agy`의 전용 서브커맨드(`agy help usage`로 확인). Paseo의 `-p /usage`는 print 모드라 대화 턴을 거친다. 출력 JSON은 두 방식이 같다(실기기에서 확인) |
| 그룹 미선택·없는 그룹 | 첫 번째 그룹으로 대체 | `antigravity_group: None`이 기본값이라 설정 없이도 값이 나와야 한다 |
| 그룹 목록 전달 | `ProviderUsageSnapshot.groups: Option<Vec<String>>` | 새 IPC 명령이 필요 없다. 기존 provider-state 이벤트로 renderer에 전달된다. 그룹 이름은 모델 계열 이름이고 계정 식별자가 아니다(프라이버시 계약 위반 아님) |
| API key 로그인 | `CollectionOutcome::NoQuota` → `UnavailableReason::NoQuota` | PRD 요구 사항("unavailable(no quota)"). `not_signed_in`으로 처리하면 API key로 이미 로그인한 사용자에게 "로그인하라"고 잘못 안내하게 된다 |
| 실행 파일 찾기 | PATH 검색(Codex와 같은 검증 로직), WSL 미지원 | PRD Open Question의 기본값(미지원) |

---

## UX Design

### Before
Antigravity가 항상 "not installed" 상태다. Settings의 Second ring 선택지는 Claude/Codex뿐이다.

### After
```
Settings > Second ring: [None | Codex | Antigravity]   ← Antigravity 추가
오버레이 위성 링: Antigravity의 선택 그룹(기본은 첫 그룹) 5h/weekly
API key 로그인: 위성 링에 unavailable 배지, 패널 안내 문구 변경
```

### Interaction Changes
| Touchpoint | Before | After | Notes |
|---|---|---|---|
| Second ring 선택 | Claude/Codex | + Antigravity | 실기기에서 확인하는 경로. Primary 선택지는 그대로 둔다(패널에 Antigravity 열이 없음, Phase 5) |
| Antigravity를 선택으로 바꿈 | — | 즉시 1회 조회 후 15분 주기 시작 | 사용자 동작이니 호출해도 된다 |
| 선택에서 뺌 | — | 자동 조회 중단(호출 0회) | |
| 그룹 변경(`antigravity_group`) | — | 선택된 상태면 즉시 1회 조회 | 그룹 선택 UI는 Phase 5. 값은 지금도 저장된다 |

---

## Mandatory Reading

| Priority | File | Lines | Why |
|---|---|---|---|
| P0 | `src-tauri/src/collectors/codex.rs` | 1-123, 290-312, 405-415, 480-539 | 실행 파일 검증, spawn 설정(CREATE_NO_WINDOW, kill_on_drop), `classify_spawn_error`, 정규화 |
| P0 | `src-tauri/src/collectors/mod.rs` | all | `CollectorError` → `CollectionOutcome` 매핑, `MAX_RESPONSE_BYTES` |
| P0 | `src-tauri/src/refresh/actor.rs` | 170-260, 262-385, 450-460 | `Command`, `spawn_*`, `run` 루프의 자동 트리거 4곳, outcome 매핑 3곳 |
| P1 | `src-tauri/src/domain.rs` | 40-120 | `UnavailableReason`, `ProviderUsageSnapshot`, `CollectionOutcome` |
| P1 | `src-tauri/src/store/snapshots.rs` | 14-22, 236-280 | `OutcomeMetadata`, JSON 키 화이트리스트(`kind` 목록, snapshot 키 목록) |
| P1 | `src-tauri/src/lib.rs` | 148-205 | 수집기 조립, Phase 1에서 넣은 antigravity 자리 |
| P1 | `src-tauri/src/refresh/ipc.rs` | 328-362 | `update_settings` |
| P2 | `src/App.svelte` | 200-245 | unavailable 사유에 따라 상태를 고르는 분기 |
| P2 | `src/lib/state/engine.ts` | 185-200 | expiry 시 사유별 상태 |
| P2 | `src/lib/components/systemGuidance.ts` | all | 안내 문구 |

## External Documentation

| Topic | Source | Key Takeaway |
|---|---|---|
| `agy usage` 출력 | 실기기 실행 1회(2026-12-03, `agy usage --json`), Paseo `plugins/antigravity-provider/server/usage.ts` | 아래 "agy 출력 계약" |
| polling 정책 | Paseo 같은 파일의 주석 | 호출마다 Google 백엔드에서 할당량을 새로 계산한다. Google이 안전한 polling 간격을 공개하지 않았다 |

### agy 출력 계약 (실측)
```json
{
  "status": "SUCCESS",
  "response": "<tab-separated text; 무시>",
  "command": {
    "name": "usage",
    "data": {
      "groups": [
        { "name": "Gemini Models", "buckets": [
          { "id": "gemini-weekly", "name": "Weekly Limit Remaining", "window": "weekly",
            "remaining_fraction": 0.7153, "reset_time": "2026-12-08T06:10:54Z" },
          { "id": "gemini-5h", "name": "Five Hour Limit Remaining", "window": "5h",
            "remaining_fraction": 0.9473, "reset_time": "2026-12-03T05:04:07Z" } ] },
        { "name": "Claude and GPT models", "buckets": [
          { "id": "3p-weekly", "window": "weekly", "remaining_fraction": 1, "reset_time": "1970-01-01T00:00:00Z" },
          { "id": "3p-5h", "window": "5h", "remaining_fraction": 1, "reset_time": "1970-01-01T00:00:00Z" } ] }
      ]
    }
  }
}
```
- 그 밖의 필드(`conversation_id`, `usage`, `description` 등)는 무시한다. serde에 `deny_unknown_fields`를 **쓰지 않는다**.
- `reset_time`이 epoch 0이면 "아직 쓰지 않음"이라는 뜻이다 → `resets_at: None`.
- bucket에 `disabled: true`가 있거나 `remaining_fraction`이 null이면 그 창을 건너뛴다.
- `window`: `"5h"` → session(300분), `"weekly"` → weekly(10080분). 그 밖의 값(예: `"monthly"`)은 무시한다.
- `status != "SUCCESS"`면 `error` 또는 `response`에 메시지가 있다. 소문자로 바꾼 메시지에 `api key`, `api_key`, `api-key`, `apikey` 중 하나가 있으면 API key 로그인으로 본다(Paseo 정규식 `GEMINI_API_KEY|api[ _-]?key`와 같은 기준).
- 실측 출력에는 계정 식별자가 없다.

---

## Patterns to Mirror

### ONE_SHOT_CLI_SPAWN (codex 설정을 그대로 따른다)
```rust
// SOURCE: src-tauri/src/collectors/codex.rs:290-304
command
    .stdin(Stdio::piped())          // agy는 Stdio::null()
    .stdout(Stdio::piped())
    .stderr(Stdio::null())
    .kill_on_drop(true);
#[cfg(windows)]
{
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    command.as_std_mut().creation_flags(CREATE_NO_WINDOW);
}
```
```rust
// SOURCE: codex.rs:405-411
pub(crate) fn classify_spawn_error(kind: std::io::ErrorKind) -> CollectorError {
    if kind == std::io::ErrorKind::NotFound { CollectorError::CliMissing } else { CollectorError::Internal }
}
```

### EXECUTABLE_RESOLUTION
```rust
// SOURCE: codex.rs:27-63
pub fn resolve_codex_executable(path: &OsStr) -> Result<PathBuf, CollectorError> {
    for directory in std::env::split_paths(path) {
        if !directory.is_absolute() { continue; }
        for name in codex_executable_names() { /* canonicalize + validate_executable */ }
    }
    Err(CollectorError::CliMissing)
}
#[cfg(windows)] fn codex_executable_names() -> Vec<String> { /* PATHEXT × "codex" */ }
```
→ 이름(stem)을 인자로 받도록 일반화한다(Task 2).

### COLLECTOR_IMPL
```rust
// SOURCE: codex.rs:108-122
impl Collector for CodexCollector {
    fn provider(&self) -> Provider { Provider::Codex }
    fn collect(&self) -> Pin<Box<dyn Future<Output = CollectionOutcome> + Send + '_>> {
        Box::pin(async move {
            match collect_app_server(&self.executable, OffsetDateTime::now_utc()).await {
                Ok(snapshot) => CollectionOutcome::Success { snapshot },
                Err(error) => error.into_outcome(),
            }
        })
    }
}
```

### NORMALIZE (parse는 순수 함수, `now`는 주입)
```rust
// SOURCE: codex.rs:480-539
pub fn parse_rate_limits(body: &[u8], now: OffsetDateTime) -> Result<ProviderUsageSnapshot, CollectorError> {
    if body.len() > MAX_RESPONSE_BYTES { return Err(CollectorError::ResponseTooLarge); }
    ...
    Ok(ProviderUsageSnapshot { provider: Provider::Codex, plan_type, session, weekly,
        captured_at: now, source: Source::CliRpc, is_cached: false, revision: 0 })
}
```

### ACTOR_OUTCOME_ARM
```rust
// SOURCE: refresh/actor.rs:313-317
Some(CollectionOutcome::CliMissing) => {
    state.failure_class = None;
    state.unavailable_reason = Some(UnavailableReason::NotInstalled);
    schedule_backoff(&mut consecutive_failures, &mut backoff_deadline, config);
}
```

### AUTOMATIC_TRIGGERS (게이트로 막을 지점)
```rust
// SOURCE: refresh/actor.rs:271, 361-368, 378-384
let mut in_flight = Some(start_collect(Arc::clone(&collector)));   // 시작 시 조회
() = time::sleep_until(poll_deadline) => { ... start_if_idle ... }  // 15분 주기
() = sleep_optional(backoff_deadline), ... => { ... start_if_idle ... } // 실패 후 재시도
() = sleep_optional(reset_deadline), ... => { ...; refresh_pending |= !start_if_idle(..) } // 창 리셋 시점
```
`Command::Trigger`(수동, 디바운스 경유)는 게이트를 거치지 않는다.

### TEST_STRUCTURE (unix 가짜 CLI)
```rust
// SOURCE: collectors/tests.rs:215-237
#[cfg(unix)]
#[tokio::test]
async fn ...() {
    let dir = TempDir::new();
    let executable = dir.path().join("codex");
    fs::write(&executable, "#!/bin/sh\n...").unwrap();
    // chmod 0o755 후 실행
}
```

### LOGGING
수집기 로그는 `#[cfg(debug_assertions)] eprintln!("[CacheBite:codex] …")`(codex.rs:625-629)뿐이다. Antigravity 수집기에서는 **바이트 수만** 남긴다: `eprintln!("[CacheBite:antigravity] usage output received ({} bytes)", n)`. 출력 본문은 절대 로그에 남기지 않는다(프라이버시 계약).

---

## Files to Change

| File | Action | Justification |
|---|---|---|
| `src-tauri/src/collectors/antigravity.rs` | CREATE | 실행기 + 파서 + `AntigravityCollector` + `#[cfg(test)] mod tests` |
| `src-tauri/src/collectors/mod.rs` | UPDATE | `pub mod antigravity`, `CollectorError::NoQuota` |
| `src-tauri/src/collectors/codex.rs` | UPDATE | `resolve_cli_executable(path, stem)`로 일반화, `validate_executable`를 `pub(crate)`로 |
| `src-tauri/src/domain.rs` | UPDATE | `UnavailableReason::NoQuota`, `CollectionOutcome::NoQuota`, `ProviderUsageSnapshot.groups`, `is_valid_group_name` |
| `src-tauri/src/store/snapshots.rs` | UPDATE | `OutcomeMetadata::NoQuota`, 키 화이트리스트(`no_quota`, `groups`), groups 검증 |
| `src-tauri/src/store/settings.rs` | UPDATE | 그룹 이름 검증을 `domain::is_valid_group_name`으로 교체(중복 제거) |
| `src-tauri/src/refresh/actor.rs` | UPDATE | `auto` 게이트, `Command::SetAuto`, `NoQuota` arm 3곳 |
| `src-tauri/src/refresh/service.rs` | UPDATE | `try_*` 메서드 사용, `antigravity_schedule(prev, next)` 순수 함수 |
| `src-tauri/src/refresh/ipc.rs` | UPDATE | `update_settings`에서 schedule 적용(몇 줄) |
| `src-tauri/src/lib.rs` | UPDATE | 실제 수집기 조립, 시작 시 `auto` 초기값 |
| 기존 snapshot literal 8곳 | UPDATE | `groups: None` |
| `src/lib/contracts/domain.ts` | UPDATE | `'no_quota'`, `ProviderUiSnapshot.groups` |
| `src/lib/api/providerSnapshot.ts` | UPDATE | `groups?: string[] \| null` → `groups ?? null` |
| `src/App.svelte`, `src/lib/state/engine.ts` | UPDATE | `no_quota`를 `not_installed`와 같은 'unavailable' 경로로 처리 |
| `src/lib/components/systemGuidance.ts` | UPDATE | provider별 unavailable 문구 |
| `src/lib/components/SettingsPanel.svelte` | UPDATE | `RING_PROVIDERS`에 `'antigravity'` 추가 |
| TS 테스트 (snapshot literal, SettingsPanel, guidance) | UPDATE | |

## NOT Building
- 그룹 선택 UI. 값 저장과 조회 트리거만 한다. UI는 Phase 5.
- 패널의 Antigravity 열. `PANEL_ORDER`는 그대로 둔다(Phase 5).
- Primary provider 선택지에 Antigravity 추가. 패널 열이 없어서 Phase 5.
- WSL `agy` 폴백(PRD 기본값: 미지원).
- `no_quota` 전용 배지·디자인. Phase 2는 기존 unavailable 표시를 재사용하고 문구만 바꾼다.
- Claude/Codex 자동 조회 게이트. 이번 결정은 Antigravity에만 적용한다. 메커니즘은 범용이지만 Claude/Codex는 항상 `auto = true`.
- 그룹이 바뀔 때 history 분리. 같은 provider 시계열에 이어 붙는다(Risks 참고).
- `CACHEBITE_AGY_PATH` 같은 경로 override. 필요해지면 추가한다.

---

## Step-by-Step Tasks

### Task 1: 도메인 확장
- **ACTION**: `domain.rs`
- **IMPLEMENT**:
  - `UnavailableReason::NoQuota` (serde `"no_quota"`).
  - `CollectionOutcome::NoQuota` (tag `kind`, `"no_quota"`).
  - `ProviderUsageSnapshot`에 `#[serde(default)] pub groups: Option<Vec<String>>` (`revision` 뒤). Claude/Codex는 항상 `None`.
  - `pub const MAX_PROVIDER_GROUPS: usize = 8;`, `pub const MAX_GROUP_NAME_CHARS: usize = 64;`
  - `pub fn is_valid_group_name(name: &str) -> bool { !name.is_empty() && name.chars().count() <= MAX_GROUP_NAME_CHARS && !name.chars().any(char::is_control) }`
- **GOTCHA**: `ProviderUsageSnapshot { … }` literal 8곳(`collectors/claude.rs:182`, `codex.rs:526`, `collectors/tests.rs:787`, `domain.rs:94`, `domain_test.rs:53`, `refresh/tests.rs:197`, `store/tests.rs:41-42`)에 `groups: None` 추가. `cargo check --all-targets`로 확인.
- **VALIDATE**: `cargo check --all-features --all-targets`

### Task 2: 실행 파일 찾기 일반화
- **ACTION**: `collectors/codex.rs`
- **IMPLEMENT**: `pub(crate) fn resolve_cli_executable(path: &OsStr, stem: &str) -> Result<PathBuf, CollectorError>`로 본문을 옮기고 `codex_executable_names()`를 `cli_executable_names(stem)`으로 바꾼다(Windows: PATHEXT × stem, 그 밖: `vec![stem.to_owned()]`). `resolve_codex_executable(path)`는 `resolve_cli_executable(path, "codex")` 한 줄로 남긴다(외부 호출자 유지). `validate_executable`를 `pub(crate)`로.
- **MIRROR**: EXECUTABLE_RESOLUTION
- **GOTCHA**: 비-Windows 반환 타입이 `Vec<&'static str>`에서 `Vec<String>`으로 바뀐다. 양쪽 cfg 분기가 같은 타입을 쓰게 맞춘다.
- **VALIDATE**: 기존 codex 테스트 녹색.

### Task 3: `collectors/antigravity.rs`
- **ACTION**: CREATE
- **IMPLEMENT**:
  ```rust
  const USAGE_ARGV: [&str; 2] = ["usage", "--json"];
  const USAGE_TIMEOUT: Duration = Duration::from_secs(18); // Paseo와 같은 기준
  const SESSION_MINUTES: u32 = 300;
  const WEEKLY_MINUTES: u32 = 10_080;

  pub type GroupSource = Box<dyn Fn() -> Option<String> + Send + Sync>;

  pub struct AntigravityCollector { executable: PathBuf, group: GroupSource }
  impl AntigravityCollector {
      pub fn new(executable: PathBuf, group: GroupSource) -> Result<Self, CollectorError> {
          super::codex::validate_executable(&executable)?;
          Ok(Self { executable, group })
      }
  }
  // Collector impl: provider() = Antigravity;
  // collect: run_usage(&self.executable, USAGE_TIMEOUT).await
  //          .and_then(|(body, exited_ok)| parse_usage(&body, exited_ok, (self.group)().as_deref(), now))
  //          → Success / error.into_outcome()

  pub(crate) async fn run_usage(executable: &Path, timeout: Duration)
      -> Result<(Vec<u8>, bool), CollectorError>
  // validate_executable → Command::new(executable).args(USAGE_ARGV)
  // stdin null / stdout piped / stderr null / kill_on_drop / CREATE_NO_WINDOW
  // spawn 실패 → classify_spawn_error(kind)
  // tokio::time::timeout(timeout, async { stdout.take(MAX_RESPONSE_BYTES as u64 + 1).read_to_end; child.wait() })
  //   경과 → Timeout. 읽기·wait 실패 → Internal.
  // body.len() > MAX_RESPONSE_BYTES → ResponseTooLarge
  // 반환 (body, status.success())
  // debug 빌드: 바이트 수만 eprintln

  pub fn parse_usage(body: &[u8], exited_ok: bool, selected: Option<&str>, now: OffsetDateTime)
      -> Result<ProviderUsageSnapshot, CollectorError>
  ```
  파싱 규칙:
  1. `serde_json::from_slice::<UsageEnvelope>` 실패 → `exited_ok`면 `Parse`, 아니면 `Provider`.
  2. `status != "SUCCESS"` → 메시지(`error`, 없으면 `response`, 둘 다 없으면 빈 문자열)가 API key 패턴에 맞으면 `NoQuota`, 아니면 `Provider`.
  3. `command`나 `data`가 없으면 → `Parse`.
  4. `groups`가 비어 있으면 → `NoQuota`.
  5. 그룹 고르기: `selected`와 `name`이 정확히 같은 그룹, 없으면 첫 그룹.
  6. 그 그룹의 bucket 순회: `disabled == true` 또는 `remaining_fraction == None`이면 건너뜀. `window`를 trim하고 소문자로 바꿔서 `"5h"` → session, `"weekly"` → weekly, 그 밖은 건너뜀. 같은 창이 두 번 나오면 첫 번째를 쓴다. `used = (1.0 - remaining) * 100.0` → `UsageWindow::new(used, minutes, reset)` (clamp는 `new`가 한다. `Err`면 `Parse`).
  7. reset: `OffsetDateTime::parse(s, &Rfc3339)`. 실패하거나 `unix_timestamp() <= 0`이면 `None`. `// ponytail:` 주석으로 남긴다: "파싱 못 하는 reset은 사용량을 버리지 않고 None으로 둔다".
  8. session과 weekly가 둘 다 없으면 → `NoQuota`.
  9. `groups`: 모든 그룹 이름 중 `is_valid_group_name`을 통과한 것만, 앞에서부터 `MAX_PROVIDER_GROUPS`개.
  10. 결과: `ProviderUsageSnapshot { provider: Antigravity, plan_type: None, session, weekly, captured_at: now, source: Source::CliRpc, is_cached: false, revision: 0, groups: Some(groups) }`.
  - wire 구조체: `UsageEnvelope { status: String, error: Option<String>, response: Option<String>, command: Option<UsageCommand> }`, `UsageCommand { data: Option<UsageData> }`, `UsageData { groups: Vec<UsageGroup> }`, `UsageGroup { name: String, buckets: Vec<UsageBucket> }`, `UsageBucket { window: String, remaining_fraction: Option<f64>, reset_time: Option<String>, #[serde(default)] disabled: bool }`. 모두 `Deserialize`만 쓰고 `deny_unknown_fields`는 쓰지 않는다.
- **MIRROR**: ONE_SHOT_CLI_SPAWN, COLLECTOR_IMPL, NORMALIZE, LOGGING
- **IMPORTS**: `super::{Collector, CollectorError, MAX_RESPONSE_BYTES}`, `super::codex::{classify_spawn_error, validate_executable}`, `crate::domain::{…}`, `time::format_description::well_known::Rfc3339`, `tokio::{io::AsyncReadExt, process::Command}`
- **GOTCHA**: `child.stdout.take()`로 stdout을 꺼낸 뒤에 `child.wait()`를 기다린다. 이 순서를 지키지 않으면 출력이 큰 경우 파이프가 막혀서 교착 상태가 생길 수 있다. 1 MiB를 넘으면 더 읽지 않고 `ResponseTooLarge`를 반환한다(`kill_on_drop`이 자식 프로세스를 정리한다).
- **GOTCHA**: `// ponytail: kill_on_drop만 쓴다. agy가 손자 프로세스를 남기는 게 확인되면 codex처럼 process group kill을 추가한다.`
- **VALIDATE**: Task 8의 파서 테스트.

### Task 4: `CollectorError::NoQuota` + 모듈 등록
- **ACTION**: `collectors/mod.rs`
- **IMPLEMENT**: `pub mod antigravity;`, `#[error("provider reports no subscription quota")] NoQuota`, `into_outcome`: `Self::NoQuota => CollectionOutcome::NoQuota`.
- **VALIDATE**: `cargo check`

### Task 5: 저장소 — `no_quota`, `groups`
- **ACTION**: `store/snapshots.rs`, `store/settings.rs`
- **IMPLEMENT**:
  - `OutcomeMetadata::NoQuota`.
  - `validate_json_schema`: `Some("success" | "credentials_missing" | "cli_missing" | "no_quota")`; snapshot 키 목록에 `"groups"` 추가.
  - `validate_record`: snapshot의 `groups`가 `Some(g)`면 `g.len() <= MAX_PROVIDER_GROUPS && g.iter().all(|n| is_valid_group_name(n))`, 아니면 `InvalidData "snapshot groups invalid"`.
  - `settings.rs` `validate`: `antigravity_group` 검증 조건을 `!is_valid_group_name(group)`로 교체하고 `MAX_ANTIGRAVITY_GROUP_CHARS` 상수는 삭제한다.
- **GOTCHA**: 화이트리스트를 빠뜨리면 `no_quota`나 `groups`를 저장한 다음 로드에서 **파일 전체가 quarantine**된다(Phase 1과 같은 함정).
- **VALIDATE**: Task 8의 저장 후 재로드 테스트.

### Task 6: actor `auto` 게이트 + `NoQuota`
- **ACTION**: `refresh/actor.rs`
- **IMPLEMENT**:
  - `enum Command { Trigger(RefreshReason), SetAuto(bool) }`.
  - `spawn_inner(…, auto: bool)`. `spawn`은 `true`를 넘긴다. `spawn_persistent(c, cfg, p)`는 `spawn_persistent_with_auto(c, cfg, p, true)`를 부른다. 새 `pub fn spawn_persistent_with_auto(…, auto: bool)`, 테스트용 `#[cfg(test)] pub(crate) fn spawn_with_auto(collector, config, auto)`.
  - `run(…, mut auto: bool)`:
    - `let mut in_flight = auto.then(|| start_collect(Arc::clone(&collector)));`
    - poll 분기: `poll_deadline` 갱신은 그대로 하고, `if auto { refresh_pending |= !start_if_idle(..) }`.
    - backoff 분기: `if auto { … }`.
    - reset 분기: `reset_pending` 표시는 그대로 하고, 조회는 `if auto`일 때만.
    - `Some(Command::SetAuto(enabled)) => { if enabled && !auto { refresh_pending |= !start_if_idle(&mut in_flight, &collector); } auto = enabled; }`
    - `Trigger`는 바꾸지 않는다(수동 조회는 항상 허용).
  - `RefreshHandle`: `pub fn try_set_auto(&self, enabled: bool) -> Result<(), &'static str>`, `pub fn try_trigger(&self, reason) -> Result<(), &'static str>`. 둘 다 `commands.try_send` 사용. 실패하면 `"refresh actor busy or stopped"`.
  - outcome arm: `Some(CollectionOutcome::NoQuota) => { failure_class = None; unavailable_reason = Some(NoQuota); schedule_backoff(..) }`.
  - 저장 매핑(331-334): `NoQuota` → `OutcomeMetadata::NoQuota`. `provider_state_from_record`: `NoQuota => (None, Some(UnavailableReason::NoQuota))`.
- **MIRROR**: ACTOR_OUTCOME_ARM, AUTOMATIC_TRIGGERS
- **GOTCHA**: 331-334의 if/else 체인은 `unavailable_reason`로 판정한다. `NoQuota` 분기를 넣지 않으면 `Success`로 저장된다(데이터 오염).
- **GOTCHA**: `SetAuto(true)`로 실행되는 첫 조회는 디바운스 없이 바로 시작해도 된다. 사용자가 선택을 바꾼 결과라 연속 호출이 생기지 않는다.
- **VALIDATE**: Task 8의 actor 테스트.

### Task 7: 조립과 settings 연동
- **ACTION**: `refresh/service.rs`, `refresh/ipc.rs`, `lib.rs`
- **IMPLEMENT**:
  - `service.rs`:
    ```rust
    #[derive(Debug, PartialEq, Eq)]
    pub struct AntigravitySchedule { pub auto: bool, pub refresh_now: bool }
    /// Antigravity polls only while selected; a group change re-reads once.
    pub fn antigravity_schedule(previous: &Settings, next: &Settings) -> AntigravitySchedule {
        let selected = |s: &Settings| s.selected_providers.contains(&Provider::Antigravity);
        AntigravitySchedule {
            auto: selected(next),
            refresh_now: selected(previous) && selected(next)
                && previous.antigravity_group != next.antigravity_group,
        }
    }
    impl RefreshService {
        pub fn apply_antigravity_schedule(&self, schedule: &AntigravitySchedule) {
            let _ = self.antigravity.try_set_auto(schedule.auto);
            if schedule.refresh_now { let _ = self.antigravity.try_trigger(RefreshReason::Manual); }
        }
    }
    ```
    (`try_send`가 실패한다는 건 actor가 바쁘거나 멈췄다는 뜻이다. settings 저장은 이미 끝났으니 에러를 무시해도 데이터는 잃지 않는다. 주석으로 남긴다.)
  - `ipc.rs` `update_settings`: 인자에 `service: State<'_, RefreshService>`를 추가한다. `persist_and_apply_settings` 성공 직후 `service.apply_antigravity_schedule(&antigravity_schedule(&previous, &settings));`
  - `lib.rs`:
    ```rust
    let antigravity_auto = settings_repository.load()
        .map(|s| s.selected_providers.contains(&domain::Provider::Antigravity))
        .unwrap_or(false);
    let antigravity: Arc<dyn collectors::Collector> = if fixture_mode {
        Arc::new(collectors::UnavailableFixtureCollector(domain::Provider::Antigravity))
    } else {
        let group_settings = store::SettingsRepository::new(&app_data);
        std::env::var_os("PATH")
            .ok_or(collectors::CollectorError::CliMissing)
            .and_then(|path| collectors::codex::resolve_cli_executable(&path, "agy"))
            .and_then(|exe| collectors::antigravity::AntigravityCollector::new(
                exe, Box::new(move || group_settings.load().ok().and_then(|s| s.antigravity_group))))
            .map(|c| Arc::new(c) as Arc<dyn collectors::Collector>)
            .unwrap_or_else(|_| Arc::new(collectors::MissingCliCollector(domain::Provider::Antigravity)))
    };
    ```
    세 번째 `spawn_persistent` 호출을 `spawn_persistent_with_auto(antigravity, …, persistence, antigravity_auto)`로 바꾼다. Phase 1 주석("Phase 2 replaces…")은 지운다.
- **GOTCHA**: `SettingsRepository::new`를 두 번 만들어도 `path_lock`이 경로별로 mutex를 공유하니까 안전하다(`store/mod.rs`의 `path_lock`).
- **GOTCHA**: `resolve_cli_executable`가 `pub(crate)`면 lib.rs는 같은 crate라 호출할 수 있다. `resolve_codex_executable`는 `pub` 그대로 둔다.
- **GOTCHA**: `lib.rs` 918줄, `ipc.rs` 812줄. 순증은 각각 10줄 이내로 유지한다.
- **VALIDATE**: `cargo clippy --all-features --all-targets -- -D warnings`

### Task 8: Rust 테스트
- **ACTION**: `collectors/antigravity.rs`의 `mod tests`, `store/tests.rs`, `refresh/tests.rs`
- **IMPLEMENT**:
  - 파서(위 실측 JSON을 축약한 합성 fixture, 시각 고정):
    1. `parses_the_first_group_when_none_is_selected`: session 5.27%(=1−0.9473), weekly 28.46%, resets 파싱, `groups == ["Gemini Models","Claude and GPT models"]`
    2. `selects_the_named_group`: `Some("Claude and GPT models")` → used 0, resets `None`(epoch 0)
    3. `falls_back_to_the_first_group_for_an_unknown_name`
    4. `api_key_sign_in_reports_no_quota`: `{"status":"ERROR","error":"Set GEMINI_API_KEY …"}` → `NoQuota`; `"Using API key auth"`도 `NoQuota`
    5. `other_failure_status_is_a_provider_error`
    6. `empty_groups_or_no_usable_buckets_report_no_quota` (disabled, null fraction, `monthly`만 있음)
    7. `malformed_output_is_parse_or_provider_by_exit_status`: `b"not json"` + `true` → Parse, `false` → Provider
    8. `oversized_or_invalid_group_names_are_dropped`: 이름 9개, 65자 이름, 제어문자 이름
  - 실행기:
    9. `missing_executable_is_cli_missing`(모든 OS): 존재하지 않는 절대 경로 → `CliMissing`
    10. `#[cfg(unix)] runs_usage_with_the_fixed_argv`: 가짜 스크립트가 `"$@"`를 파일에 기록하고 fixture를 출력 → `Success`, 인자 `usage\n--json`
    11. `#[cfg(unix)] slow_cli_times_out`: `sleep 30` + `run_usage(.., Duration::from_millis(200))` → `Timeout`
    12. `#[cfg(unix)] oversized_output_is_rejected`: `head -c 1048577 /dev/zero` → `ResponseTooLarge`
  - 저장소: 13. `no_quota_outcome_and_groups_round_trip_without_quarantine`; 14. `snapshot_with_invalid_groups_is_rejected`
  - actor(`#[tokio::test(start_paused = true)]`, 기존 `FakeCollector` 사용):
    15. `unselected_actor_never_collects_on_its_own`: `spawn_with_auto(.., false)` → `settle()` 후 시간을 `poll_interval * 3`만큼 진행 → 조회 0회
    16. `manual_trigger_collects_even_when_unselected`: `trigger(Manual)` → 디바운스 후 1회
    17. `enabling_auto_collects_immediately_and_then_polls`: `try_set_auto(true)` → 1회, `poll_interval` 진행 → 2회
    18. `disabling_auto_stops_polling`
    19. `no_quota_outcome_sets_the_unavailable_reason`
  - schedule: 20. `antigravity_schedule` 표 테스트(선택 on/off × 그룹 변경 여부)
- **MIRROR**: TEST_STRUCTURE, 기존 `provider_actors_progress_independently`(refresh/tests.rs)
- **VALIDATE**: `cargo test --manifest-path src-tauri/Cargo.toml --all-features`

### Task 9: TS
- **ACTION**: contracts·wire·engine·App·guidance·SettingsPanel
- **IMPLEMENT**:
  - `domain.ts`: `UnavailableReason = 'not_installed' | 'not_signed_in' | 'no_quota'`; `ProviderUiSnapshot`에 `readonly groups: readonly string[] | null`.
  - `providerSnapshot.ts`: wire에 `readonly groups?: readonly string[] | null`, 매핑 `groups: wire.groups ?? null`.
  - `App.svelte`(236줄): `if (wire.unavailable_reason === 'not_installed' || wire.unavailable_reason === 'no_quota')` → `cli_missing`.
  - `engine.ts`(197줄): 같은 조건으로 바꾼다.
  - `systemGuidance.ts`: `const UNAVAILABLE_HINT: Record<Provider, string> = { claude: 'The Claude CLI is not installed', codex: 'The Codex CLI is not installed', antigravity: 'Antigravity CLI not installed, or this sign-in has no subscription quota' };` → `case 'unavailable': return UNAVAILABLE_HINT[provider];`
  - `SettingsPanel.svelte`: `RING_PROVIDERS = ['claude', 'codex', 'antigravity']`, 주석 "Antigravity has no collector yet" 삭제.
  - 테스트: `ProviderUiSnapshot` literal에 `groups: null`; `SettingsPanel.test.ts`의 Second ring 옵션 기대값을 `['none','codex','antigravity']`로; `systemGuidance` 테스트에 antigravity unavailable 1줄; `providerSnapshot` 매핑 테스트(있다면)에 `groups` 1줄.
- **GOTCHA**: 렌더러 E2E `?ring=double`은 계속 `['claude','codex']`이라 영향이 없다.
- **VALIDATE**: `corepack pnpm test:ci`, `corepack pnpm test:e2e:renderer`

---

## Testing Strategy

### Unit Tests
| Test | Input | Expected Output | Edge Case? |
|---|---|---|---|
| 첫 그룹 기본 | 실측 fixture, 그룹 미지정 | Gemini 5h/weekly, groups 2개 | |
| 지정 그룹 | `"Claude and GPT models"` | used 0, reset None | ✓ epoch 0 |
| 없는 그룹 이름 | `"Nope"` | 첫 그룹 | ✓ |
| API key | status ERROR + api key 메시지 | NoQuota | ✓ |
| 기타 실패 | status ERROR | Provider | |
| 빈 그룹·쓸 수 있는 bucket 없음 | — | NoQuota | ✓ |
| 깨진 출력 | not json | Parse / Provider | ✓ |
| 1 MiB 초과 | 1 MiB + 1 | ResponseTooLarge | ✓ |
| 시간 초과 | sleep | Timeout → Network | ✓ |
| 미설치 | 없는 경로 | CliMissing | ✓ |
| 선택 안 됨 | auto=false | 자동 조회 0회 | ✓ |
| 수동 조회 | auto=false + Manual | 1회 | ✓ |
| 선택으로 전환 | SetAuto(true) | 즉시 1회 + 이후 주기 조회 | |

### Edge Cases Checklist
- [x] 빈 입력/그룹 없음
- [x] 최대 크기 초과
- [x] 잘못된 타입·형식
- [x] 프로세스 시간 초과, 미설치
- [ ] 동시 접근: actor 단일 소유, 신규 동시성 없음
- [ ] 권한 거부: spawn의 `PermissionDenied` → `Internal`(기존 `classify_spawn_error`)

---

## Validation Commands
```bash
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-features --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --all-features
corepack pnpm test:ci
corepack pnpm test:e2e:renderer
```
EXPECT: 모두 녹색. unix 전용 테스트 3개는 CI(Linux)에서 실행된다.

### Manual Validation (실기기, Windows)
- [ ] `pnpm tauri dev` → Settings > Second ring = Antigravity → 위성 링에 Gemini 그룹 5h 값이 표시된다
- [ ] Second ring = None → 이후 15분 동안 `agy` 프로세스가 실행되지 않는다(작업 관리자로 확인)
- [ ] settings.json에서 `antigravity_group`을 `"Claude and GPT models"`로 바꾸고 Settings에서 아무 값이나 저장 → 값이 바뀐다

---

## Acceptance Criteria
- [ ] PRD 성공 신호: 파서 테스트(정상, API key, 미설치, timeout, 형식 오류) 통과
- [ ] 선택되지 않으면 자동 호출 0회(actor 테스트로 증명)
- [ ] 실기기에서 Antigravity 사용량이 표시된다
- [ ] `cargo test`, `pnpm test:ci`, renderer E2E 녹색

## Completion Checklist
- [ ] 출력 본문은 로그·DTO에 남기지 않는다(그룹 이름만 전달)
- [ ] 새 persisted 값(`no_quota`, `groups`)이 화이트리스트에 들어 있다
- [ ] TODO/skip/only 없음

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| "로그인 안 됨"일 때 `agy` 메시지 형식을 모름 | H | M | 현재는 `Provider` 실패로 처리된다(재시도 + 오류 문구). 실기기에서 로그아웃 상태 출력을 보고 패턴을 추가한다 |
| 15분 주기 조회가 Google 정책과 충돌 | M | H | 선택된 경우에만 조회한다. 실패하면 기존 backoff(최대 5분 간격)가 적용된다. 문제가 생기면 `poll_interval`을 Antigravity만 늘린다 |
| 그룹 변경 후 history 시계열이 섞임 | M | L | 문서화. Phase 5 디자인에서 처리 여부를 결정한다 |
| `agy`가 손자 프로세스를 남김 | L | M | `ponytail:` 주석. 확인되면 process group kill을 추가한다 |
| macOS GUI 앱에서 PATH에 `agy`가 없음 | M | M | Codex와 같은 한계. native-smoke에서 확인한다 |

## Notes
- 실측 출력 샘플(계정 식별자 없음)을 근거로 fixture를 합성한다. 실제 파일은 레포에 넣지 않는다.
- `agy`에는 `login` 서브커맨드가 없다. 로그인은 `agy`를 대화형으로 실행해서 한다. 그래서 `SIGN_IN_COMMAND.antigravity = 'agy'`는 그대로 둔다.
