# Plan: Phase 5 — v2 디자인 구현

## Summary
v1 렌더러(링, 위성 링, 240×240 오버레이, tabby/corgi/momo)를 걷어 내고 디자인 artifact "CacheBite v2 UI"를 그대로 구현한다. 구성은 Desktop style 3단계(Minimal·Compact·Full), 공용 팝오버(폭 340), Settings, 마스코트 Bite(클립 11종), 클립 선택·홈 존 규칙, 위치 기반 배치다. 네이티브 쪽에서는 settings v8, Bite 펫 패키지, 배치 함수 일반화, 새 IPC 3개(`open_panel`, `fit_overlay`, `update_tray`), 트레이, 창 효과를 추가한다.

## User Story
As a 구독 provider를 1~3개 쓰는 개발자, I want 바탕화면의 Bite와 작은 캡슐(또는 위젯·빛)만 보고 가장 빠듯한 한도와 PC 부하를 알고, 필요할 때 팝오버로 상세를 보기를, so that 작업을 끊지 않고 계속·전환·대기를 정할 수 있다.

## Problem → Solution
v1: provider 2개를 주/부 링으로만 보여 주는 고정 240×240 오버레이와 380폭 패널 → v2: 스타일 3단계 × provider 1/2/3개 레이아웃과 호스트 요약/상세. Bite는 홈 존 안에서만 움직이고, 팝업은 화면 안쪽으로만 열린다.

## Metadata
- **Complexity**: XL (네이티브 + 렌더러 전면 교체). 아래 마일스톤 0, A–E로 나누고, 각 마일스톤이 끝날 때마다 테스트를 녹색으로 만든다.
- **Source PRD**: `.claude/PRPs/prds/cachebite-v2-multi-provider-host.prd.md`
- **PRD Phase**: Phase 5 — 디자인 구현
- **Estimated Files**: 약 55개(생성 22, 수정 18, 삭제 약 15, 에셋 별도)

