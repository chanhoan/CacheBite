# CacheBite UI 상태 계약 (UI Contract)

이 문서는 CacheBite v2 UI의 **구현 가능한 상태 계약**을 정의한다.
[architecture.md](architecture.md)의 정규화 스냅샷 모델과 새로고침/실패 정책을 전제로 한다.

> **단일 원본은 디자인 artifact다** — <https://claude.ai/artifact/FvHUSornvQ7TuJ9j3CqnsD>.
> 문구, 크기, 색, 상태 표(States), 배치(Placement), 모션(Motion-*) 아트보드가 기준이다.
> 이 문서에 옮긴 수치는 "artifact 값을 옮김"이며, 둘이 어긋나면 artifact를 따르고 이 문서를 고친다.

## 0. 핵심 결정 요약

| 결정 | 내용 |
| --- | --- |
| provider 선택 | Claude·Codex·Antigravity 중 **1~3개를 순서대로** 선택한다(빈 선택 불가). Settings에서 드래그 또는 `Alt/Option + ↑ ↓`로 정한 **첫 번째(최상단) provider**가 메인 한도다. Compact 캡슐·Minimal(빛·배지·트레이)·Bite 무드·알림(§7)이 이 첫 provider를 따르며, 데이터가 없으면 하위 provider로 대체하지 않고 첫 provider 상태를 그대로 표시한다. |
| 상태 구조 | **이중 축.** 5시간 창과 주간 창이 각각 독립 심각도를 가진다. 한 provider 안에서는 더 빠듯한 창(동률이면 주간)을 쓴다. 여러 provider를 함께 보여 주는 Compact 확장 카드 헤더·팝오버 헤더·D1 자동 펼침은 선택한 provider 전체의 **가장 빠듯한 한도(tightest)** 를 쓴다. |
| 색과 숫자 | 색은 항상 **쓴 비율**, 숫자는 `display_as`(남은/쓴 비율). 표시 선호는 수집·갱신·알림에 닿지 않는다. |
| Desktop style | Compact·Full·Minimal 세 가지(§4). 팝오버는 세 스타일이 함께 쓴다(§5). Minimal은 `Bite`(On desktop / Tray only)와 `Tray extra`(None / CPU / RAM / Disk) 두 하위 옵션을 가진다. |
| D1 자동 펼침 | 한도가 80%·90%를 처음 넘으면 Compact 카드가 6초 펼쳐진다. |
| D2 트레이 | Minimal에서만 트레이/메뉴 막대에 숫자를 비춘다. macOS는 메뉴 막대 템플릿 이미지(CoreText로 SF Pro 메인 숫자 + 작은 보조 숫자 합성), Windows는 작업 표시줄 안의 섬(`island`, 붙지 못하면 트레이 아이콘 + tooltip). `Tray extra`를 고르면 CPU/RAM/Disk 하나를 작고 흐린 숫자로 덧붙인다. 툴팁은 그대로다. |
| D3 포인터 | 단일 클릭 = 열기(Compact 카드 고정 / 팝오버 열기), 더블클릭 = 팝오버 토글, 우클릭 = 네이티브 메뉴. |
| D4 펫 | Bite 하나만 번들한다. 펫 선택기는 없다. |
| E2 데이터 없음 | 어떤 provider도 숫자가 없고 확인 중도 아니면 캡슐이 첫 provider 상태를 이름으로 보여 준다: `Claude · Sign in needed` / `Open for details`. 하나라도 확인 중이면 `Checking…`. |

## 1. 상태 모델

### 1.1 계층 구조

provider 하나의 표시 상태는 아래 값의 조합으로 완전히 결정된다. 선택한 provider마다 따로 계산한다.

```text
PetUiState
  system:  auth_required | unavailable | error | offline | loading | active
  stale:   boolean                       (active일 때만 의미 있음)
  session_sev: ok | warn | critical | exhausted | unknown   (5시간 창)
  weekly_sev:  ok | warn | critical | exhausted | unknown   (주간 창)
  pet_mood:    ok | warn | critical | exhausted             (파생값)
```

