# CacheBite v2: 다중 provider + 호스트 리소스 리워크

## Problem Statement

AI 코딩 구독을 쓰는 개발자는 쓰는 provider가 1개든 3개든, 각 provider의 한도와 이 PC의 부하를 한 번 보고 알 수 있어야 한다. 지금 CacheBite v1은 Claude/Codex 2개를 주/부 링으로만 보여 준다. 그래서 Antigravity(Gemini) 한도는 따로 확인해야 하고, CPU/RAM/DISK를 보려면 작업 관리자를 열어야 한다.

## Evidence

- 제품 오너가 Antigravity를 쓰기 시작했지만, CacheBite가 지원하지 않는다(2026-12-03 인터뷰).
- 에이전트를 돌리는 동안 호스트 부하를 보려면 다른 앱을 열어야 한다(같은 인터뷰).
- Paseo는 두 기능(provider 사용량, host-monitor 플러그인)을 모두 제공하므로 수요가 있다는 신호다. 다만 Paseo는 에이전트 오케스트레이터이고, 항상 위에 떠 있는 위젯이 아니다.
- 그 밖에 외부 사용자의 근거는 없다. 가정이므로 v2 배포 후 이슈와 피드백으로 검증한다.

## Proposed Solution

CacheBite를 v2로 리워크한다. ① provider 모델을 Claude·Codex·Antigravity 3개로 일반화하고, 사용자가 1~3개를 순서대로 선택하게 한다. ② 선택한 개수(1/2/3)마다 전용 레이아웃을 둔다. 오버레이와 패널 모두 개수별 레이아웃을 따로 갖는다. ③ 호스트 CPU/RAM/DISK를 오버레이에서는 요약으로, 패널에서는 상세로 보여 준다. 기존의 Rust 수집기, refresh actor, IPC 경계는 그대로 재사용한다. 바뀌는 것은 도메인 모델, settings 스키마, 렌더러 전체다. 디자인은 PRD의 Phase로 넣는다. artifact Claude Design으로 먼저 설계한 뒤 구현한다.

## Key Hypothesis

선택한 provider 수에 맞춘 레이아웃과 호스트 리소스 요약을 오버레이에 넣으면, 패널이나 다른 앱을 열지 않고도 사용량과 부하를 확인할 수 있다.
맞았다는 판단 기준: 1/2/3개 각 구성에서 오버레이만 보고 선택한 모든 provider의 사용량과 CPU/RAM/DISK 값을 읽을 수 있다(디자인 리뷰 체크리스트와 E2E 렌더 검증).

## What We're NOT Building

**원칙: 제품 오너가 명시한 기능만 만든다.** 아래 목록에 없더라도, 이 문서의 Must에 없는 기능은 만들지 않는다.

- 네트워크 속도: 제품 오너가 제외했다.
- provider 4개 이상(Copilot, Cursor 등): 최대 3개로 고정한다.
- 토큰/비용 추정: 기존 프라이버시 계약(토큰 수로 할당량을 추정하지 않음)을 유지한다.
- 다중 계정: provider당 계정 1개만 지원한다.
- 소진 예측(pace): Must로 선택되지 않았다.
- 호스트 히스토리 그래프: Must로 선택되지 않았다(Decisions Log 참고).

## Success Metrics

| Metric | Target | How Measured |
|--------|--------|--------------|
| 오버레이만으로 확인 가능 | 1/2/3개 구성 모두에서 선택한 provider의 사용량과 CPU/RAM/DISK가 오버레이에 렌더됨 | 렌더러 E2E(`fixtureGateway` 변형별) |
| provider 독립성 | 수집기 하나가 실패해도 나머지 provider가 15분 주기를 유지함 | Rust actor 테스트 |
| 호스트 수치 정확도 | OS 기본 도구와 ±5%p 이내 | 3개 OS에서 수동 비교(native-smoke) |
| 품질 게이트 | 커버리지 ≥80%, CI 전체 통과 | `pnpm test:ci`, `cargo test` |

## Open Questions