> **⚠️ 구현 기준**: artifact(https://claude.ai/artifact/FvHUSornvQ7TuJ9j3CqnsD, slug `FvHUSornvQ7TuJ9j3CqnsD`, 읽은 버전 `1796279664-79d2`)가 단일 원본이다. 이 문서의 수치와 문구는 artboard 코드에서 옮긴 것이고, 이 문서와 artifact가 다르면 artifact를 따른다. 아래 "제품 오너 결정(2026-12-03)"은 artifact 안의 충돌을 정리한 것이며, Task 0에서 artifact에도 반영한다.

---

## 제품 오너 결정 (2026-12-03, 계획 단계 질의)

| # | 충돌 | 결정 |
|---|---|---|
| D1 | Compact 카드 자동 펼침: Style-Compact 캡션은 "≥80%", States/Motion은 "≥90%면 6초" | **둘 다**. 가장 빠듯한 한도가 80%를 넘어설 때 6초, 90%를 넘어설 때 다시 6초 연다(상향 교차마다 1회). |
| D2 | Minimal Windows 트레이의 "42%" 글자(Windows 트레이는 글자를 표시할 수 없음) | **툴팁에 숫자**. 아이콘은 Bite 16px, 툴팁은 `"{name} {window} · {n}% left|used"`. macOS는 메뉴 막대 title에 `"19%"`. |
| D3 | Full 더블클릭(숨김 vs 팝오버 닫기), Minimal 클릭(트레이 vs Bite 기준) | **Popover·Placement 기준**. 모든 스타일에서 Bite 더블클릭은 팝오버 열기/닫기다. 위젯 숨김은 단축키로 한다. Minimal에서 Bite를 클릭하면 Bite에 붙여, 트레이를 클릭하면 트레이 아이콘에 붙여 팝오버를 연다. |
| D4 | 기존 펫 | **은퇴**. tabby/corgi/momo를 번들에서 빼고 `RETIRED_PETS`에 올린다. `selected_pet_id`는 `bite`로 고정하고, 펫 선택기 UI와 `list_pet_packages`를 제거한다. |

## 계획 단계에서 정한 기본값 (질의 없이 결정, 근거 포함)

| 항목 | 결정 | 근거 |
|---|---|---|
| Settings v8 필드 | `desktop_style`(minimal/compact/full, 기본 compact), `appearance`(auto/light/dark, 기본 auto), `bite_wander`(기본 true) 추가. `display_as` 기본값을 `remaining`으로 변경 | Settings artboard에 해당 행이 있다(100% 규칙). PRD 요구 8 "기본은 남은 비율" |
| v7→v8 마이그레이션 | v7 값 유지 + 새 필드 기본값, `selected_pet_id`→`bite` | v7은 미출시 브랜치지만 마이그레이션 체인 규칙을 따른다 |
| v6 이하 → v8 | 기존 arm이 새 필드 기본값을 채워 바로 v8을 만든다. `display_as`는 `remaining` | v6 이하에는 이 선택지가 없었다 |
| 서체 | `@fontsource/inter`(400/500/600/700)로 교체하고 IBM Plex 2개 제거 | CSP가 Google Fonts를 막는다(`style-src 'self' 'unsafe-inline'`). 기존 `@fontsource` 패턴과 같다 |
| one-shot 클립 | `click`·`happy`·`nibble`은 1회 재생 후 이전 루프로 돌아간다(스프라이트 manifest의 `loop:false`) | 펫 manifest 스키마는 바꾸지 않고 렌더러 상수로 둔다. Rust `Animation`이 `deny_unknown_fields`라서 필드를 추가하면 Rust도 바꿔야 한다 |
| 모션 줄이기 정지 프레임 | 클립 프레임 목록의 index: `click`=2, `happy`=5, `nibble`=12, 나머지 0 | Bite 원본 preview의 `posters` |
| 걷기 속도 | 65 px/s (0.065 px/ms) | Bite 원본 preview |
| warn 중 "가끔 sit" | warn 상태에서 다음 클립을 고를 때 sit 15%, 나머지 warn | artifact의 sit 가중치(15%)를 그대로 쓴다 |
| 5분 무입력 | Bite·오버레이 위의 포인터 입력 기준 | 전역 입력 훅은 범위 밖이다. 코드에 `// ponytail:` 주석으로 한계를 적는다 |
| 동률 처리 | 한 provider 안에서 5-hour와 weekly가 같으면 weekly, provider끼리 같으면 먼저 선택한 provider | Popover/Shelf의 `w >= s ? 'weekly'` 규칙에 맞춘다 |
| 단축키 표기 | Windows/Linux `Ctrl Shift H`, macOS `Cmd Shift H` | artifact는 Windows 화면이다. 실제 키와 다르게 표기하면 버그이므로 기존 `hideShowHotkeyLabel`을 재사용하고 구분자만 공백으로 바꾼다 |
| 창 효과 | 팝오버(panel) 창에만 네이티브 블러(`windowEffects`), 오버레이는 CSS 반투명 | 오버레이 창에는 유리 밖 영역(Bite, 빈 공간)이 있어 창 전체에 블러를 걸 수 없다. PRD의 "지원하지 않으면 반투명 단색" 범위 |

---

## UX Design

### Before
```
┌──────────240×240──────────┐   패널 380폭
│      ╭──ring──╮  ◯위성     │   ┌──────────────┐
│      │  펫   │             │   │ Claude│Codex │
│      ╰───────╯             │   │ 링·게이지     │
└────────────────────────────┘   └──────────────┘
```

### After (Compact, 기본)
```
평소(약 262×52)                    호버·클릭·80%/90% 교차(약 354×230–330)
[Bite]╭ 19%  Claude · weekly ●●●╮   [Bite]╭ Claude weekly is getting low ─╮
      ╰ left · resets in 2d 4h  ╯         │ ● Claude  5-hour ▬▬▬ 36%       │
                                          │           Weekly ▬▬  19%       │
더블클릭 → 공용 팝오버(340폭)              │ CPU 24% │ RAM 77% │ Disk 94%   │
                                          ╰────────────────────────────────╯
Full: 220/240/360폭 유리 위젯 + 윗변의 Bite    Minimal: Bite 76px + 빛(240) + 배지, 숫자는 트레이/메뉴 막대
```

### Interaction Changes
| Touchpoint | Before | After | Notes |
|---|---|---|---|
| Bite 클릭 | 없음 | `click` 클립을 바로 재생. Compact는 카드 고정(pin), Full·Minimal은 팝오버 열기(이미 열려 있으면 그대로) | D3 |
| Bite 더블클릭 | 패널 토글 | 팝오버 토글(모든 스타일) | D3 |
| Bite 드래그 | 창 이동 | 창 이동 + `drag` 클립 + lifted 표현. Full은 놓을 때 모서리 24px 안이면 모서리에 붙고, Minimal은 놓은 곳이 새 홈이 된다 | Style-Full, Motion-Minimal |
| Compact 호버 | 없음 | 카드가 펼쳐지고, 포인터가 떠나고 6초 뒤 접힌다 | Style-Compact 캡션 |
| 우클릭 | 펫 메뉴 | 그대로 | v1 유지 |
| 트레이 | 없음 | Minimal에서만 표시. 클릭하면 트레이 기준으로 팝오버 | D2, D3 |
| 팝오버 닫기 | ✕·더블클릭·단축키 | 동일 | invariant 유지 |
| Settings | 패널 아래 섹션 | 팝오버 안의 별도 화면(‹ Back) | Settings artboard |

---

## Mandatory Reading

| Priority | File | Lines | Why |
|---|---|---|---|
| P0 | artifact `project/Island.dc.html` | 전체 | Compact 캡슐·카드 마크업과 `renderVals` 로직(문구·색·상태) |
| P0 | artifact `project/Shelf.dc.html` | 전체 | Full 위젯(1개: 큰 숫자 + 가로 바, 2/3개: 세로 캡슐 16×72) |
| P0 | artifact `project/Ambient.dc.html` | 전체 | Minimal의 빛·배지·홈 존 계산(`zone = 240 - 24 - 76`) |
| P0 | artifact `project/Popover.dc.html` | 전체 | 공용 팝오버, 디스크 목록, 스켈레톤 |
| P0 | artifact `project/Settings.dc.html` | 전체 | Settings 행·스위치·세그먼트 CSS |
| P0 | artifact `project/States.dc.html` | 전체 | 클립 선택 규칙, 상태 매트릭스, 모션 줄이기, "색만으로 말하지 않음" |
| P0 | artifact `project/Placement.dc.html` | 전체 | 배치 규칙 7개 |
| P0 | artifact `project/Motion-{Compact,Full,Minimal}.dc.html` | `tiles` | 클립별 스타일 반응 문구 |
| P0 | `src-tauri/src/window/mod.rs` | 85-120, 454-495 | `command_allowed`, `nearest_display`, `anchor_panel`, `clamp_to_rect` |
| P0 | `src-tauri/src/refresh/ipc.rs` | 24-34, 567-665 | 패널 배치·크기, `usable_area` |
| P0 | `src-tauri/src/store/settings.rs` | 1-176, 210-429 | v7 구조, 마이그레이션 체인, `validate` |
| P0 | `src/lib/api/gateway.ts` | 전체 | 계약과 `SettingsWire` 매핑 |
| P1 | `src-tauri/src/lib.rs` | 15-60, 454-520, 600-630 | `apply_invoke_handler` 두 분기, `RETIRED_PETS`, 펫 설치, 오버레이 위치 복원 |
| P1 | `src-tauri/src/store/pets.rs` | 30-60 | `PetManifest`/`Animation` 스키마(`deny_unknown_fields`) |
| P1 | `src/lib/state/engine.ts` | 15-146 | `SystemState`, `derivePetUiState`, `resetWindows`, `DomainEvent` |
| P1 | `src/lib/stores/providers.ts` | 15-60 | `refreshing` 플래그 |
| P1 | `src/lib/components/systemGuidance.ts` | 전체 | 로그인 명령 문구(`claude login`, `codex login`, `agy`) |
| P1 | `src/lib/api/fixtureGateway.ts` | 전체 | 쿼리 파라미터 변형 패턴 |
| P1 | `src/lib/interaction/petPointer.ts` | 전체 | 드래그 임계값 4px, 버튼 해제 래치 |
| P2 | `scripts/build-pet-packages.py` | 전체 | 펫 패키지 생성 패턴(PIL) |
| P2 | `tests/e2e/renderer.spec.ts` | 전체 | 렌더러 E2E 구조 |
| P2 | `C:\Users\user\Downloads\CacheBite-Bite-preview.html` | `const sprite` | 스프라이트 manifest(아래에 수록) |

## External Documentation

| Topic | Source | Key Takeaway |
|---|---|---|
| Tauri 2 tray | `tauri::tray::TrayIconBuilder`, Cargo feature `tray-icon` | `set_title`은 macOS에서만 동작하고 Windows는 `set_tooltip`을 쓴다. `TrayIconEvent::Click { rect, .. }`로 아이콘 위치를 받는다 |
| Tauri 2 window effects | `tauri.conf.json` `windows[].windowEffects { effects, radius, state }` | Windows는 `acrylic`(Win10/11), macOS는 `popover` + `radius`. Linux는 지원하지 않으므로 CSS 반투명이 남는다 |
| Fontsource Inter | `@fontsource/inter/{400,500,600,700}.css` | 로컬 woff2라 CSP `default-src 'self'`로 로드된다. 라이선스는 OFL이므로 라이선스 인벤토리에 추가한다 |

KEY_INSIGHT: 투명 창 안의 CSS `backdrop-filter`는 바탕화면을 흐리게 하지 못한다(웹뷰 안의 내용만 흐린다).
APPLIES_TO: 유리 재질.
GOTCHA: 네이티브 블러는 팝오버에만 적용된다. 오버레이에서는 CSS rgba 값이 곧 디자인 값이다.

---

## 디자인 값 (artifact에서 옮김 — 구현할 때 이 값을 그대로 쓴다)

### 색 토큰 (`src/lib/styles/tokens.css`에 light/dark 두 벌)
```
                     light                          dark
label                #1d1d1f                        #f5f5f7
secondary            #6e6e73                        #a1a1a6
hair                 rgb(60 60 67 / 22%)            rgb(255 255 255 / 14%)
track                rgb(120 120 128 / 18%)         rgb(120 120 128 / 32%)
sev ok/warn/crit     #34c759 #ff9500 #ff3b30        #30d158 #ff9f0a #ff453a
strong ok/warn/crit  #1d1d1f #c25e00 #d70015        #f5f5f7 #ff9f0a #ff453a
tile (팝오버)         rgb(255 255 255 / 72%)         rgb(255 255 255 / 7%)
chip                 rgb(0 0 0 / 6%)                rgb(255 255 255 / 10%)
no-data dot          #c7c7cc                        #636366
provider dot         Claude #d97757 · Codex #5e5ce6 · Antigravity #30b0c7
link/accent          #0066cc
```
유리:
```
.glass-l{background:rgb(255 255 255 / 62%);backdrop-filter:blur(30px) saturate(180%);border:0.5px solid rgb(255 255 255 / 75%);box-shadow:0 10px 36px rgb(0 0 0 / 12%), inset 0 1px 0 rgb(255 255 255 / 60%)}
.glass-d{background:rgb(40 40 44 / 58%);backdrop-filter:blur(30px) saturate(170%);border:0.5px solid rgb(255 255 255 / 14%);box-shadow:0 12px 40px rgb(0 0 0 / 40%), inset 0 1px 0 rgb(255 255 255 / 8%)}
.pop-l{background:rgb(246 246 248 / 72%);backdrop-filter:blur(34px) saturate(180%);border:0.5px solid rgb(255 255 255 / 80%);box-shadow:0 18px 50px rgb(0 0 0 / 16%)}
.pop-d{background:rgb(36 36 40 / 70%);backdrop-filter:blur(34px) saturate(170%);border:0.5px solid rgb(255 255 255 / 14%);box-shadow:0 18px 50px rgb(0 0 0 / 45%)}
Settings 화면의 .pop 배경만 rgb(246 246 248 / 76%)
```
(`-webkit-backdrop-filter`도 같은 값으로 함께 쓴다.)

전역: `body{word-break:keep-all}` `h1,h2,h3,strong{text-wrap-style:balance}` `p,li,span,small,code{text-wrap-style:pretty}` `.num{font-variant-numeric:tabular-nums}`, 서체 `Inter, system-ui, sans-serif`.

### 심각도 규칙
- provider: `lvl(u) = u >= 90 ? critical : u >= 70 ? warn : ok` (u = 사용률)
- host: `v > 90 ? danger : v > 70 ? warn : ok` (엄격 부등호). 렌더러는 Rust가 준 `level`(normal/warning/danger)을 그대로 쓴다. Phase 3이 같은 기준으로 구현했으므로 Task C3에서 테스트로 고정한다.
- 표시값: `shown(u) = displayAs === 'remaining' ? 100 - u : u`. 색은 항상 사용률 기준이다.
- 펫 기분: 데이터가 있는 선택 provider의 5-hour·weekly 중 최댓값. 데이터가 없으면 sleep, ≥90 critical, ≥70 warn, 그 외 idle.

### 문구 (영문 그대로, 번역하지 않는다)
| 위치 | 조건 | 문구 |
|---|---|---|
| 캡슐 제목/부제 | 기본 | `{name} · {5-hour|weekly}` / `{left|used} · resets in {reset}` |
| | refreshing | `Refreshing…` / `Reading {n} providers` (숫자 자리에 18px 스피너) |
| | reset(4초) | 값 `100%`(녹색) · `{name} 5-hour reset` / `full again · just now` (창 이름은 실제로 리셋된 창) |
| | resting(sleep) | `All limits fine` / `Bite is napping`, 전체 opacity 0.72 |
| | 첫 실행 | `Checking…` (States 표) |
| 캡슐 aria | | `Tightest limit: {name} {window}, {n} percent {left|used}` |
| 카드 제목 | ≥90 / ≥70 / 그 외 | `{name} {window} is almost out` / `{name} {window} is getting low` / `Plenty left` |
| 카드 부제 | | `{n} provider(s) · updated {age} ago` |
| 카드 노트 | no_quota / auth / offline | `No subscription quota for this sign-in` / `Sign in needed` / `Offline` |
| 카드 stale meta | | `stale · {age}` (opacity 0.45) |
| Full 노트 | no_quota / auth | `No quota for this sign-in` / `Sign in to {name}` |
| Full 배너 | refreshing / reset / resting | `Refreshing…` / `{name} 5-hour reset · full again`(녹색) / `Bite is napping · all limits fine` |
| Full 푸터 | 3개일 때만 | `updated {age} ago` |
| Full 큰 숫자 라벨 | 1개 | `{weekly|5-hour} {left|used}` |
| 팝오버 제목 | loading / offline / ≥90 / ≥70 / 그 외 / 100% | `Checking your limits…` / `You’re offline` / `{name} {window} is almost out` / `{name} {window} is low` / `Plenty left everywhere` / `Limit reached · resets in {time}` |
| 팝오버 부제 | loading / offline / 기본 | `This takes a few seconds` / `Showing the last values · {age} ago` / `Updated {age} ago` |
| 팝오버 타일 | auth | `Sign in to the {CLI} CLI` + `<code>{command}</code>` (systemGuidance의 `SIGN_IN_COMMAND`) |
| | no_quota | `No subscription quota on this sign-in. Use a Google account to see limits.` |
| | stale / offline 부가줄 | `Stale · {age}` / `Offline` (opacity 0.55) |
| | 미터 | `{label}` 옆에 `{n}% left|used`, 아래 `resets in {r}` |
| 호스트 | 값 없음 | % 대신 `—`, 팝오버는 `Not available on this computer` |
| 디스크 | | 제목 `Disks`, 행 `Volume {n}` · `{used} / {total} GB` (GB = 10^9, 정수) |
| 팝오버 버튼 | | `Refresh now` · `Settings` |
| 심각도 단어 | | 70% 이상이면 색과 함께 단어(`low`, `almost out`, `limit reached`)를 보인다. 색만으로 말하지 않는다 |

### 치수
- **Compact**: Bite 52px. 캡슐 높이 44, radius 22, padding `0 14px 0 12px`, gap 10. 값 20px/700/-0.02em, 제목 12px/600, 부제 11px. 점 8px(구분선 0.5px hair, padding-left 8). Bite와 캡슐 사이 gap 2px(걷는 중 34px, 자취 `· · ·` 12px letter-spacing 2px, `top:22px; {side}:-30px`). 카드 폭 300, radius 24, padding 18, gap 14, 제목 15px/600. 행 미터 grid `46px 1fr 40px` gap 8, 바 높이 6 radius 3. 호스트 3열 gap 10, 바 높이 4. lifted: `translateY(-10px)` + `drop-shadow(0 14px 18px rgb(0 0 0 / 22%))`.
- **Full**: 폭 `[220, 240, 360][n-1]`, `padding-top: 44px`, Bite 60px `top:0; right|left:16px`. 섹션 radius 24, padding `16px 16px 12px`, gap 12. 1개: 이름 행 13px/600, 큰 숫자 34px/700/-0.03em, 바 grid `48px 1fr 36px`. 2/3개: 열 grid, 세로 캡슐 16×72 radius 8, 값 12px/600, 라벨 9px(`5H`, `WK`), 노트 칸 높이 104. 푸터 11px, 호스트 `CPU <strong>24%</strong>`. resting opacity 0.78, lifted `translateY(-10px)` + `drop-shadow(0 16px 20px rgb(0 0 0 / 30%))`. 화면 모서리 24px 안에 놓으면 붙는다.
- **Minimal**: 240×120. 빛 `bottom:0; height:36px; border-radius:50%`, 그라디언트 알파(ok 38%, warn 48%, critical 50%, reset 60%/72%, none은 transparent, RGB는 sev light 값). Bite 76px `bottom:6px`, `left = 12 + (pos+1)/2 × 140`. 배지 `left: biteLeft+58; top:4px`, padding `2px 7px`, radius 10, 11px/700. 배지 색은 warn `#c25e00`, critical `#d70015`, reset/ok `#248a3d`. 배지는 한도가 70% 이상일 때만 보이고 내용은 `{n}%`(표시 기준값), 리셋 직후에는 `Reset`. lifted `translateY(-14px)`, 빛 opacity 0.35. sleep이면 빛 없음, stale이면 빛을 흐리게.
- **팝오버**: 폭 340, radius 24, padding 14, gap 10. 헤더 Bite 36px, 제목 14px strong, 부제 12px, 닫기 버튼 32×32 radius 16 chip. provider 타일 radius 16, padding `12px 14px`, grid `104px 1fr`, 큰 숫자 24px/700. 호스트 타일 3열(값 18px/700, 바 4px), 디스크 타일 grid `64px 1fr 96px`. 버튼 높이 36 radius 12, 13px/600. 스켈레톤: 타일 안에 12px 높이·40% 폭 막대 + 6px 막대 2개.
- **Settings**: `‹ Back`(#0066cc 14px) + 제목 15px. 섹션 캡션 11px/600 uppercase letter-spacing .04em. 그룹 radius 14, 배경 rgb(255 255 255/78%). 행 min-height 44, padding `0 14px`, 구분선 0.5px rgb(60 60 67/18%). 스위치 42×26(on #34c759, off rgb(120 120 128/22%), disabled opacity .45). 세그먼트 radius 9 padding 2, 항목 12px, 선택 항목 흰 배경. 스타일 카드 3개(84×56 미리보기, 선택 테두리 2px #0066cc). 섹션 순서와 문구는 Settings artboard 그대로:
  - Desktop style — foot `Compact shows the tightest limit and opens on hover.`
  - Providers — foot `Up to three. Drag to reorder (or Option + ↑ ↓). The first one is the main limit.` (Windows/Linux는 `Alt + ↑ ↓`)
  - Display — Show usage as(Remaining/Used), Appearance(Auto/Light/Dark)
  - Alerts — Notifications, Include other providers
  - Bite — Let Bite wander, Speech bubbles
  - General — Open at login, Show / hide, Version
  - `Quit CacheBite`(#d70015)

### Bite 스프라이트 manifest (원본)
```json
{"version":1,"image":"Bite-sprites.png","frameWidth":384,"frameHeight":384,"columns":12,"frameCount":87,"origin":{"x":192,"y":345},
 "clips":{
  "idle":{"frames":[0,1,2,3,4,5,5,4,3,2,1,0,6,7,8,9,10,10,9,8,7,6,11,11,0,0,0],"fps":12,"loop":true},
  "walk_left":{"frames":[12,13,14,15,16,17,18,19],"fps":12,"loop":true},
  "walk_right":{"frames":[20,21,22,23,24,25,26,27],"fps":12,"loop":true},
  "sit":{"frames":[11,28,29,30,31,31,30,29,28,11,32,33,34,35,35,34,33,32],"fps":12,"loop":true},
  "sleep":{"frames":[36,37,38,39,40,41,42,43,43,42,41,40,39,38,37,36,44,45,46,47,48,49,50,50,49,48,47,46,45,44],"fps":12,"loop":true},
  "click":{"frames":[0,51,11,52,53,54,0,0],"fps":12,"loop":false},
  "drag":{"frames":[53,55,56,57,56,55,58,59,60,61,60,59],"fps":12,"loop":true},
  "warn":{"frames":[62,63,64,65,66,66,65,64,63,62,67,68,69,70,70,69,68,67],"fps":12,"loop":true},
  "critical": "원본 파일에서 파싱 (71번부터)",
  "happy": "원본 파일에서 파싱 (loop:false)",
  "nibble":{"frames":[0,0,0,83,83,83,83,83,84,85,84,85,85,85,86,85,86,85,82,82,82,82,82,0,0,0],"fps":12,"loop":false}},
 "tray":{"image":"tray-16.png","width":16,"height":16}}
```
스프라이트 시트는 preview HTML의 두 번째 base64 PNG(약 1.96MB), 트레이 아이콘은 첫 번째 base64 PNG(16px)다. critical·happy 프레임 목록은 Task B1 스크립트가 원본에서 그대로 파싱한다(손으로 옮기지 않는다).

---

## Patterns to Mirror

### NAMING_CONVENTION
```ts
// SOURCE: src/lib/contracts/domain.ts:11-15 — 완전성은 Record 맵으로 강제
export const PROVIDER_NAME: Readonly<Record<Provider, string>> = {
  claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity',
};
```
새 맵(`PROVIDER_DOT`, `CLIP_STILL_INDEX`, `RANDOM_WEIGHTS`)도 같은 형태로 둔다.

### ERROR_HANDLING (native IPC)
```rust
// SOURCE: src-tauri/src/refresh/ipc.rs:640-665
authorize(&window, NativeCommand::ResizePanel)?;
if !height.is_finite() || height <= 0.0 {
    return Err(IpcError::InvalidPanelSize);
}
```
새 명령도 `authorize` → 입력 검증 → 타입이 있는 `IpcError` 순서로 쓴다. 모니터를 얻지 못하면 배치를 건너뛰고 `Ok(())`를 돌려준다(ipc.rs:571-582 주석: headless/Wayland).

### ERROR_HANDLING (renderer)
```ts
// SOURCE: src/lib/api/gateway.ts resizePanel
if (!Number.isFinite(height) || height <= 0) {
  return Promise.reject(new Error('Panel height must be a positive finite number'));
}
```

### LOGGING_PATTERN
렌더러는 `console.*`를 쓰지 않는다. 실패는 `role="status"` 문구나 진단 상태로 보여 준다(App.svelte 804-846). 네이티브도 IPC 오류를 타입으로 돌려줄 뿐 로그를 남기지 않는다(프라이버시 계약).

### REPOSITORY_PATTERN
```rust
// SOURCE: src-tauri/src/store/settings.rs:250-275 (v6 arm)
if let Ok(previous) = serde_json::from_slice::<SettingsV6>(&bytes) {
    if previous.schema_version == 6 { /* map → Settings, save, return */ }
}
```
현재 v7 구조체를 `SettingsV7`(deny_unknown_fields)로 보존하고 같은 형태의 arm을 추가한다. 기존 arm들은 새 필드에 기본값을 채워 `Settings`(v8)를 바로 만든다.

### SERVICE_PATTERN (pure geometry)
```rust
// SOURCE: src-tauri/src/window/mod.rs:477-495
pub fn anchor_panel(pet: Rect, panel: Size, work_area: Rect, gap: f64) -> Point { ... clamp_to_rect(...) }
```
배치 로직은 Tauri 타입 없이 `Rect/Size/Point`만 받는 순수 함수로 두고 `window/tests.rs`에서 고정한다. `ipc.rs`는 모니터·창 값을 읽어 넘기기만 한다.

### TEST_STRUCTURE
```ts
// SOURCE: src/lib/interaction/petPointer.test.ts — vitest, 순수 함수, AAA
import { describe, expect, it } from 'vitest';
```
```rust
// SOURCE: src-tauri/src/window/tests.rs — #[test] fn 서술형_이름()
```
컴포넌트 테스트는 `@testing-library/svelte` + `jest-dom`(src/test/setup.ts)을 쓴다.

---

## Files to Change

| File | Action | Justification |
|---|---|---|
| artifact `project/Style-Compact.dc.html`, `Style-Full.dc.html`, `Style-Minimal.dc.html`, `Motion-Minimal.dc.html`, `Motion-Compact.dc.html` | UPDATE | D1–D3 반영(문구만) |
| `src-tauri/src/store/settings.rs` | UPDATE | v8 + `SettingsV7` arm |
| `src-tauri/src/store/tests.rs` | UPDATE | v7→v8, v6→v8, 기본값 테스트 |
| `src-tauri/src/window/mod.rs` | UPDATE | `place_toward_center`, `grow_toward_center`, `snap_to_corner`, `NativeCommand` 3개 추가·1개 제거, allowlist |
| `src-tauri/src/window/tests.rs` | UPDATE | 배치·스냅·allowlist 테스트 |
| `src-tauri/src/refresh/ipc.rs` | UPDATE | `position_panel`을 새 배치로 교체, 폭 340, `open_panel`, `fit_overlay`, Full 스냅(`save_position`), `list_pet_packages` 제거 |
| `src-tauri/src/tray.rs` | CREATE | 트레이 생성·표시, `update_tray` 명령(ipc.rs 800줄 상한 회피) |
| `src-tauri/src/lib.rs` | UPDATE | 핸들러 두 분기, 트레이 setup, overlay Moved/ScaleFactorChanged에서 팝오버 재배치, `RETIRED_PETS` |
| `src-tauri/Cargo.toml` | UPDATE | `tauri` feature `tray-icon` |
| `src-tauri/tauri.conf.json` | UPDATE | panel 폭 340, `windowEffects`, overlay 초기 크기 262×52 |
| `src-tauri/icons/tray-bite-16.png`, `tray-bite-spin-{0..7}.png` | CREATE | 트레이 아이콘과 회전 프레임 |
| `docs/UI-plan/assets/pet/bite/{Bite-sprites.png,clips.json,tray-16.png}` | CREATE | 원본(소스 전용) |
| `scripts/build-pet-packages.py` | UPDATE | bite 패키지 생성, tabby/corgi/momo 제거 |
| `src-tauri/resources/pets/bite/` | CREATE (생성물) | manifest + 프레임 87장 |
| `src-tauri/resources/pets/{tabby,corgi,momo}/` | DELETE | D4 |
| `package.json`, `pnpm-lock.yaml` | UPDATE | `@fontsource/inter` 추가, IBM Plex 2개 제거 |
| 라이선스 인벤토리(CI가 쓰는 파일, `ci.yml`에서 확인) | UPDATE | Inter OFL |
| `src/lib/api/gateway.ts` | UPDATE | `AppSettings` 3필드, `openPanel`, `fitOverlay`, `updateTray`, `listPetPackages` 제거 |
| `src/lib/api/fixtureGateway.ts` | UPDATE | `?providers=1|2|3`, `?scenario=healthy|calm|mixed|offline|loading`, `?style=`, `?displayAs=`; `ring`·`toast` 제거 |
| `src/lib/contracts/domain.ts` | UPDATE | `DesktopStyle`, `Appearance`, `PROVIDER_DOT`, `moveProvider` |
| `src/lib/state/usageModel.ts` (+test) | CREATE | provider 행, 상태, 가장 빠듯한 한도, 문구 |
| `src/lib/state/hostModel.ts` (+test) | CREATE | CPU/RAM/Disk/볼륨 표시값 |
| `src/lib/motion/biteMotion.ts` (+test) | CREATE | `pickNextClip`, `walkTarget`, `homeZone`, `autoOpenCrossed` |
| `src/lib/motion/clipPlayer.ts` (+test) | CREATE | 클립 프레임 index 계산(loop/one-shot/정지 프레임) |
| `src/lib/interaction/petPointer.ts` (+test) | UPDATE | 단일/더블 클릭 구분 |
| `src/lib/styles/tokens.css`, `global.css`, `src/main.ts` | UPDATE | 토큰·유리·줄바꿈·Inter |
| `src/lib/components/BiteSprite.svelte` (+test) | CREATE | 클립 재생(PetAnimation 대체) |
| `src/lib/components/CompactIsland.svelte` (+test) | CREATE | Island |
| `src/lib/components/FullShelf.svelte` (+test) | CREATE | Shelf |
| `src/lib/components/MinimalAmbient.svelte` (+test) | CREATE | Ambient |
| `src/lib/components/OverlayStage.svelte` (+test) | CREATE | 스타일 선택, 모션 루프, 측정과 `fitOverlay`, 제스처 |
| `src/lib/components/Popover.svelte` (+test) | CREATE | 공용 팝오버(UsagePanel 대체) |
| `src/lib/components/HostSection.svelte` | CREATE | 팝오버의 호스트·디스크 |
| `src/lib/components/SettingsView.svelte` (+test) | CREATE | Settings(SettingsPanel 대체) |
| `src/lib/components/Switch.svelte`, `Segmented.svelte` | CREATE | Settings 컨트롤 |
| `src/App.svelte`, `src/App.test.ts` | UPDATE (재작성) | 두 창 조립 |
| `src/lib/stores/settings.ts` (+test) | UPDATE | 새 필드 |
| `src/lib/state/presentation.ts` | UPDATE | 단축키 라벨 공백 표기 |
| `src/securityConfig.test.ts` | UPDATE | conf 변경 반영 |
| `src/lib/components/{SplitUsageRing,SatelliteRing,orbitPath,ringReadout,UsageGauge,ProviderColumn,SystemBadge,PetOverlay,UsagePanel,SettingsPanel,PetAnimation}.*`, `models.ts`, `panelModels.ts` (+tests) | DELETE | v1 화면 |
| `tests/e2e/renderer.spec.ts`, `renderer-server.spec.ts` | UPDATE | 스타일 3 × provider 1/2/3 렌더 검증 |

## NOT Building

- 네트워크 속도, provider 4개 이상, 토큰/비용, 다중 계정, pace, 호스트 히스토리(PRD Won't).
- Concept A/B/C artboard(탐색 기록이며 구현 대상이 아니다).
- 전역 입력 감지(5분 무입력은 오버레이 포인터 기준).
- 네이티브 E2E 1/2/3 변형, CLAUDE.md 불변식·`docs/architecture.md`·`docs/ui-contract.md` 갱신 → Phase 6.
- 펫 선택 기능과 사용자 펫 패키지 UI(D4).
- artifact에 없는 애니메이션·전환(카드 펼침은 grow, 모션 줄이기에서는 fade만).
- 히스토리 화면. `get_history`는 그대로 두되 v2 화면에서는 쓰지 않는다. 제거 여부는 Phase 6에서 계약을 정리할 때 정한다.

---

## Step-by-Step Tasks

### Milestone 0 — artifact 정리

#### Task 0: artifact에 D1–D3 반영
- **ACTION**: `edit_version`(slug `FvHUSornvQ7TuJ9j3CqnsD`, `base_version`은 `list_files`로 다시 확인)으로 문구만 고친다.
- **IMPLEMENT**:
  - Style-Compact: `Hover, click or limit ≥ 80% used` → `Hover, click, or a limit passing 80% or 90% used`. 하단 `펼침은 6초 뒤 접힘…`은 유지.
  - Motion-Compact: critical desc `Number turns red and the card opens for 6 seconds.`는 유지하고, warn desc 끝에 ` Passing 80% opens the card for 6 seconds.`를 붙인다.
  - Style-Full 하단: `클릭 → 팝오버 · 더블클릭 → 숨김` → `클릭 → 팝오버 · 더블클릭 → 팝오버 닫기`.
  - Style-Minimal Windows 트레이: `42%` 텍스트 span을 지우고, 아이콘 위에 툴팁 모양 `Claude weekly · 42% left`를 그린다. 캡션은 `WINDOWS · TRAY (number in tooltip)`.
  - Motion-Minimal click desc: `Opens the popover from the menu bar or tray.` → `Opens the popover beside Bite. The tray or menu-bar icon opens it beside the icon.`
- **GOTCHA**: artifact는 owner 전용(`read: owner`)이므로 `shared_live`는 생략한다. `edit_version` 한 번에 파일(`path`) 하나씩 고친다.
- **VALIDATE**: `read_file`로 바뀐 문구를 확인하고, 브라우저에서 해당 artboard가 잘리지 않는지 본다.

### Milestone A — 네이티브 계약

#### Task A1: settings v8
- **ACTION**: `store/settings.rs`.
- **IMPLEMENT**:
  - `SETTINGS_SCHEMA_VERSION = 8`.
  - `pub enum DesktopStyle { Minimal, #[default] Compact, Full }`, `pub enum Appearance { #[default] Auto, Light, Dark }` (`snake_case`, `Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize`).
  - `DisplayAs`의 `#[default]`를 `Remaining`으로 옮긴다.
  - `Settings`에 `desktop_style`, `appearance`, `bite_wander: bool`을 추가한다. `Default`는 `selected_pet_id: "bite"`, `display_as: Remaining`, `desktop_style: Compact`, `appearance: Auto`, `bite_wander: true`.
  - 현재 `Settings`(v7) 필드 그대로 `struct SettingsV7`(deny_unknown_fields)를 만든다. v7 arm은 필드를 복사하고 새 3필드에 기본값, `selected_pet_id = "bite"`를 넣는다.
  - v1~v6 arm은 지금처럼 `Settings`를 만들되 새 필드는 기본값, `selected_pet_id = "bite"`, `display_as = Remaining`으로 채운다. 중복은 헬퍼 `fn v8_from_legacy(selected_providers, bubble, autostart, notify, notify_other, position) -> Settings` 하나로 없앤다.
  - `validate`: 버전은 기존 코드가 상수로 확인한다. `selected_pet_id`는 `is_valid_pet_id` 검사를 유지한다.
- **MIRROR**: REPOSITORY_PATTERN.
- **GOTCHA**: v5 파일은 `SettingsV4`로도 파싱된다(파일 주석 참고). 모든 arm은 `schema_version` 비교로 갈리므로 `SettingsV7` arm도 반드시 `== 7`을 확인한다.
- **VALIDATE**: `cargo test --manifest-path src-tauri/Cargo.toml store::` — v7→v8(값 보존, 펫 bite), v6 double→v8(선택 2개, remaining), 기본값, 알 수 없는 필드 거부.

#### Task A2: 배치 순수 함수
- **ACTION**: `window/mod.rs`.
- **IMPLEMENT**:
  ```rust
  pub const PLACEMENT_MARGIN: f64 = 8.0; // logical; 호출부가 scale을 곱한다
  #[derive(Clone, Copy, Debug, PartialEq, Serialize)]
  #[serde(rename_all = "snake_case")]
  pub enum HorizontalSide { Left, Right }
  #[derive(Clone, Copy, Debug, PartialEq, Serialize)]
  #[serde(rename_all = "snake_case")]
  pub enum VerticalSide { Up, Down }
  #[derive(Clone, Copy, Debug, PartialEq, Serialize)]
  pub struct Placement { pub rect: Rect, pub horizontal: HorizontalSide, pub vertical: VerticalSide }

  /// Placement 규칙 2–4: 앵커가 작업 영역의 왼쪽 절반이면 오른쪽에, 아래 절반이면 위로 연다.
  /// 선호하는 쪽에 전체 크기가 들어가지 않으면 반대쪽으로 뒤집고, 둘 다 안 되면 margin 안으로 clamp한다.
  /// 높이가 (작업 영역 높이 - 2*margin)보다 크면 그 값으로 줄인다. 폭은 줄이지 않는다(내부 스크롤).
  pub fn place_toward_center(anchor: Rect, size: Size, work_area: Rect, gap: f64, margin: f64) -> Placement
  ```
  - 가로: Right → `x = anchor.right + gap`, Left → `x = anchor.x - gap - w`.
  - 세로: Up → `y = anchor.bottom - h`(Bite 아랫변에 맞춰 위로 자람), Down → `y = anchor.y`.
  - 판정은 앵커 중심을 작업 영역 중심과 비교한다.
  ```rust
  /// Compact 카드 펼침: 창이 커질 때 Bite가 있는 모서리를 고정하고 화면 중앙 쪽으로 자란다.
  pub fn grow_toward_center(current: Rect, size: Size, work_area: Rect, margin: f64) -> Placement
  ```
  - 왼쪽 절반이면 왼쪽 변(`x = current.x`), 오른쪽 절반이면 오른쪽 변(`x = current.right - w`)을 고정한다. 아래 절반이면 아랫변, 위 절반이면 윗변을 고정한다. 넘치면 반대 모서리로 뒤집고, 그래도 넘치면 clamp한다. 반환하는 side는 콘텐츠가 자란 방향이다(Right = Bite가 왼쪽에 있고 오른쪽으로 자람).
  ```rust
  /// Full 위젯: 작업 영역 모서리에서 threshold 안이면 그 모서리에 붙인다(가로·세로 축별로 따로).
  pub fn snap_to_corner(window: Rect, work_area: Rect, threshold: f64) -> Point
  ```
  - `anchor_panel`은 `place_toward_center`로 대체하고 삭제한다(호출부 1곳).
- **MIRROR**: SERVICE_PATTERN. margin만큼 줄인 rect로 `clamp_to_rect`를 재사용한다.
- **GOTCHA**: 음수 좌표 모니터(왼쪽 보조 모니터). 비교는 항상 work_area 기준 상대값으로 한다. 작업 영역이 크기보다 작을 때 `clamp_to_rect`가 `max(bounds.x)`로 처리하는 기존 동작은 유지한다.
- **VALIDATE**: `cargo test ... window::tests` — Placement artboard의 경우(좌하→우상, 우하→좌상, 좌상→우하, 우상→좌하, 공간이 부족하면 flip), 양쪽 다 부족하면 margin 8 clamp, 음수 좌표, 높이 축소, `grow_toward_center` 네 모서리와 flip, `snap_to_corner` 23px은 붙고 25px은 안 붙음.

#### Task A3: 명령 allowlist
- **ACTION**: `window/mod.rs`의 `NativeCommand`, `command_allowed`.
- **IMPLEMENT**: `OpenPanel`, `FitOverlay`, `UpdateTray`를 추가해 **overlay에만** 허용한다. `ListPetPackages`는 삭제한다.
- **GOTCHA**: CLAUDE.md 규칙에 따라 새 명령은 `NativeCommand`, allowlist, `apply_invoke_handler` 두 분기(webdriver/비-webdriver), `AppGateway`, `fixtureGateway`에 모두 넣는다. 하나라도 빠지면 런타임에 조용히 거부된다.
- **VALIDATE**: allowlist 테스트에 새 명령마다 overlay 허용, panel 거부, 그 밖의 라벨 거부를 추가한다.

#### Task A4: 팝오버 배치·열기, 오버레이 크기 맞춤
- **ACTION**: `refresh/ipc.rs`.
- **IMPLEMENT**:
  - `PANEL_WIDTH_LOGICAL = 340.0`.
  - `position_panel(anchor, panel)`은 `place_toward_center(앵커 rect, panel size, usable_area, gap*scale, PLACEMENT_MARGIN*scale)`를 쓴다. 높이가 줄었으면 `set_size`로 반영한다(렌더러는 내부 스크롤).
  - 앵커 rect는 overlay 창 전체가 아니라 **Bite의 화면 rect**다. 렌더러가 `fit_overlay`로 보고한 Bite rect(창 기준 logical)를 `OverlayAnchor` state(`Mutex<Option<Rect>>`)에 저장하고, 값이 없으면 창 rect를 쓴다. Minimal의 트레이 열기는 트레이 rect를 앵커로 쓴다(`position_panel_at(rect)`로 분리).
  - `#[tauri::command] open_panel(window, app, gate)`: authorize 후, 패널이 보이면 아무것도 하지 않고, 아니면 `toggle_panel`의 reveal 경로를 재사용한다(`PanelLayoutGate` 대기 포함).
  - `#[tauri::command] fit_overlay(window, width: f64, height: f64, bite: Rect) -> Result<OverlayPlacementDto, IpcError>`: authorize, 유한·양수 검증(상한 1024), `grow_toward_center(현재 창 rect, size*scale, usable_area, margin*scale)` → `set_size` + `set_position`, `OverlayAnchor` 갱신, 팝오버가 보이면 재배치. 반환값은 `{ horizontal, vertical }`.
  - `save_position`: 저장하기 전에 settings의 `desktop_style == Full`이면 `snap_to_corner(창 rect, usable_area, 24*scale)`를 적용해 이동한 뒤 저장한다.
  - `list_pet_packages` 명령은 삭제한다.
- **MIRROR**: ERROR_HANDLING (native IPC).
- **GOTCHA**: `ipc.rs`는 800줄 상한에 가깝다. 트레이는 `tray.rs`로, 배치 보조 함수가 넘치면 `refresh/placement.rs`로 분리한다. 모니터를 얻지 못하면 배치를 생략한다(`Ok`). `fit_overlay`는 드래그 중에 호출하지 않는다(렌더러 쪽 규칙, Task D6).
- **VALIDATE**: `cargo clippy --all-features -- -D warnings`, `cargo test`.

#### Task A5: 트레이
- **ACTION**: `src-tauri/src/tray.rs`를 만들고, `Cargo.toml`의 `tauri` features에 `"tray-icon"`을 추가한다.
- **IMPLEMENT**:
  - setup에서 `TrayIconBuilder::with_id("bite").icon(include_bytes!("../icons/tray-bite-16.png"))`로 만들고, 처음에는 `set_visible(desktop_style == Minimal)`. `update_settings`가 성공할 때마다 표시 여부를 갱신한다.
  - `on_tray_icon_event`: `TrayIconEvent::Click { button: Left, button_state: Up, rect, .. }`이면 트레이 rect를 앵커로 팝오버를 토글한다.
  - `#[tauri::command] update_tray(window, title: String, tooltip: String, busy: bool)`: authorize(UpdateTray), 길이 상한(title 8자, tooltip 64자)과 제어 문자를 검사하고 위반하면 `IpcError::InvalidTrayText`. macOS는 `set_title(Some(title))`, 모든 OS에서 `set_tooltip(Some(tooltip))`. `busy`면 `tray-bite-spin-{0..7}`을 120ms 간격으로 돌리고, false가 오면 멈춘다(tokio interval, 핸들은 `Mutex<Option<JoinHandle>>`).
- **GOTCHA**: Linux 트레이(AppIndicator)는 클릭 이벤트가 오지 않을 수 있다. 그래도 Bite 클릭으로 팝오버를 열 수 있으므로 기능 손실은 없다. 트레이 문자열은 렌더러가 만든 퍼센트 문구뿐이라 자격증명이 들어갈 경로가 없다.
- **VALIDATE**: 길이·제어 문자 검증 함수(`fn tray_text_valid`) 단위 테스트.

#### Task A6: lib.rs 조립
- **ACTION**: `lib.rs`.
- **IMPLEMENT**: 두 `apply_invoke_handler` 분기에 `open_panel`, `fit_overlay`, `update_tray`를 추가하고 `list_pet_packages`를 뺀다. `OverlayAnchor`를 `manage`한다. 트레이를 setup한다. overlay 창 `on_window_event`의 `Moved`/`ScaleFactorChanged`에서 패널이 보이면 `position_panel`을 호출한다. `RETIRED_PETS`에 `("tabby","Tabby")`, `("corgi","Corgi")`, `("momo", <momo manifest의 displayName>)`을 추가한다.
- **GOTCHA**: `RETIRED_PETS`는 stock 이름일 때만 지운다(사용자 수정본 보존). momo의 실제 `displayName`을 manifest에서 확인해 넣는다. `OverlayHideGate`처럼 새 state도 단축키나 창 이벤트가 오기 전에 `manage`해야 한다.
- **VALIDATE**: `cargo test --all-features`, `collector_mode_distinguishes_...` 녹색.

#### Task A7: 창 설정
- **ACTION**: `tauri.conf.json`.
- **IMPLEMENT**: panel `width: 340`, `windowEffects: { "effects": ["acrylic", "popover"], "radius": 24, "state": "active" }`. overlay 초기 크기 `width: 262, height: 52`(렌더러가 곧 `fit_overlay`로 맞춘다).
- **GOTCHA**: `securityConfig.test.ts`가 conf를 검사하므로 바뀐 값에 맞춰 갱신한다. macOS의 투명 창 + 효과에는 `macOSPrivateApi`가 필요할 수 있다(Risks 참고).
- **VALIDATE**: `pnpm vitest run src/securityConfig.test.ts`.

### Milestone B — Bite 패키지와 에셋

#### Task B1: 원본 추출과 패키지 생성
- **ACTION**: `docs/UI-plan/assets/pet/bite/`에 원본을 저장하고 `scripts/build-pet-packages.py`를 갱신한다.
- **IMPLEMENT**:
  - 일회성으로 `C:\Users\user\Downloads\CacheBite-Bite-preview.html`에서 base64 PNG 2개(16px 트레이, 스프라이트 시트)와 `const sprite = {...}` JSON을 추출해 `tray-16.png`, `Bite-sprites.png`, `clips.json`으로 저장한다. 추출 스크립트는 scratchpad에 두고 `python -I`로 실행하며, 파일 경로는 인자로 넘긴다.
  - `build-pet-packages.py`: `PET_SOURCES`에서 tabby/corgi/momo를 빼고 `build_bite()`를 추가한다. 시트를 384×384로 잘라 `frames/bite_{index:02d}.png` 87장을 저장하고, `clips.json`의 클립마다 `{"type":"frames","frames":[...반복 포함 경로],"frameDurationMs":83}`을 만든다. manifest는 `id "bite"`, `displayName "Bite"`, `version 1`, `defaultSize 128×128`, `states { idle: idle, idle_warn: warn, idle_critical: critical, idle_exhausted: critical, sleep: sleep, dragging: drag }`. `tray-16.png`를 `src-tauri/icons/tray-bite-16.png`로 복사하고 45°씩 돌린 8장(`tray-bite-spin-{0..7}.png`)을 만든다.
  - 기존 `resources/pets/{tabby,corgi,momo}`를 삭제한다.
- **MIRROR**: `build_package()`의 출력 구조와 PIL 사용법.
- **GOTCHA**: 자산 scope는 `$APPDATA/pets/*/frames/*.png`이므로 시트 한 장이 아니라 프레임 파일이어야 한다. `docs/UI-plan/`은 소스 전용이고 릴리스에는 스크립트 결과만 들어간다. 프레임 경로는 `SAFE_ASSET_PATH` 정규식을 통과해야 한다.
- **VALIDATE**: `python3 scripts/build-pet-packages.py` 실행 후 `pnpm vitest run src/lib/assets/manifest.test.ts`(bite manifest를 fixture로 검증하는 케이스 추가), `cargo test store::`의 설치 테스트(번들 디렉터리가 bite 하나). `tests/pet_background_cleanup_test.py`가 제거된 펫을 참조하면 함께 갱신한다.

### Milestone C — 렌더러 순수 모델

#### Task C1: 계약
- **ACTION**: `contracts/domain.ts`, `api/gateway.ts`, `api/fixtureGateway.ts`, `stores/settings.ts`.
- **IMPLEMENT**:
  - `export type DesktopStyle = 'minimal' | 'compact' | 'full'`, `export type Appearance = 'auto' | 'light' | 'dark'`, `export const PROVIDER_DOT: Readonly<Record<Provider, string>> = { claude: '#d97757', codex: '#5e5ce6', antigravity: '#30b0c7' }`, `export const moveProvider = (selection: ProviderSelection, from: number, to: number): ProviderSelection`.
  - `AppSettings`에 `desktopStyle`, `appearance`, `biteWander`를, `SettingsWire`에 `desktop_style`, `appearance`, `bite_wander`를 추가하고 `fromSettings`/`toSettings`에 매핑한다.
  - `AppGateway`: `openPanel(): Promise<void>`, `fitOverlay(size: { width; height }, bite: { x; y; width; height }): Promise<OverlayPlacement>` (`type OverlayPlacement = { horizontal: 'left' | 'right'; vertical: 'up' | 'down' }`), `updateTray(status: { title: string; tooltip: string; busy: boolean }): Promise<void>`. `listPetPackages`와 `PetSummaryModel`은 삭제한다.
  - fixture 쿼리: `providers`(1|2|3 → `selected_providers`를 claude, codex, antigravity 순서로 앞에서부터), `scenario`(artifact 수치 그대로: Claude s 64/44/92·w 81/52/96(healthy/calm/mixed), Codex 41/58, Antigravity 5/28. mixed에서 Codex는 n=2면 auth, n=3이면 stale(41분), Antigravity는 no_quota. offline은 전부 network 실패 + 캐시. loading은 스냅샷 없음), `style`, `displayAs`. 호스트는 CPU 24, RAM 77, Disk 94, 볼륨 512 GB(available 32), 1000 GB(available 620). 기본값은 `providers=3&scenario=healthy&style=compact`. `ring`·`toast` 파라미터는 제거한다(E2E도 갱신).
- **GOTCHA**: `ProviderSelection`은 비어 있지 않은 튜플이다. 쿼리를 파싱하지 못하면 기본값을 쓴다.
- **VALIDATE**: `pnpm check`, `gateway.test.ts`에 새 매핑과 명령 이름(`open_panel`, `fit_overlay`, `update_tray`) 테스트.

#### Task C2: usageModel
- **ACTION**: `src/lib/state/usageModel.ts` 생성.
- **IMPLEMENT** (모두 순수 함수, 입력은 provider 상태·설정·현재 시각):
  ```ts
  export type Level = 'ok' | 'warn' | 'critical';
  export type RowStatus = 'active' | 'stale' | 'offline' | 'auth' | 'no_quota' | 'not_installed' | 'error' | 'loading';
  export interface UsageMeter { window: 'session' | 'weekly'; usedPercent: number; shownPercent: number; level: Level; resetsAt: string | null }
  export interface UsageRow { provider: Provider; name: string; dot: string; meta: string | null; status: RowStatus; meters: readonly UsageMeter[]; worst: UsageMeter | null; ageMs: number | null }
  export interface Tightest { provider: Provider; name: string; meter: UsageMeter }
  export const level = (usedPercent: number): Level => ...           // ≥90, ≥70
  export const shown = (usedPercent: number, displayAs: DisplayAs): number
  export function buildRows(states, selection, displayAs, nowMs): readonly UsageRow[]   // not_installed 제외, 전부 제외되면 첫 선택 1개 유지
  export function tightest(rows): Tightest | null                     // 행 worst의 최댓값, 동률은 앞 provider
  export function biteMood(rows): 'sleep' | 'idle' | 'warn' | 'critical'
  export function islandCopy(...), shelfCopy(...), popoverCopy(...), ambientCopy(...)  // 위 문구 표 그대로
  export function trayStatus(t: Tightest | null, displayAs, refreshing): { title; tooltip; busy }
  ```
  - 상태 매핑은 engine의 `derivePetUiState` 결과를 쓴다: `auth_required`→auth, `unavailable`+`no_quota`→no_quota, `unavailable`+`not_installed`→not_installed, `offline`→offline(스냅샷이 있으면 숫자를 유지하고 흐리게), `active`+`stale`→stale, `error`→error(팝오버는 systemGuidance 문구), `loading`→loading.
  - 행 worst는 두 미터 중 사용률이 큰 것이고, 같으면 weekly. 리셋 직후 창(`resetWindows`)은 미터에서 빼지 않고 사용률을 그대로 쓴다(엔진이 unknown으로 다루는 것은 심각도뿐이다).
  - 나이 문구는 `format/time.ts`의 기존 함수를 재사용한다. 문구 표의 `2 min`과 `41m` 형식이 다르므로 함수 두 개로 나눈다.
- **MIRROR**: NAMING_CONVENTION, `systemGuidance.ts`(문구 맵).
- **GOTCHA**: 색은 사용률 기준이고 숫자는 표시 기준이다. 두 값이 섞이지 않도록 `UsageMeter`에 둘 다 둔다. 색만으로 말하지 않도록 warn/critical 문구에는 `low`·`almost out`·`limit reached` 중 하나가 반드시 들어간다.
- **VALIDATE**: `usageModel.test.ts` — artifact의 healthy/calm/mixed/offline 시나리오에서 제목·부제·점 색·값이 artboard와 같은지(예: healthy, n=3, remaining → 캡슐 `19%`, `Claude · weekly`, `left · resets in …`), used 전환, 동률, not_installed 제외, 100% → `Limit reached`.

#### Task C3: hostModel
- **ACTION**: `src/lib/state/hostModel.ts`.
- **IMPLEMENT**: `hostItems(metrics)` → `[{ label: 'CPU'|'RAM'|'Disk', text: '24%' | '—', widthPercent, level }]` (`HostReadingWire.level` 매핑: normal→ok, warning→warn, danger→critical). `volumeRows(volumes)` → `{ label: 'Volume 1', text: '480 / 512 GB', widthPercent, level }` (used = total - available, GB = 1e9로 나눠 반올림). %는 정수로 반올림한다.
- **VALIDATE**: 단위 테스트 — null이면 `—`, 93.75 → `94%`, 볼륨 문구, 70/71/90/91 경계에서 level.

#### Task C4: biteMotion
- **ACTION**: `src/lib/motion/biteMotion.ts`.
- **IMPLEMENT**:
  ```ts
  export type Clip = 'idle'|'walk_left'|'walk_right'|'sit'|'sleep'|'click'|'drag'|'warn'|'critical'|'happy'|'nibble';
  export const ONE_SHOT_CLIPS: ReadonlySet<Clip> = new Set(['click', 'happy', 'nibble']);
  export const RANDOM_WEIGHTS = { idle: 35, sit: 15, sleep: 15, walk_left: 10, walk_right: 10, nibble: 10, happy: 5 } as const;
  export const PICK_INTERVAL_MS = { min: 8_000, max: 20_000 };
  export const IDLE_SLEEP_MS = 5 * 60_000;
  export const WALK_SPEED_PX_PER_MS = 0.065;
  export const MIN_WALK_PX = 8;
  export interface HomeZone { readonly min: number; readonly max: number }   // Bite 위치 범위(px)
  export function homeZone(style: DesktopStyle, widgetWidth: number): HomeZone
    // minimal: {12, 152} (240-12-76), full: {16, widgetWidth-16-60}, compact: {0, 32} (캡슐에서 멀어지는 offset; gap 2→34)
  export interface MotionContext { mood; refreshing; justReset; interacting: 'click'|'drag'|null; idleMs; wander; reducedMotion; position; zone }
  export function pickNextClip(ctx: MotionContext, random: () => number): Clip
  export function walkTarget(position: number, clip: 'walk_left'|'walk_right', zone: HomeZone, random: () => number): number
  export function autoOpenCrossed(previousUsed: number | null, nextUsed: number | null): boolean  // 80, 90 상향 교차(D1)
  ```
  - 우선순위(States 순서): interacting이면 그 클립 → mood critical이면 critical → mood warn이면 `random() < 0.15 ? 'sit' : 'warn'` → refreshing이면 nibble → justReset이면 happy → idleMs ≥ 5분이면 sleep → 그 외 가중 무작위.
  - 가중 무작위: `wander === false`이거나 `reducedMotion`이면 walk 두 개의 가중치는 0. 아니면 `p = (position - min) / (max - min)`, `walk_left = 20 * p`, `walk_right = 20 * (1 - p)`(합 20 유지, 중앙 쪽 가중). 그 방향 남은 공간이 `MIN_WALK_PX`보다 작으면 0(벽 쪽 걷기 제외).
  - `walkTarget`: 남은 공간을 `room`이라 할 때 거리 `= MIN_WALK_PX + random() * (room - MIN_WALK_PX)`. 결과는 항상 zone 안이고 `|target - position| > 0`.
  - Compact의 왼쪽/오른쪽은 Bite가 캡슐의 어느 쪽에 있는지(placement)에 따라 "멀어짐/가까워짐"으로 바뀐다. 이 매핑은 OverlayStage가 하고, 이 모듈은 1차원 zone만 다룬다.
- **GOTCHA**: critical에서는 걷지 않는다("Walking stops"). warn에서도 무작위 루프는 멈추고 가끔 sit만 한다.
- **VALIDATE**: `biteMotion.test.ts` — (1) position = min에서 walk_left 10,000회 중 0회, max에서 walk_right 0회, (2) 걷기를 고르면 target ≠ position, (3) 시드를 고정한 무작위 1,000스텝(선택 → 걷기 반영)에서 zone 이탈 0, (4) 우선순위 표 전부, (5) wander off·reducedMotion에서 걷기 0, (6) autoOpenCrossed: 79→81 true, 81→85 false, 85→91 true, null→95 true.

#### Task C5: clipPlayer
- **ACTION**: `src/lib/motion/clipPlayer.ts`.
- **IMPLEMENT**: `frameAt(clipFrames: readonly string[], elapsedMs, frameDurationMs, oneShot): { frame: string; done: boolean }`, `stillFrame(clip, frames)` — `CLIP_STILL_INDEX: Record<Clip, number>` = click 2, happy 5, nibble 12, 나머지 0.
- **VALIDATE**: loop 순환, one-shot 끝에서 `done`, 정지 프레임 index.

#### Task C6: 클릭 제스처
- **ACTION**: `interaction/petPointer.ts`에 추가.
- **IMPLEMENT**: `export const DOUBLE_CLICK_MS = 300;`, `classifyClick(lastClickAt: number | null, now: number): 'single-pending' | 'double'`. 단일 클릭 동작은 300ms 뒤 확정하고, 그사이 두 번째 클릭이 오면 더블로 처리하며 단일 동작은 취소한다. `click` 클립은 첫 클릭에서 바로 재생한다(대기 없음).
- **VALIDATE**: 단위 테스트.

### Milestone D — 컴포넌트

공통: 모든 컴포넌트는 view model만 받는다(계산은 Milestone C 모듈). 스타일 값은 "디자인 값" 절의 수치를 그대로 쓴다. 숫자·버튼·한 줄 라벨에는 `white-space: nowrap`. 다크 테마는 `data-theme="dark"`(appearance가 auto면 `prefers-color-scheme`를 따른다).

#### Task D1: tokens.css·global.css·폰트
- **IMPLEMENT**: IBM Plex import를 지우고 `main.ts`에서 `@fontsource/inter/{400,500,600,700}.css`를 import한다. 토큰을 CSS 변수(`--cb-label` 등)로 light/dark 두 벌 정의하고, `.glass-l/.glass-d/.pop-l/.pop-d` 클래스, 줄바꿈 규칙, `.num`, 공통 `@media (prefers-reduced-motion: reduce)` 규칙을 둔다.
- **VALIDATE**: `pnpm lint`, `pnpm build`.

#### Task D2: BiteSprite.svelte
- **IMPLEMENT**: props `clip`, `size`, `manifest`, `assetBaseUrl`, `reducedMotion`. `requestAnimationFrame`으로 `clipPlayer.frameAt`을 호출하고, one-shot이 끝나면 `onclipend` 콜백을 부른다. reducedMotion이면 `stillFrame`. `role="img"`, `aria-label="Bite, {clip}"`. `<img>` 하나의 src를 바꾸고 `object-fit: contain`.
- **MIRROR**: 기존 PetAnimation.svelte(삭제 전에 참고), URL 해석은 `assets/resolver.ts`.
- **VALIDATE**: 컴포넌트 테스트(프레임 교체, 정지 프레임, aria).

#### Task D3: CompactIsland.svelte
- **IMPLEMENT**: Island artboard 마크업 그대로. props: `model`(islandCopy 결과), `expanded`, `state`('normal'|'refreshing'|'reset'|'resting'|'lifted'), `biteSide`('left'|'right', placement에서 옴), `walkOffset`(0..32), `clip`, `dark`. 캡슐은 Bite의 화면 중앙 쪽에 둔다(Placement 규칙 5). 카드는 grow 애니메이션(transform-origin = Bite 쪽 모서리)으로 펼치고, 모션 줄이기에서는 fade. 펼침 상태는 `aria-expanded`로 알린다.
- **VALIDATE**: 1/2/3개 × healthy/mixed 텍스트, 점 개수(n>1일 때만), refreshing 스피너, reset 녹색 100%, resting opacity 0.72.

#### Task D4: FullShelf.svelte
- **IMPLEMENT**: Shelf artboard 그대로(1개 레이아웃과 2/3개 열 레이아웃, 폭 220/240/360, 푸터 `updated …`는 n=3에서만). Bite는 위젯 윗변에 있고 `left`는 zone 안의 position(px). 첫 실행은 스켈레톤 캡슐.
- **VALIDATE**: n별 폭, 노트, 배너, 호스트 `—`.

#### Task D5: MinimalAmbient.svelte
- **IMPLEMENT**: Ambient artboard 그대로(빛 종류, 배지 규칙: ≥70%일 때 `{shown}%`, 리셋 직후 `Reset`, 그 밖에는 없음, 자취, lifted).
- **VALIDATE**: 빛 클래스, 배지 유무, 위치 계산.

#### Task D6: OverlayStage.svelte
- **IMPLEMENT**:
  - `settings.desktopStyle`로 컴포넌트를 고른다.
  - 모션 루프: 8–20초마다(`setTimeout`) `pickNextClip`. 걷기면 `walkTarget`까지 65px/s로 position을 보간한 뒤 다음 클립을 고른다. 드래그 중이거나 팝오버를 조작하는 중에는 멈춘다. `idleMs`는 오버레이 `pointermove` 기준.
  - 포인터: 기존 드래그 래치(`petPointer`) + `classifyClick`. 단일 클릭: `click` 클립 + (compact → pin 토글, full·minimal → `gateway.openPanel()`). 더블 클릭: `gateway.togglePanel()`. 드래그: `drag` 클립 + lifted + `startDragging()`. 우클릭: `showPetMenu()`.
  - Compact: 호버하면 펼치고, 포인터가 떠나고 6초 뒤 접는다(pin이면 유지). `autoOpenCrossed`면 6초 펼친다(D1). 카드를 클릭하면 `openPanel()`.
  - 리셋(engine `window_reset` 이벤트)을 감지하면 `happy` 1회 + reset 상태 4초.
  - 크기: 루트의 `ResizeObserver`가 (드래그 중이 아니면) `gateway.fitOverlay(size, biteRect)`를 부르고, 반환된 placement로 `biteSide`를 정한다. 걷는 동안 창 크기가 바뀌지 않도록 걷기 여유(compact 34px)는 항상 포함한다.
  - Minimal: tightest나 refreshing이 바뀔 때 `updateTray(trayStatus(...))`를 부른다. 다른 스타일에서는 부르지 않는다(트레이는 네이티브가 숨긴다).
  - 말풍선: 기존 `SpeechBubble` + `bubblePolicy`를 유지하고 `bubblesEnabled`를 따른다. 토큰 색으로만 다시 스타일하고, 측정 영역에 포함한다.
- **GOTCHA**: 렌더러는 패널 표시 여부를 캐시하지 않는다(invariant). 열기는 `openPanel`, 토글은 `togglePanel`만 쓴다. `fitOverlay` 응답이 오기 전에도 레이아웃이 깨지지 않도록 기본 placement(right/up)를 둔다.
- **VALIDATE**: 컴포넌트 테스트(fake timers): 단일/더블 클릭 분기, 호버 해제 6초 뒤 접힘, 자동 펼침, 드래그 중 `fitOverlay` 미호출, minimal에서만 `updateTray`.

#### Task D7: Popover.svelte + HostSection.svelte
- **IMPLEMENT**: Popover artboard 그대로. 헤더의 Bite 36px(mood), ✕ → `hidePanel()`. 로딩 스켈레톤, provider 타일(데이터/노트/명령 `<code>`), 호스트 타일 3개 + 디스크 목록, `Refresh now`(선택된 provider 전부 `refreshProvider`), `Settings`(뷰 전환). 높이가 바뀌면 `resizePanel`(기존 경로). 네이티브가 높이를 줄였으면 `overflow-y: auto`로 내부 스크롤.
- **VALIDATE**: Popover-Variants 5상태(1 PROVIDER, 2 · CODEX SIGN-IN NEEDED, 3 · CRITICAL/STALE/NO QUOTA, OFFLINE · DARK, FIRST LAUNCH · LOADING)의 텍스트 검증.

#### Task D8: SettingsView.svelte + Switch + Segmented
- **IMPLEMENT**: Settings artboard 그대로.
  - Desktop style 카드 3개(`aria-pressed`) → `desktopStyle`.
  - Providers: 행 3개. 순서는 선택 순서 다음에 미선택 provider. 드래그 핸들 `⋮⋮`로 재정렬(HTML5 drag 이벤트), `Alt/Option + ↑/↓`로도 재정렬. 스위치: 마지막으로 남은 선택은 `aria-disabled`(opacity .45), 미설치 provider는 `Not installed` 힌트·off·disabled. 힌트: 연결됨 `Connected · {plan}`, Antigravity 연결됨 `Signed in with Google`, auth `Sign in needed`, 미설치 `Not installed`.
  - `Model group` 행(Antigravity 선택 시에만) → 하위 목록(snapshot `groups`). 선택한 그룹에 ✓(#0066cc). 저장한 뒤 `refreshProvider('antigravity')`를 한 번 호출한다.
  - Display: Show usage as(Remaining/Used), Appearance(Auto/Light/Dark). Alerts: Notifications, Include other providers. Bite: Let Bite wander, Speech bubbles. General: Open at login(autostart가 unavailable이면 disabled + 기존 진단 문구), Show / hide(라벨), Version `{currentVersion}` + 상태(updatePresentation의 기존 문구 재사용: `Up to date`, 업데이트가 있으면 행이 `Install {version}` 버튼이 된다). `Quit CacheBite` → `quit()`.
  - 저장에 실패하면 기존 `settingsSaveFailed` 문구를 보인다.
- **GOTCHA**: 순서 변경은 `withPrimary`가 아니라 `moveProvider`(배열 재배열, 비어 있지 않음 보장)로 한다. 펫 선택기가 없어지므로 "펫과 primary는 서로 독립" invariant는 자동으로 지켜진다.
- **VALIDATE**: 마지막 provider를 끌 수 없음, 순서 변경 저장 값, 키보드 재정렬, 그룹 변경 시 refresh 1회, 미설치 행.

#### Task D9: App.svelte 재작성 + v1 컴포넌트 삭제
- **IMPLEMENT**: `?window=overlay`는 `OverlayStage`, `?window=panel`은 `Popover`/`SettingsView`. 기존 store 배선(providers, settings, interaction, notification, update, Phase 3의 host metrics 폴링)과 진단 문구는 유지한다. `appearance`로 `data-theme`를 정한다. Files to Change의 삭제 목록을 지우고 미사용 import·테스트를 정리한다.
- **GOTCHA**: App.test.ts(1400줄)는 v1 DOM에 묶여 있다. 재작성하되 기존 행동 테스트(시작 실패, 저장 실패 문구, 알림 권한, 단축키 진단, 업데이트 상태)는 새 DOM으로 옮겨 유지한다. 커버리지 80% 게이트를 지켜야 한다.
- **VALIDATE**: `pnpm test:coverage` 전 항목 ≥80%.

### Milestone E — E2E

#### Task E1: 렌더러 E2E 1/2/3 변형
- **ACTION**: `tests/e2e/renderer.spec.ts`(`renderer-server.spec.ts`가 v1 셀렉터를 쓰면 함께).
- **IMPLEMENT**: 스타일 3 × providers 1/2/3에서 오버레이에 선택한 모든 provider의 값(Compact는 펼친 카드)과 CPU/RAM/Disk가 렌더되는지, 팝오버 5상태, Settings 화면 진입을 검증한다. 실제 엔진에서만 확인할 수 있는 것도 넣는다: Compact 카드와 팝오버 콘텐츠가 뷰포트 밖으로 넘치지 않음(`getBoundingClientRect`), 줄바꿈 금지 요소가 한 줄(`offsetHeight` 비교), `word-break: keep-all` 계산값.
- **VALIDATE**: `pnpm test:e2e:renderer` 녹색.

#### Task E2: 전체 게이트
- **VALIDATE**: 아래 Validation Commands 전부.

---

## Testing Strategy

### Unit Tests
| Test | Input | Expected Output | Edge Case? |
|---|---|---|---|
| settings v7→v8 | v7 JSON | 값 보존, compact/auto/wander true, 펫 bite | |
| settings v6 double→v8 | primary codex, double | [codex, claude], remaining | |
| place_toward_center 좌하 | 앵커 좌하 | Right/Up, 작업 영역 안 | |
| place_toward_center 공간 부족 | 오른쪽 여유 < 폭 | Left로 flip | ✓ |
| place_toward_center 양쪽 부족 | 작업 영역 < 폭 + 앵커 | margin 8 clamp | ✓ |
| 음수 좌표 모니터 | work_area.x = -1920 | 정상 배치 | ✓ |
| grow_toward_center 우상 | 접힌 창이 우상 | 오른쪽 변·윗변 고정 | |
| snap_to_corner | 23px / 25px | 붙음 / 그대로 | ✓ |
| allowlist | panel에서 open_panel | 거부 | ✓ |
| 트레이 문자열 | 9자 title, `\n` 포함 | 거부 | ✓ |
| usageModel healthy n=3 | artifact 값 | `19%`, `Claude · weekly` | |
| usageModel mixed n=2 | Codex auth | Full 노트 `Sign in to Codex` | |
| usageModel 100% | used 100 | `Limit reached · resets in …` | ✓ |
| biteMotion 경계 | position=min | walk_left 0회/10,000 | ✓ |
| biteMotion 무작위 1,000 | 시드 고정 | zone 이탈 0, 걷기 거리 > 0 | ✓ |
| autoOpenCrossed | 79→81, 85→91 | true | |
| hostModel null | cpu null | `—` | ✓ |
| classifyClick | 200ms 간격 | double | |

### Edge Cases Checklist
- [ ] 모든 provider에 데이터가 없음(첫 실행) → sleep, `Checking…`
- [ ] 선택한 provider가 미설치 → 표시에서 제외, 전부 제외되면 첫 선택 유지
- [ ] 작업 영역보다 큰 팝오버 → 높이 축소 + 내부 스크롤, 폭 유지
- [ ] DPI 변경·모니터 분리 → 재배치
- [ ] 모션 줄이기 → 정지 프레임, 걷기 없음, 카드 fade
- [ ] Linux 트레이 클릭 미전달 → Bite 클릭으로 팝오버
- [ ] 호스트 값 누락 → `—`

---

## Validation Commands

### Static Analysis
```bash
pnpm check
pnpm lint
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-features -- -D warnings
```
EXPECT: 오류 0

### Unit Tests
```bash
pnpm vitest run src/lib/state src/lib/motion src/lib/interaction src/lib/components
cargo test --manifest-path src-tauri/Cargo.toml --all-features window:: store::
```
EXPECT: 전부 통과

### Full Test Suite
```bash
pnpm test:ci
cargo test --manifest-path src-tauri/Cargo.toml --all-features
python3 scripts/build-pet-packages.py && git status --short src-tauri/resources/pets  # 다시 생성해도 변경 없음
```
EXPECT: 커버리지 ≥80%, 회귀 없음

### Browser Validation
```bash
pnpm test:e2e:renderer
pnpm dev   # /?window=overlay&fixture=e2e&style=compact&providers=3&scenario=mixed 등
```
EXPECT: artboard와 같은 화면(artifact를 옆에 띄워 놓고 비교)

### Manual Validation
- [ ] `pnpm tauri dev`: 세 스타일을 바꿔 보고, Bite를 화면 네 모서리와 중앙에 두었을 때 카드와 팝오버가 화면 안쪽으로 열림
- [ ] 보조 모니터(음수 좌표)와 DPI 125/150%에서 같은 확인
- [ ] Minimal: Windows 툴팁 숫자, macOS 메뉴 막대 숫자, 새로고침 중 아이콘 회전
- [ ] Full: 모서리 24px 안에서 놓으면 붙음
- [ ] 모션 줄이기를 켜고 정지 프레임 확인
- [ ] 한국어 시스템 로캘에서도 줄바꿈이 artboard와 같음

---

## Acceptance Criteria
- [ ] 모든 Task 완료, Validation Commands 통과
- [ ] 렌더러 E2E 1/2/3 변형 통과, 커버리지 ≥80%
- [ ] 치수·색·문구·상태가 artboard와 일치(수동 비교 체크리스트)
- [ ] Bite가 어디에 있든 카드와 팝오버가 작업 영역 밖으로 나가지 않음
- [ ] `pickNextClip`/`walkTarget` 테스트: 경계에서 벽 쪽 걷기 0회, 걷기 거리 > 0, 무작위 1,000회에서 홈 존 이탈 0

## Completion Checklist
- [ ] 새 명령 3개가 NativeCommand·allowlist·두 핸들러 분기·AppGateway·fixtureGateway에 모두 있음
- [ ] 렌더러에 자격증명·계정 식별자·경로가 없음(트레이 문자열 포함)
- [ ] `console.*`, TODO, `test.skip`, `.only` 없음
- [ ] v1 컴포넌트와 테스트 삭제, 미사용 export 없음
- [ ] PRD Phase 5 상태 갱신, Phase 6로 넘길 문서 항목 목록 작성

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| macOS에서 투명 창 + `windowEffects`에 `macOSPrivateApi`가 필요 | M | 팝오버 블러 없음 | 없어도 CSS 반투명이 남는다(PRD 허용 범위). 켜야 한다면 배포 제약을 확인한 뒤 제품 오너에게 묻는다 |
| Windows acrylic이 둥근 모서리(24px)와 맞지 않음 | M | 모서리에 사각 블러가 보임 | Windows 11 DWM 모서리 라운딩이 적용되는지 확인하고, 안 되면 panel 효과를 끄고 CSS만 쓴다 |
| Compact 펼침 시 오버레이 창 크기 변경으로 깜빡임 | M | 시각적 결함 | `fit_overlay`에서 크기와 위치를 한 번에 적용하고, 렌더러는 응답을 받은 뒤 펼침을 보인다 |
| App.test.ts 재작성으로 커버리지 하락 | H | CI 실패 | Milestone C의 순수 모델 테스트로 커버리지를 먼저 확보한 뒤 App 테스트를 줄인다 |
| 87프레임 × 384px 번들 크기 | L | 설치 파일 수 MB 증가 | palette PNG(`palette_frame`)로 저장 |
| Linux AppIndicator 트레이 클릭 미전달 | M | Minimal에서 트레이로 열 수 없음 | Bite 클릭 경로가 있어 기능 손실은 없다 |

## Notes
- Phase 6로 넘길 것: CLAUDE.md 불변식 재작성("Ring mode…", "Each ring carries…", "Pet selection…"은 삭제 또는 교체, 새 명령 3개·트레이·배치 규칙 추가), `docs/ui-contract.md`, `docs/architecture.md`, 네이티브 E2E 1/2/3, `get_history` 존폐.
- PRD Open Question인 Antigravity 15분 자동 호출 위험은 이 Phase와 무관하게 열려 있다.
