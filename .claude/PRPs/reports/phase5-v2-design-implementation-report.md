# Implementation Report: Phase 5 — v2 디자인 구현

## Summary
v1 렌더러(링·위성 링·240×240 오버레이·tabby/corgi/momo)를 걷어 내고 디자인 artifact "CacheBite v2 UI"를 구현했다. 렌더러에는 Desktop style 3단계(Compact·Full·Minimal), 공용 팝오버(폭 340), Settings, 마스코트 Bite(클립 11종), 클립 선택·홈 존 규칙을 넣었다. 네이티브에는 settings v8, Bite 펫 패키지, 화면 안쪽으로 여는 배치 함수, 새 IPC 3개(`open_panel`·`fit_overlay`·`update_tray`), Minimal용 트레이, 팝오버 창 효과를 추가했다. 계획 질의에서 정한 D1–D4를 artifact에도 반영했다.

## Assessment vs Reality

| Metric | Predicted (Plan) | Actual |
|---|---|---|
| Complexity | XL | XL |
| Confidence | 6/10 | 계획대로 끝까지 진행. 실기기(네이티브) 확인은 남음 |
| Files Changed | 약 55 + 에셋 | 소스 약 70개(생성 30, 수정 25, 삭제 25), 에셋 생성 98·삭제 51 |

## Tasks Completed

| # | Task | Status | Notes |
|---|---|---|---|
| 0 | artifact에 D1–D3 반영 | [done] | Style-Compact·Style-Full·Style-Minimal·Motion-Minimal·Motion-Compact 문구 수정(버전 `1796281342-09aa`) |
| A1 | settings v8 | [done] | `desktop_style`·`appearance`·`bite_wander`, `display_as` 기본 `remaining`, v7 arm, 은퇴 펫 id → `bite` |
| A2 | 배치 순수 함수 | [done] | `place_toward_center`·`grow_toward_center`·`snap_to_corner`, `anchor_panel` 제거 |
| A3 | allowlist | [done] | overlay 전용 3개 추가, `ListPetPackages` 제거 |
| A4 | 팝오버 배치·열기·오버레이 맞춤 | [done] | `refresh/placement.rs` 신설(ipc.rs 800줄 상한) |
| A5 | 트레이 | [done] | `tray.rs`, Minimal에서만 표시, macOS title·Windows tooltip(D2), 새로고침 중 아이콘 회전 |
| A6 | lib.rs 조립 | [done] | 핸들러 두 분기, `PanelAnchor`, 오버레이 이동·DPI 변경 시 팝오버 재배치, `RETIRED_PETS` |
| A7 | 창 설정 | [done] | panel 340·`windowEffects`, overlay 262×52 |
| B1 | Bite 패키지 | [done] | 원본은 `docs/UI-plan/assets/pet/bite/`, 87프레임 + manifest, 트레이 아이콘 9장 |
| C1–C6 | 렌더러 모델 | [done] | `usageModel`·`hostModel`·`biteMotion`·`clipPlayer`, 클릭 판별 |
| D1–D9 | 컴포넌트·App | [done] | 새 컴포넌트 10개, App 재작성, v1 컴포넌트 25개 파일 삭제 |
| E1 | 렌더러 E2E | [done] | 스타일 3 × provider 1/2/3, 팝오버 5상태, Settings |
| E2 | 전체 게이트 | [done] | 아래 Validation |

## Validation Results

| Level | Status | Notes |
|---|---|---|
| Static Analysis | [done] Pass | svelte-check 0/0, eslint, prettier, `cargo fmt --check`, `cargo clippy --all-features --all-targets -D warnings` |
| Unit Tests | [done] Pass | 렌더러 287, 네이티브 202 |
| Coverage | [done] Pass | Stmts 94.86 / Branch 88.76 / Funcs 92.41 / Lines 94.86 (게이트 80) |
| Build | [done] Pass | `vite build` (`pnpm test:ci`에 포함) |
| Integration (renderer E2E) | [done] Pass | `pnpm test:e2e:renderer` 16/16, headless Chrome |
| Visual | [done] | dev 서버 fixture를 artboard와 나란히 비교(Compact 캡슐·카드, Full 1/3, Minimal, 팝오버 mixed·loading) |
| Native app (`pnpm tauri dev`) | 미실행 | 실기기 확인은 아래 Next Steps |