- `system`이 `active`가 아니면 숫자 대신 상태 안내를 표시한다(§5).
- `session_sev`, `weekly_sev`는 그 provider의 스냅샷에서 산출한다.
- Bite의 무드는 **첫 번째(최상단)로 선택한 provider의 더 빠듯한 창(`primaryLimit`)** 으로 정한다(§4.5). 최상단 provider에 데이터가 없으면 하위 provider로 대체하지 않고 `sleep`.

### 1.2 시스템 상태 목록과 의미

우선순위가 높은 순서대로 나열한다. 조건이 여럿 겹치면 위의 것이 이긴다.

| 상태 | 의미 | 진입 조건 |
| --- | --- | --- |
| `auth_required` | 그 provider의 자격 증명이 없거나 무효 | 수집기가 `CREDS_MISSING` 보고 |
| `unavailable` | CLI 미설치 또는 구독 쿼터 없음(`unavailable_reason`으로 구분) | 수집기가 `CLI_MISSING` 보고 (오류가 아님 — 아키텍처 원칙) |
| `error` | 스냅샷 없음 + 마지막 실패가 provider/파싱/내부 오류 | 스냅샷 만료 또는 부재 상태에서 `FETCH_FAIL(class != network)` |
| `offline` | 스냅샷 없음 + 마지막 실패가 네트워크 계층 | 스냅샷 만료 또는 부재 상태에서 `FETCH_FAIL(class == network)` |
| `loading` | 최초 조회 진행 중, 캐시 스냅샷 없음 | 앱 시작 직후에만. 백그라운드 갱신은 loading으로 전환하지 않는다 |
| `active` | 표시 가능한 스냅샷 보유 | `FETCH_OK` 또는 유효한 캐시 스냅샷 존재 |

`stale`은 독립 상태가 아니라 `active`의 데코레이터 플래그다:

- `fresh`: 스냅샷 나이 ≤ `FRESH_MAX_AGE_MIN`
- `stale`: `FRESH_MAX_AGE_MIN` < 나이 ≤ `SNAPSHOT_TTL_MIN` — 데이터는 계속 표시하되 캡처 시각을 노출
- 만료: 나이 > `SNAPSHOT_TTL_MIN` — 스냅샷을 버리고 마지막 실패 원인에 따라 `error`/`offline`으로 강등

### 1.3 사용량 심각도 (창별, 이중 축)

`used_percent`(0–100 클램프)만으로 결정되는 순수 함수다.

| 심각도 | 범위 | 의미 |
| --- | --- | --- |
| `ok` | 0 ≤ p < 70 | 여유 |
| `warn` | 70 ≤ p < 90 | 주의 — 소진이 가시권 |
| `critical` | 90 ≤ p < 100 | 임박 — 곧 차단됨 |
| `exhausted` | p ≥ 100 | 소진 — 리셋 대기 |
| `unknown` | 창 데이터 없음 (`session`/`weekly`가 optional) | 중립 표시, 무드 계산에서 제외 |

히스테리시스는 두지 않는다. 창 내 사용량은 단조 증가하고, 하락은 곧 리셋이므로 플래핑이 구조적으로 발생하지 않는다.

## 2. 상태 전환 기준

### 2.1 창별 심각도 전환

`SNAPSHOT_UPDATED` 이벤트마다 심각도를 재계산한다. 전환 자체는 순수 함수이고, **레벨이 변한 순간에만** 아래 이벤트를 방출한다.

| 방향 | 조건 | 방출 이벤트 |
| --- | --- | --- |
| 상승 (ok→warn, warn→critical, critical→exhausted, 건너뛰기 포함) | 새 p가 상위 구간 진입 | `SEV_RAISED(window, new_sev)` |
| 하락 (임의 레벨 → 하위 레벨) | 새 p가 하위 구간, 즉 창 리셋 발생 | `WINDOW_RESET(window)` |
| `resets_at` 도달 | 현재 시각 ≥ `resets_at` (스냅샷 갱신 전이라도) | `WINDOW_RESET(window)` — 표시만 낙관적으로 `ok`/`unknown` 처리, 다음 조회로 확정 |

