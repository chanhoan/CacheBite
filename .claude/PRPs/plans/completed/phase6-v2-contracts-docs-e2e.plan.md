# Plan: Phase 6 — v2 계약·문서·E2E 마무리

## Summary
v2 구현(Phase 1–5)에 맞춰 계약을 정리하고, 문서와 네이티브 E2E를 v1에서 v2로 옮긴다. 범위는 세 가지다. ① 미사용 IPC `get_history`를 제거한다(저장소는 유지). ② 모든 provider에 데이터가 없을 때 Compact 캡슐·카드가 "Checking…"/"Plenty left"로 잘못 보이는 문제를 고친다. ③ CLAUDE.md 불변식, `docs/architecture.md`, `docs/ui-contract.md`, `tests/e2e/native.spec.ts`를 v2 기준으로 다시 쓰고, 네이티브 E2E에 provider 1/2/3 변형을 넣는다.

## User Story
As a CacheBite 기여자(사람·에이전트), I want 문서와 불변식, 네이티브 E2E가 지금 v2의 실제 동작을 설명하고 검증하기를, so that v1 링 시절 규칙에 속거나 CI가 v1 셀렉터 때문에 깨지는 일 없이 v2를 안전하게 고칠 수 있다.

## Problem → Solution
CLAUDE.md·docs가 링·위성·펫 선택기·2-provider를 설명하고, native.spec이 v1 DOM(`Usage panel`, `data-provider`, `Set … as primary`, Settings 업데이트 점)을 찾아 native-smoke가 실패한다 → 문서는 v2 아키텍처·배치·모션 규칙을 설명하고 artifact를 UI 단일 원본으로 가리킨다. native.spec은 v2 DOM과 새 IPC 권한을 검증하고, provider 1/2/3을 실제 WebView에서 렌더해 확인한다.

