# Plan: Phase 4 — v2 디자인 계획 (Claude Design artifact)

## Summary
Claude Design artifact 하나로 v2 화면을 설계한다. 대상은 오버레이 1/2/3개 레이아웃, 패널 1/2/3개 레이아웃, 호스트 요약(오버레이)과 상세(패널), Settings(provider 선택·순서·Antigravity 그룹·사용률/남은 비율)다. 제품 오너 승인을 받고, PRD Open Question 중 펫 비중과 기분 기준을 확정한다. **코드는 바꾸지 않는다.** 산출물은 승인된 artifact와 PRD Decisions Log 갱신이다.

## User Story
CacheBite 제품 오너로서, provider 1~3개와 호스트 리소스를 한 번에 읽을 수 있는 v2 화면 명세를 원한다. 그래야 Phase 5가 디자인을 추측하지 않고 바로 구현할 수 있다.

## Problem → Solution
v1 화면은 큰 링 1개 + 위성 링 1개, 패널 2열 고정, 호스트 정보 없음 → 개수별 전용 레이아웃 + 호스트 표시. Phase 5가 그대로 옮길 수 있는 치수·상태·토큰을 담은 artifact.

## Metadata
- **Complexity**: Medium (코드 0, 디자인 프레임 약 14개 + 결정 4개)
- **Source PRD**: `.claude/PRPs/prds/cachebite-v2-multi-provider-host.prd.md`
- **PRD Phase**: 4 — 디자인 계획
- **Estimated Files**: artifact 1개 + PRD 수정
- **예상 소요**: 초안 1.5~2시간 + 리뷰 1~2라운드(라운드당 30분)

---

## UX Design

### Before (v1, 현재)
```
오버레이 240×240                패널 380×(가변)
┌──────────────┐               ┌────────────┬────────────┐
│  ◯ 큰 링      │  ○ 위성 링    │ Claude ★   │ Codex      │
│  (펫 128)     │  (선택 시)    │ 5h / 주간   │ 5h / 주간   │
└──────────────┘               └────────────┴────────────┘
호스트 정보 없음, 링 2개까지만, Antigravity 없음
```

### After (Phase 4가 정할 것)
```
오버레이: N=1 / N=2 / N=3 전용 레이아웃 + CPU·RAM·DISK 요약
패널:     N=1 / N=2 / N=3 전용 레이아웃 + 호스트 상세(볼륨별)
Settings: provider 체크(최대 3) + 드래그로 순서 변경 + Antigravity 그룹 + used/remaining
```

### Interaction Changes
| Touchpoint | Before | After | Notes |
|---|---|---|---|
| provider 고르기 | Primary + Second ring select | 체크(최대 3) + 순서 변경 | 순서 = 표시 순서, 첫 번째가 "주" provider |
| 호스트 부하 확인 | 작업 관리자 | 오버레이 요약, 패널 상세 | |
| 수치 표기 | 사용률만 | 사용률/남은 비율 전환 | `display_as` |
| Antigravity 그룹 | 없음 | Settings에서 고름 | 목록은 snapshot `groups` |

---

## Mandatory Reading

| Priority | File | Lines | Why |
|---|---|---|---|
| P0 | `docs/ui-contract.md` | 7-67, 132-160, 327-376, 465-477 | v1 상태 계약, 심각도 기준, 패널 규칙, 상수 |
| P0 | `src/lib/styles/tokens.css` | all | 라이트/다크 토큰. v2도 이 값을 출발점으로 쓴다 |
| P1 | `src/lib/components/orbitPath.ts` | 40-200 | 오버레이 기하 상수. 3개 레이아웃이 깨는 제약 |
| P1 | `src/lib/api/gateway.ts` | 118-136 | 호스트 지표 계약(Phase 3에서 확정) |
| P1 | `docs/UI-plan/CacheBite Pet UI.dc.html` | 훑어보기 | v1 디자인 원본. 톤과 형식을 이어 간다 |
| P2 | `docs/UI-plan/scraps/*.png` | 훑어보기 | v1 탐색 기록 |