- [ ] 여러 provider를 골랐을 때 펫 기분의 최종 기준. 임시로 "가장 빠듯한 provider"를 쓰고, 디자인 Phase에서 확정한다.
- [ ] v2 디자인에서 펫의 비중. 데스크톱 펫이라는 브랜드는 지키되 "펫에 얽매이는 앱"에서는 벗어난다. 디자인 Phase에서 정한다.
- [ ] Antigravity를 15분마다 자동 호출할 때 Google 쪽 제재 위험. Paseo는 수동 갱신만 쓴다. 모니터링 방법이 필요한지 정해야 한다.
- [ ] `agy`를 WSL에서만 설치한 사용자를 지원할지(Codex에는 `wsl.rs` 폴백이 있다). 명시되지 않았으므로 기본값은 미지원이다.
- [ ] 알림을 provider별로 보낼지, 가장 빠듯한 provider 하나만 보낼지.

---

## Users & Context

**Primary User**
- **Who**: Claude Code, Codex, Antigravity 중 1개 이상을 구독하는 개발자. 1개만 써도 대상이다.
- **Current behavior**: provider마다 CLI 명령이나 웹에서 사용량을 확인한다. 호스트 부하는 작업 관리자로 본다.
- **Trigger**: 긴 에이전트 작업을 시작하기 전이나 도중에, 한도와 PC 여유를 확인하고 싶을 때.
- **Success state**: 화면 구석의 펫 오버레이를 한 번 보면 끝난다.

**Job to Be Done**
에이전트로 코딩하는 중에, 내가 쓰는 provider의 남은 한도와 PC 부하를 한 번 보고 확인해서, 작업을 끊지 않고 다음 행동(계속, 전환, 대기)을 정하고 싶다.

**Non-Users**
- API key 과금 사용자: 구독 할당량이 없으므로 unavailable로 표시한다.
- 팀이나 조직 단위 사용량을 관리하는 관리자.
- 원격 서버의 리소스를 모니터링하려는 사용자: 이 컴퓨터만 대상이다.

---

## Solution Detail

### Core Capabilities (MoSCoW)

| Priority | Capability | Rationale |
|----------|------------|-----------|
| Must | Antigravity 수집기 (`agy usage --json`) | v2의 출발점 |
| Must | Antigravity 모델 그룹 선택: provider 선택 화면에서 그룹을 고르면 오버레이와 패널 모두 그 그룹을 표시 | 그룹 × (5h, weekly)를 기존 session/weekly 구조에 매핑 |
| Must | provider 1~3개 선택 + 순서 변경 | 주/부 구조를 대체 |
| Must | 개수(1/2/3)별 전용 레이아웃(오버레이, 패널) | 제품 오너 요구: "선택한 개수에 따라 디자인이 다 달라져야 함" |
| Must | 호스트 CPU/RAM/DISK: 오버레이 요약 + 패널 상세(디스크별 사용량) | 다른 앱을 열 필요를 없앰 |
| Must | 사용률/남은 비율 표시 전환 | Must로 선택됨 |
| Must | 디자인 계획(artifact Claude Design) → 구현 | 제품 오너 요구 |
| Won't | 네트워크 속도, provider 4개 이상, 토큰/비용, 다중 계정, pace, 히스토리 그래프 | 명시적 제외 / 범위 원칙 |

### MVP Scope

위 Must 전체가 v2의 MVP다. v2는 v1을 대체하는 출시이므로 Must를 나눠서 출시하지 않는다.

### User Flow

1. 업데이트 후 첫 실행: v6 settings를 v7으로 마이그레이션한다. `primary_provider`는 첫 번째 선택이 되고, `ring_mode=double`이었다면 secondary provider가 두 번째 선택이 된다.
2. 패널 → Settings: provider 체크(최대 3개), 드래그로 순서 변경, Antigravity는 모델 그룹 선택, 사용률/남은 비율 전환.
3. 오버레이: 선택한 개수에 맞는 레이아웃과 호스트 요약을 표시한다.
4. 펫을 더블클릭하면 패널이 열린다. 패널은 provider별 상세와 호스트 상세(디스크별)를 보여 준다.

---