## Metadata
- **Complexity**: Large (코드 변경은 작고 문서·E2E 재작성이 큼)
- **Source PRD**: `.claude/PRPs/prds/cachebite-v2-multi-provider-host.prd.md`
- **PRD Phase**: Phase 6 — 계약·문서·E2E 마무리
- **Estimated Files**: 약 16개
- **Branch**: `feat/v2-phase1-domain-settings`(PR #112에 이어서 푸시, 제품 오너 지시)

## 제품 오너 결정 (2026-12-03, 계획 질의)
| # | 질문 | 결정 |
|---|---|---|
| E1 | 미사용 `get_history` | **IPC만 제거**. 명령·allowlist·핸들러·`AppGateway.getHistory`·관련 타입·fixture·테스트를 지운다. `store/history.rs`와 actor의 히스토리 기록은 유지 |
| E2 | 모든 provider에 데이터가 없을 때 Compact 캡슐 | **첫 provider 안내 표시**. 예: `Claude · Sign in needed` / `Open for details`. artifact States 표에 이 상태를 추가 |

---

## UX Design

### Before
```
모든 provider 로그인 필요(production 스모크 상태)
[Bite zz]╭ ⟳ Checking…               ╮   ← 확인 중이 아닌데 계속 표시
         ╰                            ╯
카드: "Plenty left"                       ← 데이터가 없는데 넉넉하다고 표시
```

### After
```
[Bite zz]╭ Claude · Sign in needed ●●╮
         ╰ Open for details           ╯
카드: "Claude · Sign in needed" + 행마다 "Sign in needed"
```

### Interaction Changes
| Touchpoint | Before | After | Notes |
|---|---|---|---|
| 데이터 없음 + 확인 중 아님 | `Checking…` 무한 표시 | 첫 provider 이름 · 상태 단어, 부제 `Open for details` | E2. 하나라도 `loading`이면 기존처럼 `Checking…` |
| 카드 제목(데이터 없음) | `Plenty left` | 캡슐 제목과 같은 문구 | 색 없는 상태이므로 심각도 단어 없음 |
| 그 밖의 화면 | — | 변화 없음 | 문서·E2E 작업 |

---

## Mandatory Reading

| Priority | File | Lines | Why |
|---|---|---|---|
| P0 | `tests/e2e/native.spec.ts` | 전체(569) | 재작성 대상. 헬퍼(`switchToCacheBiteWindow`, `invokeFromCurrentWindow`, `waitForPanelVisibility`)는 유지 |
| P0 | `CLAUDE.md` | 전체(100) | "Architecture"·"Invariants" 절을 v2로 교체 |
| P0 | `docs/ui-contract.md` | §0, §4–§10 | 링·워커·GIF 절을 v2로 교체 |
| P0 | `docs/architecture.md` | "Usage model", "v1.1 bounded usage history", "Window behavior", "Asset contract", "Testing" | v2 반영 |
| P0 | `src/lib/state/usageModel.ts` | `capsuleCopy`, `cardCopy`, `CARD_NOTE` | E2 수정 지점 |
| P1 | `src-tauri/src/refresh/ipc.rs` | 1-30(imports), `get_history`(약 260행) | E1 |
| P1 | `src-tauri/src/lib.rs` | 15-60(핸들러 두 분기), `app.manage(history)` | E1 |
| P1 | `src-tauri/src/window/mod.rs` | `NativeCommand`, `command_allowed` | E1 |
| P1 | `src/lib/api/gateway.ts` | `HistoryPointModel`·`HistorySampleModel`·`HistoryModels`, `getHistory`, `HistoryWire`·`historySamples` | E1 |
| P1 | `.github/workflows/native-smoke.yml` | 전체 | E2E 실행 환경(fixture × update available/failed, production) |
| P2 | `.claude/PRPs/reports/phase5-v2-design-implementation-report.md` | 전체 | 문서에 옮길 결정과 편차 |
| P2 | artifact `project/States.dc.html` | `rows` | E2 상태 추가 |

## External Documentation
| Topic | Source | Key Takeaway |
|---|---|---|
| WebdriverIO Tauri service | 기존 `wdio.conf.ts`, `browser.tauri.switchWindow` | 새 의존성 없음. 기존 패턴만 쓴다 |

No external research needed — 기존 내부 패턴만 쓴다.

---

## Patterns to Mirror

### IPC 권한 검증 (E2E)
```ts
// SOURCE: tests/e2e/native.spec.ts:321-338
expect(await invokeFromCurrentWindow('toggle_panel')).toEqual({
  status: 'rejected',
  reason: 'forbidden',
});
```

### 인자 있는 invoke (헬퍼 확장)
현재 `invokeFromCurrentWindow(command)`는 인자를 받지 않는다(73-91행). `args?: Record<string, unknown>`를 두 번째 인자로 받아 `internals.invoke(requestedCommand, requestedArgs)`로 넘기도록 확장한다. `executeAsync` 직렬화 때문에 args는 일반 객체여야 한다.

### 설정 왕복 (E2E)
```ts
// SOURCE: tests/e2e/native.spec.ts:170-189 (waitForPersistedPrimary)
await browser.waitUntil(async () => {
  settings = await invokeFromCurrentWindow<NativeSettings>('get_settings');
  return settings.status === 'resolved' && settings.value.selected_providers[0] === provider;
}, { timeout: 10_000, interval: 100, timeoutMsg: '…' });
```

### allowlist 단위 테스트
```rust
// SOURCE: src-tauri/src/window/tests.rs (native_commands_are_authorized_by_window_label)
assert!(!command_allowed("overlay", NativeCommand::GetHistory));
```
`GetHistory`가 enum에서 사라지므로 이 줄은 삭제한다(컴파일러가 남은 참조를 모두 알려 준다).

### 모델 문구 테스트
```ts
// SOURCE: src/lib/state/usageModel.test.ts ('swaps in the refreshing, reset, resting and checking lines')
expect(capsuleCopy([], 'remaining', 'normal', null, NOW)).toMatchObject({ value: null, title: 'Checking…' });
```

---

## Files to Change

| File | Action | Justification |
|---|---|---|
| `src/lib/state/usageModel.ts` (+test) | UPDATE | E2: 데이터가 없을 때 캡슐·카드 문구 |
| `src/App.test.ts` | UPDATE | E2 통합 테스트, `getHistory` mock 제거 |
| artifact `project/States.dc.html` | UPDATE | E2 상태 행 추가 |
| `src-tauri/src/refresh/ipc.rs` | UPDATE | E1: `get_history` 제거, 미사용 import 정리 |
| `src-tauri/src/lib.rs` | UPDATE | E1: 핸들러 두 분기, `app.manage(history)` 제거 |
| `src-tauri/src/window/mod.rs`, `window/tests.rs` | UPDATE | E1: `NativeCommand::GetHistory` 제거 |
| `src/lib/api/gateway.ts`, `gateway.test.ts`, `fixtureGateway.ts` | UPDATE | E1: `getHistory`·History* 타입 제거 |
| `tests/e2e/native.spec.ts` | UPDATE (재작성) | v2 DOM, 새 IPC 권한, provider 1/2/3, 업데이트 UI |
| `CLAUDE.md` | UPDATE | v2 아키텍처·불변식 |
| `docs/architecture.md` | UPDATE | v2 반영 |
| `docs/ui-contract.md` | UPDATE (§4–§10 재작성) | v2 UI 계약 |
| `.claude/PRPs/prds/…prd.md` | UPDATE | Phase 6 상태, 결정 기록 |

## NOT Building
- 히스토리 저장소·마이그레이션·actor 기록 제거(E1 범위 밖)
- 새 화면·기능, artifact 디자인 변경(E2 문구 행 추가만)
- macOS `macOSPrivateApi`·Linux 트레이 실기기 검증(수동 항목으로만 남김)
- native-smoke 워크플로 구조 변경(env 변형은 그대로 둔다)
- `tests/pet_background_cleanup_test.py`의 기존 실패 4건(별도 이슈)

---

## Step-by-Step Tasks

### Task 1: 데이터가 없을 때 캡슐·카드 문구 (E2)
- **ACTION**: `usageModel.ts`.
- **IMPLEMENT**:
  ```ts
  /** One short word per no-data state, for the capsule and card title (E2). */
  const SHORT_STATE: Partial<Record<RowStatus, string>> = {
    auth: 'Sign in needed',
    no_quota: 'No quota for this sign-in',
    offline: 'Offline',
    error: 'Could not fetch usage',
  };
  /** "Claude · Sign in needed" when no provider has numbers and none is loading. */
  const noDataTitle = (rows: readonly UsageRow[]): string | null => {
    if (rows.some((row) => row.status === 'loading')) return null;
    const first = rows[0];
    const word = first ? SHORT_STATE[first.status] : undefined;
    return first && word ? `${first.name} · ${word}` : null;
  };
  ```
  - `capsuleCopy`의 `if (!top)` 분기: `noDataTitle(rows)`가 있으면 `{ value: null, dimmed: false, valueLevel: 'ok', title, sub: 'Open for details', aria: title }`, 없으면 기존 `Checking…`.
  - `cardCopy`: `top`이 없고 `noDataTitle(rows)`가 있으면 그것을 `title`로 쓴다.
  - 캡슐 `value === null`일 때 컴포넌트는 스피너를 그린다. 데이터 없음 상태에서는 스피너가 맞지 않으므로 `CapsuleCopy`에 `spinner: boolean`(refreshing·checking일 때만 true)을 추가하고 `CompactIsland.svelte`는 `capsule.spinner`일 때만 스피너를 그린다.
- **MIRROR**: 모델 문구 테스트.
- **GOTCHA**: 하나라도 `loading`이면 첫 실행이므로 `Checking…`을 유지한다. 첫 실행 E2E(`scenario=loading`)와 Phase 5 후속 수정을 깨면 안 된다.
- **VALIDATE**: 단위 테스트(전부 auth → `Claude · Sign in needed` / `Open for details`, spinner false; 하나라도 loading → `Checking…` spinner true; 첫 행 no_quota → `… · No quota for this sign-in`; 카드 제목 동일). App 테스트 1건(전부 `not_signed_in` → 캡슐 문구).

### Task 2: artifact에 E2 상태 추가
- **ACTION**: `edit_version`(slug UUID `78d08354-d6b7-408c-bfaa-f9addf0618a4`, `list_files`로 base_version 확인, path `project/States.dc.html`).
- **IMPLEMENT**: `rows` 배열의 `'Host value missing'` 행 앞에 추가:
  `{ state: 'No data from any provider', bite: 'sleep', compact: '“Claude · Sign in needed” · Open for details', full: 'notes in every column', minimal: 'no glow, no badge', copy: 'First provider’s note as the title' }`
- **GOTCHA**: slug는 short id가 아니라 UUID여야 한다(Phase 5에서 400 오류 경험).
- **VALIDATE**: `read_file`로 행 확인.

### Task 3: `get_history` IPC 제거 (E1)
- **ACTION**: 네이티브·렌더러 계약에서 제거.
- **IMPLEMENT**:
  - `window/mod.rs`: `NativeCommand::GetHistory`와 panel allowlist 항목 삭제. `window/tests.rs`의 해당 assert 삭제.
  - `refresh/ipc.rs`: `#[tauri::command] get_history` 삭제. `HistoryRepository`, `HistoryStore` import가 미사용이 되면 삭제.
  - `lib.rs`: 두 `apply_invoke_handler` 분기에서 `refresh::ipc::get_history` 삭제. `app.manage(history);`와 그 위 주석 삭제. `history` Arc는 `RefreshPersistence::new(snapshots, history.clone())`에 계속 쓰이므로 변수는 유지한다(`.clone()`이 불필요해지면 clippy 지시에 따라 정리).
  - `gateway.ts`: `HistoryPointModel`·`HistorySampleModel`·`HistoryModels`·`HistoryWire`·`HistorySampleWire`·`HistoryPointWire`·`historySamples`·`getHistory` 삭제.
  - `fixtureGateway.ts`·`App.test.ts`: `getHistory` 삭제. App 테스트의 `expect(gateway.getHistory).not.toHaveBeenCalled()` 삭제.
  - `gateway.test.ts`: `get_history` 매핑 부분 삭제(같은 테스트의 다른 명령 검증은 유지).
- **MIRROR**: Phase 5에서 `list_pet_packages`를 제거한 방식(NativeCommand → allowlist → 두 분기 → AppGateway → fixture).
- **GOTCHA**: `store/history.rs`, `HistoryRepository`, `RefreshPersistence`의 히스토리 기록은 건드리지 않는다(E1). `get_window_states`(webdriver 전용)와 혼동하지 않는다.
- **VALIDATE**: `cargo clippy --all-features --all-targets -- -D warnings`, `cargo test`, `pnpm check`, `rg "get_history|getHistory" src src-tauri/src tests` 결과 0건.

### Task 4: native.spec.ts 재작성
- **ACTION**: `tests/e2e/native.spec.ts`.
- **IMPLEMENT** (헬퍼와 `beforeEach`/`afterEach` 구조 유지):
  - `invokeFromCurrentWindow(command, args?)`로 확장.
  - `withSettings(patch, run)` 헬퍼: panel에서 `get_settings` → patch를 합쳐 `update_settings { settings }` → `run()` → finally에서 원래 설정 복원. `waitUntil`로 `settings-updated`가 overlay에 반영될 때까지 기다린다.
  - **공통(fixture·production)**
    1. 시작 상태: `main[aria-label="CacheBite"]`의 `data-collector-mode-*`, 시작 실패 문구 없음(기존 유지).
    2. 호스트 메트릭(기존 유지).
    3. 패널 토글 4회(기존 유지).
    4. IPC 권한: panel에서 `toggle_panel`·`show_pet_menu`·`open_panel`·`fit_overlay`·`update_tray` → `forbidden`. overlay에서 `get_update_state`·`check_for_update`·`install_update`·`refresh_provider`·`update_settings` → `forbidden`. `get_history`는 어느 창에서든 등록되지 않은 명령으로 거부(문구 대신 `status: 'rejected'`만 확인).
    5. 입력 검증: overlay에서 `fit_overlay { width: 0, height: 52, bite: {x:0,y:0,width:52,height:52} }` → `invalid_overlay_size`. `update_tray { title: '123456789', tooltip: '', busy: false }` → `invalid_tray_text`.
    6. `open_panel`: overlay에서 호출하면 패널이 보이고, 다시 호출해도 계속 보인다(열기 전용).
  - **fixture 전용**: 모든 collector가 `CredentialsMissing`을 돌려 provider가 auth 상태다.
    7. provider 1/2/3: n마다 `withSettings({ selected_providers: [claude, codex, antigravity].slice(0, n), desktop_style: 'compact' })` → panel에서 `section[aria-label$=" usage"]` 수가 n이고 각 타일에 `Sign in to the … CLI`가 있다. overlay에서 캡슐 제목이 `Claude · Sign in needed`(Task 1), n>1이면 `.dots .dot` 수가 n.
    8. 스타일: `desktop_style: 'full'`에서 overlay `.shelf` 폭이 `[220,240,360][n-1]`(n=3로 360 확인), `minimal`에서 `.ambient`가 240×120. 이어서 `fit_overlay`가 창 크기를 맞췄는지 `window.innerWidth >= 240`으로 확인.
    9. 업데이트(`CACHEBITE_E2E_UPDATE`)
       - `available`: panel에서 상태가 settle되면 Settings → Version 행 버튼 `Update available — {version}`이 활성. 패널을 다시 열어도 probe count가 그대로(기존 floor 테스트 유지).
       - `failed`: Settings Version 행에 `Update failed`, 설치 버튼 없음. `Refresh now`를 클릭해도 팝오버 유지.
       - `none`: `Up to date`.
  - **production 전용**: 기본 설정은 Claude 하나.
    10. panel 팝오버에 `Claude usage` 타일 하나와 `Sign in to the Claude CLI` + `claude login`이 있고, 본문에 `oauth_api|cli_rpc|cached`가 없다. `get_provider_states`의 기대값(claude `not_signed_in`, codex `not_installed`, snapshot null)은 기존 유지.
    11. 설정 영속: Settings에서 `Full` 카드를 누르면 `get_settings().desktop_style === 'full'`. finally에서 `compact`로 복원. `Settings could not be saved` 문구 없음.
- **MIRROR**: IPC 권한 검증, 설정 왕복 패턴.
- **GOTCHA**:
  - `show_pet_menu`를 overlay에서 실제로 호출하지 않는다(네이티브 메뉴 모달에 갇힘, 기존 주석).
  - `update_tray`를 정상 인자로 overlay에서 부르면 실제 트레이가 바뀌므로 검증 실패 경로만 쓴다.
  - Linux 트레이는 indicator 호스트가 없으면 생성이 실패하고 `eprintln`만 남긴다. E2E가 트레이 존재를 가정하면 안 된다.
  - `desktop_style` 변경이 overlay 창 크기를 바꾸므로, 스타일 테스트 뒤에는 반드시 `compact`로 복원한다(뒤 테스트의 셀렉터가 의존).
- **VALIDATE**: 로컬 `pnpm tauri build --debug --no-bundle --features webdriver` 후 `CACHEBITE_E2E_FIXTURES=1 CACHEBITE_EXPECTED_COLLECTOR_MODE=fixture pnpm test:e2e`, `CACHEBITE_E2E_UPDATE=available|failed` 변형, `CACHEBITE_EXPECTED_COLLECTOR_MODE=production`(fixture env 없이, `CACHEBITE_CODEX_PATH`를 없는 경로로). 그다음 push 후 native-smoke 6개 잡 녹색.

### Task 5: CLAUDE.md 갱신
- **ACTION**: `CLAUDE.md`의 Commands·Architecture·Invariants.
- **IMPLEMENT**:
  - Commands: `regenerate bundled tabby/corgi pet packages` → `regenerate the bundled Bite package and tray icons from docs/UI-plan/assets/pet/bite`.
  - Native commands 목록: `get_history`, `list_pet_packages` 삭제. `open_panel`, `fit_overlay`(`refresh/placement.rs`), `update_tray`(`tray.rs`) 추가. 구현 위치에 `refresh/placement.rs`, `tray.rs`를 추가하고, `ipc.rs` 800줄 상한 때문에 분리했다는 점을 적는다.
  - fixtureGateway: `?toast=layout`, `?ring=double` 설명 → `?providers=1|2|3`, `?scenario=healthy|calm|mixed|offline|loading`, `?style=compact|full|minimal`, `?displayAs=`. 수치는 artifact 시나리오에서 왔다는 점도 적는다.
  - Native layers `window/`: "anchor/flip" → `place_toward_center`(팝오버), `fit_keeping_anchor`(오버레이: 크기가 바뀔 때 Bite 화면 위치 고정, 걷기 등 크기가 그대로인 이동에는 보정 없음), `snap_to_corner`(Full, 24px). `store/pets`: 선택기 목록 언급 삭제, Bite 단일·`RETIRED_PETS`.
  - Renderer layers: 컴포넌트 목록을 v2로 교체(`OverlayStage`, `CompactIsland`, `FullShelf`, `MinimalAmbient`, `BiteSprite`, `Popover`, `HostSection`, `SettingsView`, `Switch`, `Segmented`, `SpeechBubble`). 순수 모델 `state/usageModel.ts`·`hostModel.ts`, `motion/biteMotion.ts`·`clipPlayer.ts`를 추가.
  - Invariants
    - **삭제**: "Pet selection is independent of the primary provider", "Ring mode is display-only", "Each ring carries its own orbiting mark…"
    - **추가 "Desktop style is display-only"**: `desktop_style`·`appearance`·`bite_wander`·`display_as`는 표시만 바꾸고 수집·refresh·알림 라우팅에 닿지 않는다. 색은 항상 사용률, 숫자는 `display_as`.
    - **추가 "Bite's motion rules are pure"**: `pickNextClip`/`walkTarget`/`homeZone`. 경계 벽 쪽 걷기 제외, 걷기 거리 ≥ 8px, 중앙 가중치, 데이터가 없으면 sleep. 테스트로 고정한다.
    - **추가 "Placement"**: 팝오버는 Bite(또는 트레이) 기준 화면 중앙 쪽으로 열고 flip·clamp(8px), 폭은 줄이지 않는다. 렌더러는 콘텐츠의 원래 높이를 재고(창 높이 측정 금지 — 래칫 회귀), 창이 스크롤을 맡는다.
    - **추가 "Tray"**: Minimal에서만 표시. macOS title·Windows tooltip, 문자열 상한(8/64자, 제어 문자 금지).
    - **수정 "Renderer command authority"**: overlay allowlist에 `open_panel`·`fit_overlay`·`update_tray`를 넣고, panel 목록에서 `get_history`·`list_pet_packages`를 뺀다. `provider-refreshing` 이벤트를 적는다.
    - **수정 "Pet manifest contract"**: Bite 클립 11종을 이름으로 재생한다. one-shot은 click·happy·nibble(렌더러 상수, manifest 스키마는 그대로).
    - **수정 "Panel visibility policy"**: 단일 클릭 `open_panel`(열기 전용)과 더블클릭 `toggle_panel`, 트레이 클릭 토글을 반영한다.
  - "Authoritative docs"에 artifact URL을 UI 단일 원본으로 추가.
- **GOTCHA**: CLAUDE.md는 매 세션 로드되므로 짧게 쓴다. 상세는 docs로 넘긴다. 현재 100줄에서 크게 늘리지 않는다.
- **VALIDATE**: `rg -n "SatelliteRing|orbitPath|ring_mode|primary_provider|tabby|corgi|list_pet_packages|get_history" CLAUDE.md` 결과 0건(은퇴 맥락 설명은 예외).

### Task 6: docs/architecture.md 갱신
- **IMPLEMENT**:
  - "Usage model": 1–3 provider 선택, settings v8 필드, `display_as`, tightest·mood 규칙, `no_quota`/`not_installed` 구분은 렌더러가 `unavailable_reason`으로 한다.
  - "v1.1 bounded usage history": 저장은 유지, v2에서는 IPC가 없고 화면도 없음(E1).
  - "Window behavior": Desktop style 3단계, 오버레이 맞춤(`fit_overlay`·`fit_keeping_anchor`), 팝오버 배치·래칫 방지, Full 스냅, 트레이, `provider-refreshing`.
  - "Asset contract": Bite 시트 → 프레임 87장, 클립 manifest, `docs/UI-plan`은 소스 전용, 트레이 아이콘 생성.
  - "Testing": 렌더러 E2E 변형 표(스타일 × 1/2/3, 팝오버 5상태), 네이티브 E2E 1/2/3.
- **VALIDATE**: 링·위성·tabby 언급 0건(은퇴 맥락 설명은 예외).

### Task 7: docs/ui-contract.md 갱신
- **IMPLEMENT**:
  - 맨 위에 "단일 원본은 artifact" 문단과 URL을 넣는다.
  - §0 핵심 결정 요약: v2 결정(D1–D4, E2)으로 교체.
  - §1–§3(상태 모델·전환·표시 우선순위)은 유지하되 `display_as`와 tightest 규칙을 추가한다.
  - §4 "오버레이 명세"를 "Desktop style"로 교체: Compact(캡슐·카드·자동 펼침 D1·호버 6초·354px), Full(220/240/360, 세로 캡슐), Minimal(빛 240, 배지 ≥70%, 트레이 D2), 포인터(클릭·더블클릭·드래그·우클릭, D3), 홈 존·클립 선택 규칙(States artboard 순서), 모션 줄이기.
  - §5 클릭 패널 → "공용 팝오버"(340, 5상태, 래칫 방지). §5.1 업데이트 알림 → Settings Version 행.
  - §6 GIF 에셋 계약 → "Bite 클립 계약"(11종, one-shot, 정지 프레임 index).
  - §7 말풍선·알림: 유지(문구 점검).
  - §8 구현 상수: `RANDOM_WEIGHTS`, `PICK_INTERVAL_MS`, `IDLE_SLEEP_MS`, `WALK_SPEED_PX_PER_MS`, `MIN_WALK_PX`, `AUTO_OPEN_MS`, `DOUBLE_CLICK_MS`, `PLACEMENT_MARGIN`, `FULL_SNAP_THRESHOLD`, 색 토큰 위치.
  - §9–§10: v2 범위와 검증 기준(E2E 변형)으로 교체.
- **GOTCHA**: artifact가 단일 원본이다. 수치를 문서에 중복으로 적을 때는 "artifact 값을 옮김"이라고 출처를 밝히고, 충돌하면 artifact를 따른다고 적는다.
- **VALIDATE**: `rg -n "분할 링|궤도 워커|SatelliteRing|GIF" docs/ui-contract.md` 결과 0건(은퇴 맥락 설명은 예외).

### Task 8: PRD 갱신과 보고
- **IMPLEMENT**: Decisions Log에 E1·E2를 추가하고, Phase 6 행을 complete로 바꾸고, 보고서 경로를 넣는다.
- **VALIDATE**: 아래 Validation Commands 전부.

---

## Testing Strategy

### Unit Tests
| Test | Input | Expected Output | Edge Case? |
|---|---|---|---|
| 전부 auth | rows: claude auth, codex auth | `Claude · Sign in needed` / `Open for details`, spinner false | |
| 하나라도 loading | claude loading, codex auth | `Checking…`, spinner true | ✓ |
| 첫 행 no_quota | antigravity no_quota 먼저 | `Antigravity · No quota for this sign-in` | |
| 카드 제목 | 전부 auth | 캡슐 제목과 같음 | |
| refreshing | 어떤 상태든 | spinner true | |
| allowlist | `GetHistory` 없음 | 컴파일로 보장 | |

### Edge Cases Checklist
- [ ] 첫 실행(전부 loading)은 그대로 `Checking…` + sleep
- [ ] 선택된 provider가 전부 미설치 → `buildRows`가 첫 선택을 남기고, 캡슐은 `… · `(not_installed는 SHORT_STATE에 없음) → `Checking…` 폴백. 미설치는 Settings에서 선택할 수 없지만, 이미 선택된 경우에도 거짓 문구를 띄우지 않는다
- [ ] native E2E가 스타일을 바꾼 뒤 반드시 복원

---

## Validation Commands

### Static Analysis
```bash
corepack pnpm check
corepack pnpm lint
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-features --all-targets -- -D warnings
```
EXPECT: 오류 0

### Unit / Full
```bash
corepack pnpm test:ci
cargo test --manifest-path src-tauri/Cargo.toml --all-features
```
EXPECT: 통과, 커버리지 ≥80%

### E2E
```bash
corepack pnpm test:e2e:renderer
corepack pnpm tauri build --debug --no-bundle --features webdriver
CACHEBITE_E2E_FIXTURES=1 CACHEBITE_EXPECTED_COLLECTOR_MODE=fixture corepack pnpm test:e2e
CACHEBITE_E2E_FIXTURES=1 CACHEBITE_EXPECTED_COLLECTOR_MODE=fixture CACHEBITE_E2E_UPDATE=available corepack pnpm test:e2e
CACHEBITE_E2E_FIXTURES=1 CACHEBITE_EXPECTED_COLLECTOR_MODE=fixture CACHEBITE_E2E_UPDATE=failed corepack pnpm test:e2e
CACHEBITE_EXPECTED_COLLECTOR_MODE=production CACHEBITE_CODEX_PATH=/nonexistent corepack pnpm test:e2e
```
EXPECT: 전부 통과. 이후 PR #112의 native-smoke 6개 잡 녹색

### Docs
```bash
rg -n "SatelliteRing|orbitPath|ring_mode|list_pet_packages|get_history|분할 링|궤도 워커" CLAUDE.md docs
```
EXPECT: 은퇴·제거를 설명하는 문맥 외 0건

### Manual Validation
- [ ] 자격증명이 없는 실기기에서 Compact 캡슐이 `Claude · Sign in needed`
- [ ] (Phase 5에서 넘어옴) 100%·125% 팝오버 높이, 150% 카드 펼침 시 Bite 위치

---

## Acceptance Criteria
- [ ] E1·E2 반영, 모든 Validation Commands 통과
- [ ] native-smoke(fixture 3개 OS, Linux X11/Wayland, production) 녹색
- [ ] CLAUDE.md·docs에 v1 링·펫 선택 규칙이 남지 않음

## Completion Checklist
- [ ] 새 IPC 3개와 `provider-refreshing`이 CLAUDE.md allowlist 설명과 일치
- [ ] `get_history` 잔재 0건(저장소 제외)
- [ ] console·TODO·skip 없음

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| WebView2·WebKitGTK에서 `.dots`·`.shelf` 측정값이 Chrome과 다름 | M | E2E 흔들림 | 폭은 정수 비교 대신 ±1px 허용, 개수·존재 위주로 단언 |
| 로컬에서 Linux·macOS 네이티브 E2E를 돌릴 수 없음 | H | CI에서 처음 발견 | Windows 로컬 실행 후 push, native-smoke 결과로 확인 |
| `update_settings`로 스타일을 바꾸면 overlay 창이 이동함 | M | 뒤 테스트의 창 전환 실패 | `withSettings`가 finally에서 원래 설정 복원 |
| CLAUDE.md가 길어짐 | M | 매 세션 토큰 비용 | 불변식은 한두 줄, 상세는 docs로 |

## Notes
- PR #112가 열려 있다. Phase 6 커밋은 같은 브랜치에 푸시해 PR을 갱신한다(제품 오너 지시).
- E2E 1/2/3: fixture collector가 `CredentialsMissing`을 돌려주므로 모든 provider가 auth 행(미설치처럼 숨겨지지 않음)으로 렌더된다. 그래서 개수 검증이 의미가 있다.