## External Documentation
| Topic | Source | Key Takeaway |
|---|---|---|
| artifact 제작 | `mcp__claude-artifacts__guide` (`intent: "design"`) | 첫 호출은 반드시 이것. 안내하는 Design type으로 만든다(`create_from_type`) |
| 참고 제품 | PRD Research Summary (Paseo usage, host-monitor) | 카드 순서·표시 여부, 70/90 tone, 미니 게이지 |

---

## Design Inputs (디자인에 그대로 넣을 제약)

### 창과 치수
| 항목 | 현재 값 | 출처 | 디자인 자유도 |
|---|---|---|---|
| 오버레이 창 | 240×240, 투명, 프레임 없음, 크기 고정 | `tauri.conf.json` | 키울 수 있지만 근거가 필요하다. 키우면 화면 가장자리 clamp와 클릭 투과 영역이 같이 커진다 |
| 펫 크기 | `defaultSize` 128 (모든 번들 펫) | 펫 매니페스트 | 줄일 수 있다(펫 비중 결정과 연결) |
| 큰 링 반지름 | 바깥 45.25 (오버레이 100 단위 기준) | `orbitPath.ts` | v2에서 다시 정해도 된다 |
| 말풍선 폭 상한 | 152px | `App.svelte` `TOAST_OVERLAY_PX` | 오버레이 안에 들어가야 한다 |
| 패널 | 폭 380 고정, 높이는 콘텐츠를 따름(작업 영역 안) | ui-contract §5 | 폭 고정은 유지(창 위치 계산이 여기에 의존) |

### 데이터 (모든 프레임이 표현해야 하는 값)
- **provider별**: 5시간·주간 `used_percent`(0~100), `resets_at`, `plan_type`(있을 때만), freshness(Fresh/Stale), Antigravity는 선택 그룹 이름.
- **심각도(usage)**: ok <70 / warn 70~<90 / critical 90~<100 / exhausted ≥100 / unknown(데이터 없음).
- **시스템 상태**: active, loading, auth_required, unavailable(미설치 또는 `no_quota`), error, offline, stale.
- **호스트**: CPU·RAM·DISK 각각 `used_percent`와 level normal(≤70)/warning(>70)/danger(>90). 각 값이 `null`(지원 안 함)일 수 있다. 패널 전용 볼륨 목록은 `volume_number`, `total_bytes`, `available_bytes`, `used_percent`, level. ※ usage는 `≥70`, host는 `>70`이다. 경계값 차이를 시각에서 구분할 필요는 없다.
- **display_as**: `used`(사용률) / `remaining`(남은 비율 = 100 − used). 색(심각도)은 표기와 상관없이 사용률 기준이다.

### 토큰 (출발점)
- 심각도 색: ok `#22c55e`/`#4ade80`, warn `#f59e0b`/`#fbbf24`, critical `#f97316`/`#fb923c`, exhausted `#dc2626`/`#f87171`, unknown `#c3c8ce`/`#4b5563`, stale 불투명도 0.42.
- 서체: IBM Plex Sans / IBM Plex Mono. 간격 `--space-1..4` = 0.25/0.5/0.75/1rem.
- 라이트/다크 둘 다 만든다.

### 바꾸면 안 되는 계약 (CLAUDE.md 불변식)
- 패널은 명시적 제스처(✕, 펫 더블클릭, 단축키)로만 닫힌다. 외부 클릭으로 닫히지 않는다.
- 렌더러에 자격증명·계정 식별자·원본 응답을 표시하지 않는다(그룹 이름은 표시해도 된다).
- 미검증 플랫폼 기능은 `unavailable`로 표시한다. 호스트 값이 `null`이면 "—"를 보여 주고, 0%로 꾸며 표시하지 않는다.
- 펫 선택과 provider 선택은 서로 독립이다.

---

## Frames (artifact에 들어갈 화면)