## Technical Approach

**Feasibility**: MEDIUM. 수집 인프라는 재사용할 수 있다. 위험은 2-provider를 가정한 코드를 전면 교체하는 부분에 있다.

**Architecture Notes**
- `domain::Provider`에 `Antigravity`를 추가한다. 현재 `Provider::Codex` 참조가 32곳이고, 렌더러에는 `secondaryProvider`가 있다. 2개를 가정한 코드는 전부 "선택된 provider 목록"을 기준으로 바꾼다.
- Antigravity의 그룹 버킷(`5h`, `weekly`)은 기존 `ProviderUsageSnapshot.session/weekly`에 매핑한다. 선택한 그룹 하나만 snapshot이 된다. 그룹 목록은 settings 선택기용으로 따로 노출하며, 그룹 이름만 넘기고 계정 식별자는 넘기지 않는다(프라이버시 계약).
- `agy`의 epoch 0 reset은 "미사용"을 뜻하므로 `null`로 바꾼다. API key 로그인은 unavailable(no quota)로 처리한다. timeout은 18초, 출력 상한은 1 MiB(`MAX_RESPONSE_BYTES`)다. 둘 다 Paseo 구현과 같은 기준이다.
- 갱신: 기존 actor의 15분 주기와 수동 갱신을 사용한다. Antigravity 자동 조회는 `selected_providers`에 포함된 동안만 실행한다.
- settings v7: `selected_providers: Vec<Provider>`(1~3개, 순서 유지, 중복 금지), `antigravity_group: Option<String>`, `display_as: used|remaining`. `primary_provider`와 `ring_mode`는 제거하고 v6에서 마이그레이션한다.
- 호스트 리소스: 3개 OS를 지원해야 하므로 `sysinfo` crate를 새 의존성으로 추가한다. 의존성 사다리에서 OS별 API를 3벌 직접 쓰는 것보다 작은 선택이다. CPU/RAM은 2초, 디스크는 30초 주기로 샘플링한다(host-monitor 기준). 70%를 넘으면 경고, 90%를 넘으면 위험으로 표시한다.
- 새 IPC 명령(호스트 상태 조회)을 추가할 때는 `NativeCommand`, `command_allowed`, `apply_invoke_handler`의 두 분기, `AppGateway`, `fixtureGateway`를 모두 갱신한다(CLAUDE.md 규칙).
- CLAUDE.md의 불변식 "Ring mode is display-only", "Each ring carries its own orbiting mark…", "Pet selection is independent of the primary provider"는 v2 모델에 맞게 다시 쓴다.

**Technical Risks**

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| Antigravity 15분 자동 호출이 Google 정책과 충돌 | M | 실패하면 기존 backoff를 적용한다. Open Question에서 추적한다 |
| `agy /usage` JSON 형식 변경(공식 계약 없음) | M | 파서를 분리하고 실패는 `Parse` 클래스로 처리한다. 다른 provider에는 영향이 없다 |
| 2-provider 가정을 제거하다 생기는 회귀 | H | 도메인과 settings를 먼저 바꾸고 Rust/TS 테스트를 통과시킨 뒤 렌더러를 교체한다 |
| 3개 레이아웃이 오버레이 창 크기 안에 맞지 않음 | M | 디자인 Phase에서 창 크기 제약을 입력값으로 준다 |
| `sysinfo` 수치가 OS 도구와 다름(특히 macOS RAM) | M | native-smoke에서 수동으로 비교한다. 검증하지 못한 항목은 unavailable로 표시한다 |

---

## Implementation Phases

