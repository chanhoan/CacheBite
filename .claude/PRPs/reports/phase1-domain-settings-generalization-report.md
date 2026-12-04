# Implementation Report: Phase 1 — 도메인·settings 일반화

## Summary
`Provider::Antigravity`를 추가하고, settings를 v7으로 올렸어(`selected_providers` 1~3개, `antigravity_group`, `display_as`). v1~v6 settings 파일은 모두 v7으로 마이그레이션돼. snapshots, history, refresh, IPC DTO, TS 계약이 provider 3개를 처리해. Antigravity actor는 임시 수집기로 등록했어(`MissingCliCollector`, 항상 `CliMissing`을 돌려줌). 렌더러 화면은 v1과 같고, 새 settings를 읽도록 연결만 바꿨어. 이와 별도로, 원래부터 실패하던 renderer E2E(패널 두 열의 게이지 높이가 1px 어긋남)도 고쳤어.

## Assessment vs Reality

| Metric | Predicted (Plan) | Actual |
|---|---|---|
| Complexity | Large | Large |
| Confidence | 8/10 | 한 번에 통과. 구현 중 회귀 1건을 찾아서 고침 |
| Files Changed | ~26 | 34 |

## Tasks Completed

| # | Task | Status | Notes |
|---|---|---|---|
| 1 | `Provider::Antigravity` | done | |
| 2 | settings v7 + v6 마이그레이션 | done | |
| 3 | snapshots/history에 antigravity 칸 추가 | done | `#[serde(default)]` 사용, 디스크 스키마 버전은 그대로 |
| 4 | refresh·IPC를 provider 3개로 | done | |
| 5 | 임시 수집기 + 앱 조립 | done | `MissingCodexCollector`를 `MissingCliCollector(Provider)`로 일반화 |
| 6 | Rust 테스트 | done | 9개 추가 |
| 7 | TS 계약 | done | 계획과 다름(아래 1, 2) |
| 8 | TS 소비자 | done | 계획과 다름(아래 3, 4) |
| 9 | TS 테스트 + native E2E 스펙 | done | |
| + | 원래부터 실패하던 renderer E2E 수정 | done | 아래 Issues 참고 |

## Validation Results

| Level | Status | Notes |
|---|---|---|
| Static Analysis | Pass | svelte-check 0, eslint, prettier, `cargo fmt --check`, `clippy --all-targets -D warnings` |
| Unit Tests | Pass | Rust 169, vitest 382, 커버리지 기준(80%) 충족 |
| Build | Pass | `vite build` |
| Renderer E2E | Pass | 2개 스펙 파일 11개 테스트 전부 통과 |
| Native E2E | 실행 안 함 | `--features webdriver` 디버그 바이너리 빌드가 필요해. 스펙의 타입만 갱신함 |

## Deviations from Plan
1. **`ProviderSelection = readonly [Provider, ...Provider[]]` 타입 추가**: tsconfig에 `noUncheckedIndexedAccess`가 켜져 있어서 `selectedProviders[0]`의 타입이 `Provider | undefined`가 돼. 비어 있지 않은 튜플 타입으로 바꾸면 Rust `validate`가 보장하는 "최소 1개" 규칙이 TS 타입에도 표현돼.
2. **`withPrimary(selection, provider)` 헬퍼 추가**(`contracts/domain.ts`): 계획대로 `[p, ...rest]`로 구현하면 회귀가 생겨. 링이 하나인 상태(`[claude]`)에서 primary를 Codex로 바꾸면 `[codex, claude]`가 돼서 위성 링이 새로 켜져. 그래서 규칙을 바꿨어: 이미 선택된 provider는 맨 앞으로 옮기고, 선택 안 된 provider는 첫 번째 자리만 바꿔. 링 개수는 그대로 유지돼. 패널 버튼과 Settings가 이 헬퍼를 같이 써.
3. **`PanelProviderId` 타입 추가**(`panelModels.ts`): v1 패널은 claude/codex 열만 그려. `PANEL_ORDER`를 `as const`로 바꾸고, 패널 입력 타입을 이 두 개로 좁혔어.
4. **settings store의 `setPrimary` 메서드 삭제**: 테스트에서만 쓰이고 있었어.

## Issues Encountered
- **원래부터 실패하던 renderer E2E**: `renderer.spec.ts:245`(`gaugeTops` 95 vs 96). develop에서 돌려도 똑같이 실패해. 원인은 primary 열에만 붙는 `★`야. 이 글자가 폴백 폰트로 그려지면서 헤더 줄 높이가 1px 커지고, 그 아래 게이지가 함께 밀려. 수정: `ProviderColumn.svelte`의 `.primary-star`에 `line-height: 0`을 줬어. 수정 후 E2E 전부 통과.
- Git Bash PATH에 `pnpm`이 없어서 PowerShell에서 `corepack pnpm`으로 돌렸어.
- 다른 세션이 `.claude/PRPs/plans/phase3-host-resource-collector.plan.md`를 만들었어. 이번 작업과 상관없어서 건드리지 않았어.

## Files Changed
Rust 12개, TS/Svelte 21개, E2E 스펙 1개. 총 +670 / −210 정도.

## Tests Written

| Test File | Tests | Coverage |
|---|---|---|
| `src-tauri/src/store/tests.rs` | 9개 추가, 2개 재작성 | v6 single/double 마이그레이션, 선택 검증, 그룹 검증, idle 펫, snapshots 구형 파일 읽기/저장 후 재로드, history |
| `src-tauri/src/refresh/tests.rs` | 1개 확장 | actor 3개가 서로 독립적으로 동작 |
| `src/lib/state/domain.test.ts` | 4개 추가, 2개 삭제 | `withPrimary`, `PROVIDER_NAME` |
| `src/lib/components/SettingsPanel.test.ts` | 1개 추가, 1개 재작성 | Second ring, primary 교체 |
| `src/lib/api/gateway.test.ts` | 1개 확장 | v7 wire 왕복 |

## Known Limits (Phase 5에서 해소)
- 사용자가 파일을 직접 고쳐서 `selected_providers[0]`을 `antigravity`로 만들면, 패널에 그 provider의 열이 없어.
- 알림은 아직 "첫 번째 provider + secondary 토글" 방식이야. 선택되지 않은 provider를 걸러내지 않아. 임시 수집기는 알림 이벤트를 만들지 않으니까 Phase 1에는 영향이 없어.

## Next Steps
- [ ] `/code-review`
- [ ] `/prp-commit`, `/prp-pr` (base: `develop`)
- [ ] Phase 2: `lib.rs`의 `MissingCliCollector(Provider::Antigravity)` 한 줄을 실제 수집기로 바꾸고, `SIGN_IN_COMMAND.antigravity`에 넣을 실제 로그인 명령을 확인