### 2.2 시스템 상태 전환표

이벤트 정의:

| 이벤트 | 발생원 |
| --- | --- |
| `APP_START` | 앱 기동 |
| `FETCH_OK(snapshot)` | 수집 성공 |
| `FETCH_FAIL(class)` | 수집 실패. `class: network \| provider \| parse \| internal` |
| `CREDS_MISSING` | 자격 증명 브로커가 자격 증명 부재/무효 보고 |
| `CLI_MISSING` | 수집 경로 자체가 없음 (CLI 미설치 등) |
| `SNAPSHOT_EXPIRED` | 보유 스냅샷 나이 > `SNAPSHOT_TTL_MIN` |
| `MANUAL_REFRESH` | 사용자 새로고침 (디바운스 적용) |
| `SELECTION_CHANGED` | 선택한 provider 목록 변경 |

전환표 (행 = 현재 상태, 첫 매치 우선):

| 현재 \ 이벤트 | FETCH_OK | FETCH_FAIL(network) | FETCH_FAIL(기타) | CREDS_MISSING | CLI_MISSING | SNAPSHOT_EXPIRED |
| --- | --- | --- | --- | --- | --- | --- |
| `loading` | `active(fresh)` | `offline` | `error` | `auth_required` | `unavailable` | — |
| `active` | `active(fresh)` | `active` 유지 (stale은 나이로 결정) | `active` 유지 | `auth_required` | `unavailable` | 마지막 실패 class가 network면 `offline`, 아니면 `error` |
| `offline` | `active(fresh)` | `offline` | `error` | `auth_required` | `unavailable` | — |
| `error` | `active(fresh)` | `offline` | `error` | `auth_required` | `unavailable` | — |
| `auth_required` | `active(fresh)` | `auth_required` 유지 | `auth_required` 유지 | `auth_required` | `unavailable` | — |
| `unavailable` | `active(fresh)` | `unavailable` 유지 | `unavailable` 유지 | `auth_required` | `unavailable` | — |

부가 규칙:

- `APP_START`: 유효한 캐시 스냅샷이 있으면 `active`(stale 여부는 나이로), 없으면 `loading` 후 즉시 조회.
- `MANUAL_REFRESH`: 상태를 바꾸지 않고 조회만 촉발한다. 결과는 위 표의 `FETCH_*`로 처리된다.
- `SELECTION_CHANGED`: provider별 상태는 그대로 두고, 표시 행과 tightest만 새 목록으로 다시 도출한다. Claude·Codex actor는 선택과 무관하게 수집하고, Antigravity만 선택됐을 때 자동 갱신을 켠다(`apply_antigravity_schedule`).
- 실패 반복 시 재시도 간격은 아키텍처의 지수 백오프 정책을 따른다. UI는 백오프를 표시하지 않고 상태만 반영한다.

### 2.3 수집기 계약 확장 (UI-facing DTO)

이 계약이 성립하려면 정규화 서비스가 renderer에 다음을 추가로 제공해야 한다.
(스냅샷 원본 모델은 변경하지 않고, UI 전달 DTO에만 얹는다.)

```text
ProviderUiSnapshot = ProviderUsageSnapshot +
  unavailable_reason: optional (not_installed | not_signed_in)
  failure_class: optional (network | provider | parse | internal)
```

## 3. 5시간/주간 표시 우선순위