## 핵심 규칙 검증 (PRD 요구 5)
- 경계에서 벽 쪽 걷기: 10,000회 추첨 중 0회 (`biteMotion.test.ts`)
- 걷기 이동 거리: 항상 ≥ 8px (`MIN_WALK_PX`), 3개 스타일 × 무작위 1,000스텝에서 홈 존 이탈 0
- 중앙 가중치: 왼쪽 가장자리 근처에서 오른쪽 걷기가 왼쪽보다 3배 이상
- Placement artboard 5가지 위치, 공간 부족 시 clamp, 음수 좌표 모니터, 메뉴 막대 아래, 작업 영역보다 큰 팝오버의 높이 축소 (`window/tests.rs`)

## Deviations from Plan

| What | Why |
|---|---|
| `provider-refreshing` 이벤트와 `listenProviderRefreshing` 추가(계획에 없음) | 새로고침은 팝오버(panel 창)에서 시작해서 오버레이가 알 길이 없었다. 이대로면 PRD 요구 4의 "새로고침 중 nibble"과 Minimal 트레이 회전이 동작하지 않는다. 네이티브 `refresh_provider`가 이벤트를 방송한다 |
| 자동 펼침(D1)은 직전 값이 있어야 함 | 시작할 때 이미 80%를 넘은 한도까지 "교차"로 치면 앱을 켤 때마다 카드가 열린다. 시작 시에는 캡슐 색으로만 알리고, 실행 중 교차에서만 연다 |
| Bite 원본 시트는 `.webp`로 보관 | 받은 preview 파일에 WebP로 들어 있었다. 재인코딩하지 않고 원본 바이트를 그대로 보관한다 |
| 구 펫 원본 아트(`docs/UI-plan/assets/pet/{cat,corgi,momo}`)와 keying 함수는 그대로 둠 | 번들에서는 뺐다(D4). 소스 삭제는 이번 범위에 꼭 필요하지 않아 지우는 범위를 최소로 했다 |
| Compact의 Bite 칸을 84px로 고정 | 걸을 때마다 창 크기가 바뀌지 않도록 걷기 여유 32px을 항상 포함했다. 접힌 창은 artboard의 약 262px보다 32px 넓다(투명 영역) |
| Full 모서리 스냅 여백 8px | artifact에는 여백 값이 없어 Placement의 8px을 썼다 |
| Settings 다크 테마 값 | Settings artboard는 라이트만 있다. 다크는 팝오버 다크 토큰에서 유도했다 |
| 데이터가 없을 때 팝오버 제목 | artifact에 없는 경우다. 가짜 "Plenty left" 대신 첫 provider의 안내 문구를 제목으로 쓴다 |
| `scripts/build-pet-packages.py` manifest를 LF로 저장 | Windows의 `write_text`가 CRLF를 써서 prettier가 실패했다 |

## Issues Encountered
- **Fact-Forcing Gate 훅**: 새 파일·수정마다 첫 시도가 차단돼 사실 확인을 반복했다(28회). 기능 영향은 없다.
- **jest-dom 미등록**: 이 프로젝트 테스트 환경에는 jest-dom matcher가 없어 `getAttribute` 단언으로 바꿨다.
- **기존 Python 테스트 실패 4건(이번 변경과 무관)**: `tests/pet_background_cleanup_test.py`의 keying 테스트 3건은 로컬 Pillow에 `get_flattened_data`가 없어 실패하고, 원본 프레임 개수 `28`은 momo 추가 이후 이미 맞지 않았다. HEAD에서도 같은 결과임을 확인했다. 새로 추가·수정한 Bite 테스트 2건은 통과한다.

## Tests Written

| Test File | Tests | Coverage |
|---|---|---|
| `src/lib/state/usageModel.test.ts` | 18 | 행·상태·가장 빠듯한 한도·모든 표면 문구 |
| `src/lib/motion/biteMotion.test.ts` | 10 | 우선순위, 벽 쪽 제외, 중앙 가중치, 1,000스텝, D1 |
| `src/lib/motion/clipPlayer.test.ts` | 3 | loop/one-shot/정지 프레임 |
| `src/lib/state/hostModel.test.ts` | 3 | 수치·`—`·볼륨 GB |
| `src/App.test.ts` | 38 | 오버레이·시작/리스너·팝오버·Settings 통합 |
| `src/lib/api/gateway.test.ts` | +3 | v8 매핑, 새 명령, 새로고침 이벤트 |
| `src-tauri/src/window/tests.rs` | +11 | 배치·성장·스냅·allowlist |
| `src-tauri/src/store/tests.rs` | +4 | v7→v8, 기본값, 은퇴 펫, 라운드트립 |
| `src-tauri/src/refresh/placement.rs`, `tray.rs` | +4 | 앵커 변환, 입력 검증, 트레이 문자열·아이콘 |
| `tests/e2e/renderer.spec.ts` | 15 | 스타일 3 × 1/2/3, 팝오버 5상태, 줄바꿈, Settings |

