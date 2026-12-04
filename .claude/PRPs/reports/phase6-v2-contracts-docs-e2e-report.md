# Implementation Report: Phase 6 — v2 계약·문서·E2E 마무리

## Summary
v2 계약을 정리하고 문서·네이티브 E2E를 v1에서 v2로 옮겼다. ① 미사용 IPC `get_history`를 제거했다(저장은 유지). ② 모든 provider에 숫자가 없고 확인 중도 아니면 Compact 캡슐·카드가 첫 provider 상태(`Claude · Sign in needed` / `Open for details`)를 보이게 했다. ③ CLAUDE.md, `docs/architecture.md`, `docs/ui-contract.md`, `tests/e2e/native.spec.ts`를 v2 기준으로 다시 썼다. 네이티브 E2E를 실제로 돌리다가 시작 경합 버그를 찾아 고쳤다.

## Assessment vs Reality

| Metric | Predicted (Plan) | Actual |
|---|---|---|
| Complexity | Large | Large (문서·E2E 재작성 + 계획에 없던 시작 경합 수정) |
| Confidence | — | Windows 로컬 네이티브 E2E 통과. Linux/macOS·production은 CI 확인 필요 |
| Files Changed | 약 16개 | 19개 + artifact 1개 |

## Tasks Completed

| # | Task | Status | Notes |
|---|---|---|---|
| 1 | 데이터 없음 캡슐·카드 문구 (E2) | done | `CapsuleCopy.spinner` 추가, `CompactIsland`는 `spinner`일 때만 스피너 |
| 2 | artifact States 행 추가 | done | version `1796287968-0ede`. `hint-placeholder-count` 10→11도 맞춤 |
| 3 | `get_history` IPC 제거 (E1) | done | `refresh/ipc.rs`의 `Arc` import도 미사용이 되어 삭제 |
| 4 | native.spec.ts 재작성 | done | 편차 있음 — 아래 참고 |
| 5 | CLAUDE.md | done | 100 → 104줄 |
| 6 | docs/architecture.md | done | |
| 7 | docs/ui-contract.md | done | 512 → 294줄. §1의 "주 provider" 표현도 v2로 정리 |
| 8 | PRD 갱신·보고 | done | Decisions Log에 E1·E2·시작 경합 추가 |

## Validation Results

| Level | Status | Notes |
|---|---|---|
| Static Analysis | pass | svelte-check 0, eslint·prettier 통과, `cargo fmt --check`, clippy `-D warnings` 통과 |
| Unit Tests | pass | vitest 295 (신규 5), 커버리지 95.35/89.99/92.37/95.35. cargo 202 |
| Build | pass | `vite build`, `tauri build --debug --no-bundle --features webdriver` |
| Renderer E2E | pass | 20 passing |
| Native E2E (Windows) | pass | fixture `none` 15, `available` 16, `failed` 15 passing |
| Native E2E production | 로컬 검증 불가 | 아래 Issues 참고. CI(Linux)에서 확인 |

## Files Changed

| File | Action |
|---|---|
| `src/lib/state/usageModel.ts` (+test) | UPDATED — `SHORT_STATE`, `noDataTitle`, `spinner` |
| `src/lib/components/CompactIsland.svelte` | UPDATED — 스피너 조건 |
| `src/App.svelte` | UPDATED — 시작 재시도, `data-collector-mode-antigravity` |
| `src/App.test.ts` | UPDATED — E2 통합, 시작 재시도 2건, `getHistory` 제거 |
| `src/lib/api/gateway.ts`, `gateway.test.ts`, `fixtureGateway.ts` | UPDATED — History* 타입·`getHistory` 제거 |
| `src/nativeWorkflow.test.ts` | UPDATED — v1 DOM 가드를 v2 셀렉터로 |
| `src-tauri/src/refresh/ipc.rs`, `lib.rs`, `window/mod.rs`, `window/tests.rs` | UPDATED — `get_history` 제거 |
| `tests/e2e/native.spec.ts` | REWRITTEN |
| `CLAUDE.md`, `docs/architecture.md`, `docs/ui-contract.md` | UPDATED |
| `.claude/PRPs/prds/cachebite-v2-multi-provider-host.prd.md` | UPDATED |
| artifact `project/States.dc.html` | UPDATED |