| 표면 | 규칙 |
| --- | --- |
| Compact 캡슐·Minimal 배지·트레이 | **첫 번째(최상단) 선택 provider**의 두 창 중 쓴 비율이 큰 한도(동률이면 주간). 최상단에 숫자가 없으면 하위 provider로 대체하지 않고 그 상태를 표시 |
| Compact 카드 헤더·팝오버 헤더·D1 자동 펼침 | 모든 선택 provider·창 중 **쓴 비율이 가장 큰 한도(`tightest`)** 하나. 동률이면 앞선 provider |
| Compact 카드·Full 열·팝오버 타일 | 둘 다 표시. 큰 숫자는 그 provider의 더 빠듯한 창(동률이면 주간) |
| 한 줄 표면 (말풍선, 이후 버전의 OS 알림) | 심각도가 높은 창 우선 → 동률이면 **5시간 창 우선** (더 빨리 변하고 즉시 행동 가능하므로) |

## 4. Desktop style (오버레이)

크기·문구는 artifact의 Style-*, Island, Shelf, Ambient 아트보드 값을 옮겼다.

### 4.1 Compact

- Bite(52 px) 옆 유리 캡슐. 캡슐은 Bite의 화면 중앙 쪽에 선다.
- 캡슐: 최상단 provider(`primaryLimit`) 숫자 + `{name} · {window}` / `{left|used} · resets in {time}`(aria `Main limit: …`). 최상단 provider가 stale/offline일 때만 숫자를 흐린다. provider가 2개 이상이면 provider별 점(최악 심각도, 데이터 없으면 회색).
- 상태별 대체 문구: 갱신 중 `Refreshing…`(스피너), 리셋 직후 4초 `{name} {window} reset` / `full again · just now`, 휴식 `All limits fine` / `Bite is napping`, 최상단 로딩 중 `Checking…`(스피너), 최상단 데이터 없음(E2) 최상단 provider 상태 / `Open for details`(스피너 없음).
- 카드(호버·클릭·D1 자동 펼침): 보이는 영역 52 + 2 + 300 = 354 px(가로 흔들림 방지를 위해 접힘·펼침 모두 84 + 2 + 300 = 386 px 고정 폭 유지, 빈 여백은 포인터 무시). provider별 미터와 호스트 요약. 제목은 `{lead} is almost out`(≥90%) / `is getting low`(≥70%) / `Plenty left`, 데이터 없음이면 캡슐과 같은 제목.
- 호버로 펼친 카드는 포인터가 떠나면 350ms 뒤 접힌다. 클릭으로 고정한 카드는 다시 클릭할 때까지 열려 있다.

### 4.2 Full

- provider별 열을 가진 위젯. 폭 220/240/360 px(1/2/3개). Bite(60 px)는 위젯 윗변을 걷는다.
- 열: 큰 숫자 = 그 provider의 빠듯한 창, 아래 두 창의 세로 캡슐. 로그인 필요·쿼터 없음은 열 안 문구로.
- 배너: 갱신 중, 리셋, 휴식. 3개일 때만 하단 `updated {age} ago`.
- 위젯을 화면 모서리 24 px 안으로 놓으면 모서리에 붙는다.

### 4.3 Minimal

- Bite(76 px)가 240 × 120 px 빛 안에 선다. 빛 색 = 최상단 provider(`primaryLimit`) 심각도, 리셋 직후 `reset`. 최상단 provider가 stale/offline일 때만 빛을 흐리고, 숫자가 없으면 빛·배지·트레이를 비운다.
- 배지는 한도가 **70% 이상 쓰였을 때만** 숫자를 보인다.
- 트레이(D2)가 같은 숫자를 비춘다. 트레이 클릭은 아이콘 옆에서 팝오버를 토글하고, 화면의 Bite가 `happy`로 반긴다(warn·critical 중엔 생략).
- **Tray only**: 화면에서 Bite를 숨긴다(단축키·전체 화면 해제로도 다시 나오지 않음). 트레이 클릭 시 Minimal의 빛·Bite가 팝오버 위에 붙은 한 장의 표면이 트레이 모서리에서 한 번에 펼쳐지고(macOS 아래로, Windows 위로) Bite가 바로 `happy`를 한다. 모션 줄이기면 펼침 없이 나타난다. 단축키는 이 모드에서 팝오버를 연다/닫는다. Linux는 트레이 클릭이 없어 무시한다.