| # | 화면 | 변형 | 필수 상태 |
|---|---|---|---|
| F1 | 오버레이 N=1 | 라이트/다크 | active 정상, warn+critical, 호스트 요약 포함 |
| F2 | 오버레이 N=2 | 라이트/다크 | 둘 다 active, 하나는 auth_required |
| F3 | 오버레이 N=3 | 라이트/다크 | 셋 다 active, 하나는 unavailable(no_quota), 하나는 stale |
| F4 | 오버레이 + 말풍선 | N=3 | 말풍선이 152px 안에 들어가는지 |
| F5 | 오버레이 호스트 요약 확대 | — | CPU/RAM/DISK normal·warning·danger·null |
| F6 | 패널 N=1 | 라이트 | 호스트 상세 포함 |
| F7 | 패널 N=2 | 라이트/다크 | |
| F8 | 패널 N=3 | 라이트/다크 | 380px 안에서 3개를 배치하는 방식(열/행/카드) |
| F9 | 패널 호스트 상세 | — | 볼륨 1개 / 4개, 값 없음 |
| F10 | 패널 로딩·오류 | N=2 | 스켈레톤, offline |
| F11 | Settings | 라이트 | provider 체크(최대 3, 4번째 비활성), 드래그 핸들, Antigravity 그룹 select, used/remaining 토글, 기존 항목 |
| F12 | Settings 엣지 | — | 선택 1개일 때 해제 불가, Antigravity 미선택 시 그룹 select 숨김 또는 비활성 |
| F13 | used ↔ remaining 비교 | N=2 | 같은 데이터를 두 표기로 |
| F14 | 상태 매트릭스 | — | 시스템 상태 7종 × 오버레이 배지 / 패널 안내 문구 |

각 프레임 옆에 **치수 주석**(px, 반지름, 간격, 글자 크기)을 단다. Phase 5는 이 숫자를 그대로 쓴다.

---

## Decisions to Close (리뷰에서 확정)

| # | 질문 | 추천 기본값 | 대안 |
|---|---|---|---|
| D1 | 펫 비중 | 펫은 유지하되 N에 따라 줄인다(N=1: 128 → N=3: 약 96) | 펫 고정 크기 + 링을 바깥 배치 / 펫을 아이콘 크기로 |
| D2 | 펫 기분 기준 | 선택된 provider 중 가장 빠듯한(심각도 최대) 것 | 첫 번째 provider |
| D3 | 오버레이에서 provider 구분 방식 | 링마다 provider 마크(v1 궤도 워커 유지) | 색 구분 / 라벨 |
| D4 | 알림 기준 | 선택된 provider별로 알림(`secondary_notification_enabled`는 "첫 번째 이외" 토글로 유지) | 가장 빠듯한 provider 하나만 |
| (참고) | Antigravity 그룹 변경 시 history | 이어 붙임(디자인에 영향 없음) | 그룹별 분리 |

리뷰는 `AskUserQuestion`으로 결정 하나에 질문 하나씩 묻는다. 옵션마다 해당 프레임 링크를 단다.

---

## Patterns to Mirror

### DESIGN_HANDOFF (v1 방식)
// SOURCE: `docs/UI-plan/CacheBite Pet UI.dc.html` (canvas 모드, IBM Plex, `#eceef1` 배경)
→ 같은 서체와 배경 톤을 쓴다. 프레임마다 실제 크기로 그린다(240×240, 380×N).

### TOKENS_SINGLE_SOURCE
// SOURCE: `docs/ui-contract.md:144-147`
"실제 사용처는 `src/lib/styles/tokens.css`의 `--sev-*`와 `--overlay-stale-dim` 변수를 단일 원본으로 삼는다."
→ 새 색이 필요하면 artifact에 **토큰 이름 + 라이트/다크 값**으로 적는다. hex 값만 덩그러니 쓰지 않는다.

### CONTRACT_STYLE
// SOURCE: `docs/ui-contract.md:327-376`
→ 규칙마다 "무엇을, 왜"를 한 줄로 적는다(예: "컬럼 순서 고정 — 누르는 순간 수치가 튀기 때문"). Phase 6의 ui-contract 재작성 때 그대로 옮긴다.

---