| # | Phase | Description | Status | Parallel | Depends | PRP Plan |
|---|-------|-------------|--------|----------|---------|----------|
| 1 | 도메인·settings 일반화 | `Provider::Antigravity`, settings v7 + v6 마이그레이션, 2-provider 가정 제거(Rust+TS 계약) | complete | with 3, 4 | - | `.claude/PRPs/plans/completed/phase1-domain-settings-generalization.plan.md` (report: `.claude/PRPs/reports/phase1-domain-settings-generalization-report.md`) |
| 2 | Antigravity 수집기 | `agy` 수집기, 그룹 목록, 15분 actor 등록, fixture | complete | with 3, 4 | 1 | `.claude/PRPs/plans/completed/phase2-antigravity-collector.plan.md` (report: `.claude/PRPs/reports/phase2-antigravity-collector-report.md`) |
| 3 | 호스트 리소스 수집기 | `sysinfo` 샘플러(2초/30초), 새 IPC 명령, fixture | complete | with 1, 2, 4 | - | `.claude/PRPs/plans/completed/phase3-host-resource-collector.plan.md` (report: `.claude/PRPs/reports/phase3-host-resource-collector-report.md`) |
| 4 | 디자인 계획 | artifact Claude Design: 1/2/3개 오버레이·패널 레이아웃, 호스트 요약/상세, Settings 선택기, 펫의 비중과 기분 기준 확정 | in-progress | with 1, 2, 3 | - | `.claude/PRPs/plans/phase4-v2-design-plan.plan.md` |
| 5 | 디자인 구현 | 렌더러 교체: 개수별 레이아웃, 호스트 UI, Settings(선택, 순서, 그룹, 사용률/남은 비율) | pending | - | 1, 2, 3, 4 | - |
| 6 | 계약·문서·E2E 마무리 | CLAUDE.md 불변식, `docs/architecture.md`, `docs/ui-contract.md`, 렌더러/네이티브 E2E 1/2/3 변형 | pending | - | 5 | - |

### Phase Details

**Phase 1: 도메인·settings 일반화**
- **Goal**: provider 수에 의존하지 않는 계약.
- **Scope**: `domain.rs` enum 확장, `store/settings.rs` v7 + 마이그레이션 테스트, `gateway.ts` DTO, `contracts/domain.ts`에서 `secondaryProvider` 제거.
- **Success signal**: v1~v6 파일이 v7으로 마이그레이션되고 기존 테스트가 녹색. `Provider::Codex` 하드코딩 분기 0개.

**Phase 2: Antigravity 수집기**
- **Goal**: Antigravity 사용량이 다른 provider와 같은 경로로 들어온다.
- **Scope**: `collectors/antigravity.rs`, 그룹 → session/weekly 매핑, API key 로그인 → unavailable, epoch 0 reset → null, actor 등록.
- **Success signal**: fixture 파서 테스트(정상, API key, 미설치, timeout, 형식 오류) 통과. 실기기에서 사용량 표시 확인.

**Phase 3: 호스트 리소스 수집기**
- **Goal**: CPU/RAM/DISK 값을 렌더러로 전달한다.
- **Scope**: `sysinfo` 샘플러, 디스크별 목록, IPC 명령과 allowlist, `fixtureGateway`.
- **Success signal**: 3개 OS native-smoke에서 값이 나오고, 지원하지 않는 항목은 unavailable로 표시된다.

**Phase 4: 디자인 계획**
- **Goal**: 구현 가능한 화면 명세.
- **Scope**: artifact Claude Design으로 오버레이 1/2/3, 패널 1/2/3, 호스트 요약/상세, Settings 화면을 설계한다. 입력 제약으로 오버레이 창 크기, 펫 패키지(`defaultSize` 128), 사용률/남은 비율 상태를 준다.
- **Success signal**: 제품 오너가 승인한 artifact. Open Questions의 펫 비중과 기분 기준이 확정된다.

**Phase 5: 디자인 구현**
- **Goal**: 승인된 디자인을 렌더러에 반영한다.
- **Scope**: `components/`의 v1 링 계열(`SplitUsageRing`, `SatelliteRing`, `orbitPath`) 교체, 개수별 레이아웃, 호스트 컴포넌트, Settings.
- **Success signal**: 렌더러 E2E 1/2/3 변형 통과, 커버리지 ≥80%.

**Phase 6: 계약·문서·E2E 마무리**
- **Goal**: v2의 불변식이 문서와 테스트에 반영된다.
- **Scope**: CLAUDE.md, docs, 네이티브 E2E.
- **Success signal**: `pnpm test:ci`, `cargo test`, native-smoke 전체 녹색.