### 4.4 포인터 (D3)

- 이동 거리 < `DRAG_THRESHOLD_PX`인 단일 클릭 → Compact는 카드 고정, Full·Minimal은 `open_panel`(열기 전용). 더블클릭과 구분하려고 `DOUBLE_CLICK_MS`만큼 기다린다.
- 더블클릭 → `toggle_panel`.
- 그 이상 이동 → 네이티브 드래그. 드래그 중 Bite는 `drag` 클립, 말풍선과 걷기는 멈춘다.
- 우클릭 → 네이티브 메뉴(`show_pet_menu`). 항목 동작은 전부 Rust가 처리한다.
- 전체화면 숨김 중에도 수집과 상태 계산은 계속된다.

### 4.5 Bite 모션과 홈 존

States 아트보드 "How a clip is picked" 순서를 따른다(`motion/biteMotion.ts`).

1. 클릭·드래그 → `click`·`drag` 즉시.
2. 최상단 provider 한도가 ≥ 90% → `critical` 반복. 무작위 없음.
3. 최상단 provider 한도가 ≥ 70% → `warn` 반복, 가끔 `sit`.
4. 갱신 → `nibble`, 리셋 → `happy` 한 번.
5. 그 밖에는 8–20초마다 가중 무작위: idle 35, sit 15, sleep 15, walk_left 10, walk_right 10, nibble 10, happy 5.
6. 5분 입력 없음 → 포인터가 움직일 때까지 `sleep`. 데이터가 없으면 처음부터 `sleep`.

홈 존: Compact는 캡슐 옆(간격 2→34 px), Full은 위젯 윗변(모서리에서 16 px 안), Minimal은 빛 안(양끝 12 px 안). 벽 쪽 걷기는 추첨에서 빠지고, 걷기 거리는 남은 공간으로 잘리며 `MIN_WALK_PX` 미만이면 걷지 않는다. 방향은 가운데 쪽으로 가중된다. `bite_wander`를 끄면 걷지 않는다.

### 4.6 모션 줄이기

시스템 "동작 줄이기"는 모든 클립을 정지 프레임으로 바꾸고, 걷기를 멈추고, 카드 펼침 애니메이션을 페이드로 바꾼다.

## 5. 공용 팝오버

- 폭 340 px. Bite(또는 트레이 아이콘) 옆에서 화면 중앙 쪽으로 열고, 작업 영역 안으로 뒤집기·클램프(8 px). 폭은 줄이지 않는다.
- 높이는 콘텐츠의 **원래 높이**를 재서 `resize_panel`로 보낸다. 창 높이를 재면 높이가 계속 커지는 래칫이 생긴다. 들어가지 않는 부분은 창이 스크롤한다.
- 구성: 제목·부제, provider 타일(큰 숫자, 두 미터, 리셋 시각, 상태 줄), 호스트(CPU/RAM/Disk, 볼륨별 상세), `Refresh now`, Settings, `✕`.
- 다섯 상태(Popover-Variants):

| 상태 | 제목 | 부제 |
| --- | --- | --- |
| 넉넉함 | `Plenty left everywhere` | `Updated {age} ago` |
| 빠듯함 | `{name} {window} is low` / `is almost out` / `Limit reached · resets in {time}` | `Updated {age} ago` |
| 섞임 | tightest 기준 제목, 타일마다 `Stale · {age}`·쿼터 없음 안내 | `Updated {age} ago` |
| 오프라인 | `You’re offline` | `Showing the last values · {age} ago` |
| 첫 실행 | `Checking your limits…` | `This takes a few seconds` |

- 숫자가 없는 타일은 안내 문구를 보인다: `Sign in to the {CLI} CLI` + 로그인 명령, 쿼터 없음 안내, 오류 안내(§1.2, `systemGuidance.ts`).
- 팝오버는 `✕`, 더블클릭, 트레이 클릭, 단축키로만 닫힌다. 포커스 이탈로 닫히지 않는다.