## Deviations from Plan

1. **시작 재시도 추가(계획 밖).** 네이티브 E2E에서 오버레이가 `CacheBite could not start`에 머무는 것을 발견했다. 설정 창(config window)이 setup 도중에 로드되는데 `RefreshService`·`CollectorModeDto`는 setup 끝에서야 `manage`된다. 그래서 첫 `get_provider_states`가 거부된다. Retry를 누르면 회복했다. 패널은 늦게 로드돼서 우연히 피했고, v1 spec은 패널만 확인해서 잡지 못했다. 렌더러 `start()`가 거부된 시작 읽기를 300 ms 간격으로 10회 재시도한 뒤에 오류를 보이게 했다. 창 생성을 setup 끝으로 옮기는 근본 수정은 창 위치 복원 등이 setup 안의 창에 기대고 있어 더 크다. 오버레이 시작을 확인하는 E2E 케이스를 추가했다.
2. **권한 검사에 유효한 인자 사용.** 인자가 필요한 명령(`fit_overlay`, `update_tray`, `refresh_provider`, `update_settings`)은 인자 없이 부르면 allowlist보다 인자 파싱이 먼저 거부한다. 유효한 인자를 넘겨 `forbidden`을 확인한다.
3. **스타일 대기는 `.stage[data-style]`로.** 계획의 "settings-updated 반영 대기"를 이미 있는 DOM 속성으로 구현했다.
4. **`src/nativeWorkflow.test.ts` 수정(계획 밖).** spec 소스를 문자열로 검사하는 가드가 v1 DOM(`data-provider`, `.update-available-row`)을 요구해서 v2 셀렉터로 바꿨다.
5. **artifact `hint-placeholder-count`** 10 → 11로 맞췄다(행 수와 일치).

## Issues Encountered

- **production 스모크 로컬 재현 불가.** 이 PC는 WSL 쪽 Claude 자격증명·Codex가 보여서 `CACHEBITE_CODEX_PATH=/nonexistent`와 빈 `USERPROFILE`·`CLAUDE_CONFIG_DIR`로도 credential-free가 되지 않는다(Claude `parse` 실패, Codex 실데이터). production 경로의 권한·스타일 영속 케이스는 통과했고, provider 상태 케이스만 CI 의존이다.
- **로컬 상태 오염.** 실제 자격증명으로 production 스모크를 돌린 뒤 fixture를 돌리면 30분 동안 캐시된 실제 Claude 스냅샷이 복원돼 E2 문구 대신 숫자가 보인다. Tauri의 app data 경로는 Known Folder API를 써서 `APPDATA` 환경 변수로 격리되지 않는다. CI는 매번 깨끗하다.
- **Windows Python + bash heredoc에서 백슬래시가 사라짐.** 문자열 한 줄을 Edit 도구로 고쳤다.

## Tests Written

| Test File | Tests | Coverage |
|---|---|---|
| `src/lib/state/usageModel.test.ts` | +2 | 데이터 없음 문구(전부 auth, 첫 행 no_quota, refreshing 스피너), loading 유지 |
| `src/App.test.ts` | +3 (1개 교체) | E2 통합, 시작 재시도 회복, 재시도 소진 후 Retry |
| `tests/e2e/native.spec.ts` | 15–16 | 오버레이 시작, IPC 권한 양방향, 입력 검증, `open_panel`, 1/2/3, Full/Minimal 크기, 업데이트 3상태, production |

## Next Steps
- [ ] push 후 PR #112의 native-smoke 6개 잡 확인(특히 production, Linux X11/Wayland, macOS)
- [ ] Manual: 자격증명 없는 실기기에서 Compact 캡슐 `Claude · Sign in needed`
- [ ] Manual(Phase 5에서 넘어옴): 100%·125% 팝오버 높이, 150% 카드 펼침 시 Bite 위치
- [ ] Code review via `/code-review`