### Parallelism Notes

Phase 1, 3, 4는 서로 의존하지 않아 동시에 진행할 수 있다. 호스트 수집기는 `Provider`와 무관하고, 디자인은 코드와 무관하다. Phase 2는 enum 확장(Phase 1)이 필요하다. Phase 5는 네 갈래(데이터 3개와 디자인)가 모두 끝나야 시작할 수 있다.

---

## Decisions Log

| Decision | Choice | Alternatives | Rationale |
|----------|--------|--------------|-----------|
| 최대 provider 수 | 3, 개수별 전용 디자인 | 지원하는 것 전부(가변) | 제품 오너 결정 |
| Antigravity 갱신 | 15분 + 수동 | 수동만(Paseo), 긴 주기 | 제품 오너 결정: 다른 provider와 같게. 위험은 Open Question에서 추적 |
| Antigravity 창 | 사용자가 모델 그룹 1개를 선택하고, 오버레이와 패널 모두 그 그룹을 표시 | 대표값만 / 전부 합침 | 제품 오너 결정. 기존 session/weekly 구조를 재사용할 수 있음 |
| 펫 기분 기준 | 가장 빠듯한 provider(임시) | 첫 번째 provider | 디자인 Phase에서 확정 |
| 호스트 표시 위치 | 오버레이 요약 + 패널 상세 | 패널만 / 오버레이만 | 제품 오너 결정 |
| 호스트 히스토리 | 제외 | 패널 3분 그래프 | 위치 질문에서는 "히스토리 포함" 옵션을 골랐지만, Must 질문에서는 히스토리를 고르지 않았고 "말한 것만 제작"을 지시함. 범위 원칙을 우선함 |
| 호스트 수집 방식 | `sysinfo` crate | OS별 API 직접(`windows-sys` 등) | 3개 OS 요구. 3벌 구현보다 작음 |
| 플랫폼 | Windows·macOS·Linux | Windows 우선 | 기존 정책 유지 |
| 디자인 진행 | PRD Phase 4로 편입 | PRD 밖에서 별도 진행 | 제품 오너 요청 |

---

## Research Summary

**Market Context**
- Paseo provider 사용량(`getpaseo/paseo` `packages/app/src/usage/`): 창 pin, 사용률/남은 비율 전환(`preferences.ts`), pace 예측(`pace.ts`), 카드 순서와 표시 여부, 70/90 기준 tone.
- Paseo Antigravity(`plugins/antigravity-provider/server/usage.ts`): `agy -p /usage --output-format json` → `groups[].buckets[]{id,name,window,remaining_fraction,reset_time,disabled}`. `refresh: "manual"`(Google이 polling 간격을 공개하지 않음). epoch 0 reset은 미사용, API key 로그인은 no quota.
- host-monitor(paseo-kit): CPU/RAM/DISK %와 미니 게이지, 70% 노랑/90% 빨강, 2초 샘플링(디스크는 30초), 약 3분 히스토리 팝오버. 네트워크 속도와 디스크 목록은 Linux에서만 제공.

**Technical Context**
- 수집기: `collectors/{claude,codex,broker,fallback,wsl}.rs`, 공통 `CollectorError` → `CollectionOutcome`(`collectors/mod.rs`).
- 갱신: provider별 actor, `poll_interval` 15분, `ttl` 30분, backoff 2초~5분(`refresh/actor.rs:143-147`).
- settings: schema v6, `primary_provider` + `ring_mode`(`store/settings.rs:41-62`). v1~v5 마이그레이션 체인이 있다.
- 렌더러의 2개 가정: `secondaryProvider`(`App.svelte`, `contracts/domain.ts`), `SatelliteRing`/`SplitUsageRing`/`orbitPath`.
- 의존성: `windows-sys`(`Win32_System_SystemInformation`)는 있고, `sysinfo`는 없다.
- 로컬 환경: `agy.exe`(`%LOCALAPPDATA%\agy\bin`), `~/.gemini/antigravity-cli`.

---

*Generated: 2026-12-03*
*Status: DRAFT - needs validation*