### 5.0 Settings 구성

Settings는 1080p에서도 한 화면에 들어오도록 상단 세그먼트로 세 페이지를 나눈다. 행·그룹 디자인은 그대로다.

| 탭 | 그룹 |
| --- | --- |
| Style | Desktop style, Minimal(Minimal일 때만: `Bite` On desktop / Tray only, `Tray extra` None / CPU / RAM / Disk), Display |
| Providers | Providers(순서·Model group), Alerts |
| General | Bite, General(Open at login, Show / hide, Version), `Quit CacheBite` |

### 5.1 업데이트 표시

업데이트 상태는 Settings의 **Version 행**에 둔다. `Up to date`, `Update available — {version}`(누르면 설치 후 재시작), `Update failed`(설치 버튼 없음). 실패해도 사용량 수집과 팝오버는 그대로 동작한다.

## 6. Bite 클립 계약

- 클립 11종을 이름으로 재생한다: `idle`, `walk_left`, `walk_right`, `sit`, `sleep`, `nibble`, `happy`, `click`, `drag`, `warn`, `critical`.
- `click`·`happy`·`nibble`은 한 번 재생하고 직전 반복 클립으로 돌아간다(`ONE_SHOT_CLIPS`).
- 동작 줄이기에서는 클립마다 정지 프레임(`stillIndex`)을 보인다.
- manifest는 `idle`만 필수다. 선언되지 않은 클립은 `idle`로 대체한다. 패키지는 `scripts/build-pet-packages.py`가 소스 시트에서 만든다.

## 7. 말풍선과 알림 규칙

### 7.1 말풍선 (MVP)

말풍선은 **상태 교차 이벤트에서만** 발화한다. 상시 표시 요소가 아니다.

| 트리거 | 예시 문구 톤 |
| --- | --- |
| `SEV_RAISED(window, warn)` | "5시간 창 70% 사용했어요" |
| `SEV_RAISED(window, critical)` | "주간 한도가 거의 다 찼어요" |
| `SEV_RAISED(window, exhausted)` | "5시간 한도 소진 — 1시간 12분 후 리셋" |
| `WINDOW_RESET(window)` | "5시간 창이 리셋됐어요" |
| `auth_required` 진입 | "로그인이 필요해요" |
| `error/offline → active` 복구 | "다시 연결됐어요" |

규칙:

1. 첫 번째로 선택한 provider의 이벤트만 발화한다. 나머지는 설정의 보조 알림 옵션을 켰을 때만.
2. 중복 억제 키는 `(provider, window, severity)`. 같은 키는 해당 창이 리셋되기 전까지 재발화하지 않는다.
3. 동시 표시는 최대 1개. 새 이벤트가 오면 기존 말풍선을 교체한다. 교체 우선순위는 §3의 한 줄 표면 규칙을 따른다.
4. `BUBBLE_DISMISS_SEC` 후 자동 소멸. 클릭하면 즉시 소멸하고 패널을 연다.
5. 드래그 중, 전체화면 숨김 중에는 발화하지 않는다. **큐잉 없이 폐기한다** — 뒤늦은 알림은 오정보다.
6. 설정에서 말풍선 전체를 끌 수 있다.

### 7.2 OS 알림 (v1.1 — 규칙만 선정의)

- 대상: `SEV_RAISED(*, critical)`, `SEV_RAISED(*, exhausted)`, `auth_required` 진입만.
- 중복 억제와 첫 provider 한정 규칙은 말풍선과 동일.
- 기본값 꺼짐. 설정에서 켠다.

## 8. 구현 상수

모든 수치는 이름 있는 상수로 관리하고 사용자에게 노출하지 않는다. 색은 `src/lib/styles/tokens.css`의 `--cb-*` 변수가 단일 원본이다(artifact 값을 옮김).