## Files to Change

| File | Action | Justification |
|---|---|---|
| Claude Design artifact "CacheBite v2 UI" | CREATE | 산출물 |
| `.claude/PRPs/prds/cachebite-v2-multi-provider-host.prd.md` | UPDATE | Phase 4 링크, Decisions Log에 D1~D4 추가, 닫힌 Open Questions 체크 |

## NOT Building
- 코드 변경(Phase 5).
- `docs/ui-contract.md` 재작성(Phase 6). artifact의 규칙 문장을 그때 옮긴다.
- 새 펫 아트, 상태별 GIF.
- 네트워크 속도, 히스토리 그래프, pace(PRD Won't).
- 애니메이션 상세 명세. 기존 궤도 워커를 유지할지만 결정한다(D3).

---

## Step-by-Step Tasks

### Task 1: 도구 준비
- **ACTION**: `mcp__claude-artifacts__guide`를 `intent: "design"`으로 호출한다. 안내하는 Design type이 있으면 `create_from_type`으로 "CacheBite v2 UI" artifact를 만든다(design system type이 있으면 그걸로 토큰을 연결한다).
- **GOTCHA**: 개인 artifact로 만든다. 공유 설정은 바꾸지 않는다(사용자가 결정).
- **VALIDATE**: artifact URL을 받았다.

### Task 2: 입력 패널 작성
- **ACTION**: artifact 첫 영역에 "Design Inputs" 섹션의 표(창 치수, 데이터, 토큰, 불변식)를 옮긴다.
- **VALIDATE**: 리뷰어가 코드를 열지 않고도 제약을 볼 수 있다.

### Task 3: 오버레이 F1~F5
- **ACTION**: 240×240 실제 크기로 그린다. 먼저 D1·D3의 추천 기본값으로 그리고, 대안 1개를 F3 옆에 축소판으로 나란히 둔다.
- **GOTCHA**: N=3에서 링 3개 + 호스트 요약 + 펫이 240 안에 들어가야 한다. 안 들어가면 창 크기를 키우는 안과 펫을 줄이는 안을 둘 다 그려서 D1 리뷰 때 비교한다.
- **GOTCHA**: 오버레이 전체가 클릭 투과 영역이 아니다. 펫과 링 영역만 드래그·더블클릭을 받는다. 호스트 요약을 펫과 분리된 곳에 두면 클릭 영역이 늘어난다는 점을 주석으로 남긴다.
- **VALIDATE**: 각 프레임에 치수 주석이 있다.

### Task 4: 패널 F6~F10
- **ACTION**: 폭 380 고정. N=3 배치를 결정한다(3열은 열당 약 115px라 게이지 라벨이 들어가는지 확인. 안 되면 행 스택 또는 카드).
- **GOTCHA**: v1 규칙 "연결된 provider만 열로 표시, 하나도 없으면 전부 표시"를 N개로 일반화한다. 순서는 사용자 선택 순서(v1의 고정 순서 규칙을 대체).
- **VALIDATE**: 호스트 상세가 볼륨 4개일 때 패널이 작업 영역을 넘지 않는다(예상 높이를 주석으로).

### Task 5: Settings F11~F12
- **ACTION**: 기존 항목(테마, 알림 2종, 펫, 말풍선, 로그인 시 시작, 단축키 안내, 업데이트) + 신규 항목(provider 체크·순서, Antigravity 그룹, used/remaining).
- **GOTCHA**: 드래그만으로 순서를 바꾸게 하면 키보드로 접근할 수 없다. 위/아래 버튼 같은 키보드 대안을 함께 그린다.
- **VALIDATE**: 선택 1개일 때 해제 불가 상태, 3개일 때 나머지 체크 비활성 상태가 그려져 있다.

### Task 6: F13~F14
- **ACTION**: used/remaining 비교, 상태 매트릭스(배지 + 패널 문구). `no_quota` 문구는 "Antigravity reports no subscription quota for this sign-in" 기준.
- **VALIDATE**: 시스템 상태 7종이 모두 있다.

### Task 7: 리뷰와 결정
- **ACTION**: artifact 링크를 주고 D1~D4를 `AskUserQuestion`으로 하나씩 묻는다. 피드백대로 고치고 최대 2라운드까지 돈다.
- **VALIDATE**: 제품 오너가 "승인"이라고 답했다.

### Task 8: PRD 갱신
- **ACTION**: Phase 4 행을 `complete`로 바꾸고 artifact URL을 단다. Decisions Log에 D1~D4(선택, 대안, 근거)를 추가한다. Open Questions에서 "펫 기분 기준"과 "펫 비중"을 체크하고, 알림을 정했으면 그것도 체크한다.
- **VALIDATE**: PRD에 남은 Open Question은 Google 정책 모니터링과 WSL `agy`뿐이다.

---

## Testing Strategy (디자인 리뷰 체크리스트)

| Check | Pass 기준 |
|---|---|
| PRD Key Hypothesis | N=1/2/3 오버레이 프레임에서 provider별 사용량과 CPU/RAM/DISK를 읽을 수 있다 |
| 크기 | 오버레이 프레임이 창 크기 안에 있다(키웠다면 새 값과 근거가 있다) |
| 상태 | 시스템 상태 7종 + stale + host null이 모두 그려져 있다 |
| 테마 | 라이트·다크 둘 다 있다 |
| 접근성 | 색만으로 상태를 구분하지 않는다(배지·문구 병행), 대비 4.5:1 이상(본문), 순서 변경에 키보드 대안이 있다 |
| 구현성 | 모든 프레임에 치수 주석이 있고 새 색은 토큰 이름이 있다 |

### Edge Cases Checklist
- [ ] provider 0개는 없다(최소 1개 강제) → Settings에서 마지막 하나는 해제할 수 없다
- [ ] 같은 provider를 두 번 고를 수 없다
- [ ] 3개 모두 unavailable
- [ ] 호스트 3값 모두 null(지원 안 하는 플랫폼)
- [ ] 긴 그룹 이름(64자) 말줄임
- [ ] 리셋 시각 없음(epoch 0 → "Not used yet" 등)

---

## Validation Commands
코드 변경이 없어서 해당 없음. Phase 5 계획을 세울 때 artifact를 `read_artifact`로 읽어서 치수를 가져간다.

### Manual Validation
- [ ] artifact가 열린다(URL)
- [ ] 리뷰 체크리스트 전부 Pass
- [ ] 제품 오너 승인

---

## Acceptance Criteria
- [ ] 프레임 F1~F14 완료
- [ ] D1~D4 확정, PRD에 기록
- [ ] 제품 오너 승인

## Completion Checklist
- [ ] 수치가 아닌 표현(예: "적당히 작게")을 쓰지 않았다
- [ ] 불변식 4개를 어기는 화면이 없다
- [ ] PRD Won't 항목이 들어가지 않았다

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| N=3 + 호스트 요약이 240×240에 안 들어감 | H | H | Task 3에서 "창 키우기"와 "펫 줄이기" 두 안을 같이 그려서 D1에서 결정 |
| 380px 패널에 3열이 안 들어감 | M | M | 행 스택이나 카드 배치를 대안으로 |
| 리뷰가 길어져 Phase 5가 밀림 | M | M | 라운드 최대 2회, 결정은 질문 하나에 옵션 2~4개 |
| 디자인이 구현 비용을 무시함(복잡한 애니메이션 등) | M | M | 프레임마다 "구현 메모" 한 줄. 기존 컴포넌트(`SplitUsageRing`, `UsageGauge`)를 재사용할 수 있는지 표시 |

## Notes
- Phase 2(Antigravity)와 Phase 3(호스트)의 데이터 계약은 이미 정해졌다. 디자인이 새 데이터 필드를 요구하면 Phase 5 범위로 넘기지 말고 리뷰 단계에서 따로 표시한다.
- v1 디자인 원본(`docs/UI-plan/`)은 소스 전용이다. v2 artifact도 레포에 넣지 않고 PRD에서 링크만 건다.