## Next Steps
- [ ] `pnpm tauri dev`로 실기기 확인: 세 스타일, 네 모서리·중앙 배치, 보조 모니터(음수 좌표)·DPI 125/150%, Full 스냅, Windows 툴팁·macOS 메뉴 막대, 모션 줄이기
- [ ] macOS `windowEffects`에 `macOSPrivateApi`가 필요한지 확인(Risks)
- [ ] `/code-review`로 리뷰(작성자와 별도 패스)
- [ ] Phase 6: CLAUDE.md 불변식("Ring mode…", "Each ring carries…", "Pet selection…") 교체, 새 명령 3개·트레이·배치 규칙 문서화, `docs/ui-contract.md`·`docs/architecture.md`, 네이티브 E2E 1/2/3, `get_history` 존폐

## 후속 수정 (artifact 대조 리뷰, 2026-12-03)

원본 artifact와 대조해서 나온 세 가지 차이를 고쳤다. 하나는 같은 원인에서 추가로 찾았다.

| 항목 | 원본 | 수정 전 | 수정 |
|---|---|---|---|
| Compact 펼침 폭 | 52 + 2 + 300 = 354px | 386px (걷기 여유 32px 포함) | 펼치면 Bite 칸을 52px로 줄이고, 펼친 동안은 걷지 않는다. E2E에서 354px 실측 |
| Stale/offline 흐림 | Compact 숫자·Full 열 흐림 | Full은 stale만 흐림, 캡슐 숫자는 흐려지지 않음 | 캡슐 숫자는 가장 빠듯한 한도의 provider가 stale·offline이면 opacity 0.45, Full 열은 stale·offline 모두 0.45 |
| 첫 실행 | `Checking…` + Bite sleep | Bite가 idle로 시작 | 데이터가 없으면 클립 규칙이 `sleep`을 고른다(새로고침 nibble은 우선). 첫 실행에는 "napping" 문구 대신 `Checking…`을 유지하고, 포인터를 움직여도 깨지 않는다 |

검증: 렌더러 단위 테스트 291개 통과(커버리지 95.2 / 89.5 / 92.4 / 95.2), 렌더러 E2E 19/19, svelte-check 0/0, eslint·prettier(아래 두 파일 제외), build.

작업 폴더에 이번 작업과 무관한 미추적 스크립트 `.cachebite-native-qa.mjs`, `.cachebite-native-run.mjs`(17:23 생성)가 있다. 이 두 파일 때문에 로컬 `pnpm lint`가 실패한다. 미추적이라 CI에는 영향이 없다.

## 후속 수정 (실기기 QA, 2026-12-03)

실기기에서 통과한 항목: Windows 트레이(툴팁 `Codex weekly · 42% left`, 회전, 트레이·Bite 기준 팝오버, Full 전환 시 숨김), 보조 화면 125%·150%에서 팝오버 따라오기, Full 모서리 스냅.

| 문제 | 원인 | 수정 |
|---|---|---|
| 팝오버 표시 높이가 30~64 CSS px로 줄어듦(콘텐츠는 339px) | `.popover`가 `max-height: 100vh`인데 App이 그 요소를 재서 창 높이로 썼다. 창이 한 번 작아지면(숨김, DPI 변경 순간) 그 높이가 다시 측정되는 래칫 구조 | App이 높이 제한이 없는 `.content`를 재고, 스크롤은 창(`main.panel`)이 맡는다. 컴포넌트의 `max-height`는 뺐다. E2E: 200px 창에서도 콘텐츠 원래 높이(>500px)를 보고하는지 확인 |
| 150%에서 Compact 카드를 펼치면 Bite가 물리 48px 왼쪽으로 이동 | 펼침 폭을 354px로 맞추려고 Bite 칸을 84→52px로 줄였다. 네이티브는 창 가장자리를 고정하고 키워서, 창 안의 Bite 이동(32 CSS px = 48 물리 px)이 화면에 그대로 드러났다 | `grow_toward_center`를 `fit_keeping_anchor`로 교체. 창 크기가 바뀔 때 이전·새 Bite 위치 차이만큼 창을 옮겨 Bite의 화면 위치를 고정한다. 크기가 그대로인 이동(걷기)에는 보정하지 않는다. 테스트: 150% 펼침/접힘 왕복, 걷기 중 창 고정, 화면 안쪽 clamp |

검증: 네이티브 202, 렌더러 단위 291(커버리지 95.2 / 89.5 / 92.4 / 95.2), 렌더러 E2E 20/20, clippy·fmt·svelte-check·eslint·build 통과. 두 문제 모두 실기기 재확인이 필요하다.