| 상수 | 값 | 위치 |
| --- | --- | --- |
| 경고/위험 경계 | 70 / 90 % 사용 | `state/usageModel.ts` `level` |
| `FRESH_MAX_AGE_MIN` / `SNAPSHOT_TTL_MIN` | 20 / 30 분 | §2, 아키텍처 보존 정책 |
| `BUBBLE_DISMISS_MS` | 8000 | `interaction/bubblePolicy.ts` |
| `DRAG_THRESHOLD_PX` | 4 | `interaction/petPointer.ts` |
| `DOUBLE_CLICK_MS` | 300 | `interaction/petPointer.ts` |
| `RANDOM_WEIGHTS` | §4.5 | `motion/biteMotion.ts` |
| `PICK_INTERVAL_MS` | 8000–20000 | `motion/biteMotion.ts` |
| `IDLE_SLEEP_MS` | 5분 | `motion/biteMotion.ts` |
| `WALK_SPEED_PX_PER_MS` | 0.065 | `motion/biteMotion.ts` |
| `MIN_WALK_PX` | 8 | `motion/biteMotion.ts` |
| `AUTO_OPEN_THRESHOLDS` / `AUTO_OPEN_MS` | 80·90 % / 6000 | `motion/biteMotion.ts` (D1) |
| `PLACEMENT_MARGIN` | 8 px | `src-tauri/src/window/mod.rs` |
| `FULL_SNAP_THRESHOLD_LOGICAL` | 24 px | `src-tauri/src/refresh/placement.rs` |
| 트레이 문자열 상한 | title 8자, tooltip 64자 | `src-tauri/src/tray.rs` |

## 9. v2 범위

### 포함

- provider 1~3개 선택·순서, Antigravity 모델 그룹 선택
- Desktop style 3종, 공용 팝오버, 호스트 CPU/RAM/Disk
- Bite 클립 11종과 홈 존 모션, 동작 줄이기
- Minimal 트레이 미러, Settings Version 행의 업데이트
- 말풍선(§7.1), OS 알림(§7.2, 기본 꺼짐)

### 범위 밖

- 펫 선택기와 여러 펫(D4), 데스크톱 전체 배회
- 사용량 히스토리 화면(저장만 유지, IPC 없음)
- CacheBite 클라우드 동기화, 계정 시스템
- 토큰 집계 기반 사용량 추정(provider 계산값만 신뢰)

## 10. 검증 기준

- 모델: §1.3 경계값(69/70, 89/90), `primaryLimit`(최상단 고정·비폴백)·`tightest`·동률, 표면별 문구(데이터 없음 E2 포함) — `state/usageModel.test.ts`
- 재정렬 정책: 포인터 드래그 임계값·중앙선 판정·경계 클램핑·`Alt + ↑ ↓` 키 매핑 — `interaction/providerReorder.test.ts`
- 전환표: §2.2 모든 (상태 × 이벤트) 셀 — `state/domain.test.ts`
- 모션: 클립 우선순위, 벽 쪽 걷기 제외, 최소 걷기 거리, 홈 존 — `motion/biteMotion.test.ts`
- 배치: `place_toward_center`, `fit_keeping_anchor`, `snap_to_corner` — `src-tauri/src/window/tests.rs`
- 렌더러 E2E(`tests/e2e/renderer.spec.ts`): 스타일 3종 × provider 1/2/3, Compact 카드 354 px, 최상단 provider 고정(Compact·Minimal)과 카드 tightest 헤더, Settings 포인터 드래그·`Alt + ↑` 연속 재정렬, 오프라인 흐림, 첫 실행, Minimal 배지, 한국어 줄바꿈, 팝오버 5상태와 래칫 방지
- 네이티브 E2E(`tests/e2e/native.spec.ts`): 오버레이 시작, 창별 권한 양방향, `fit_overlay`·`update_tray` 입력 검증, provider 1/2/3 캡슐·타일, Full·Minimal 크기, Settings 업데이트 상태, credential-free production 구성
