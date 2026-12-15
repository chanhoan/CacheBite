<p align="center">
  <img src="docs/assets/logo.png" alt="CacheBite 마스코트 Bite" width="160" />
</p>

<h1 align="center">CacheBite</h1>

<p align="center">
  Claude · Codex · Antigravity 사용량과 이 PC의 CPU/RAM/Disk를 한눈에 보여주는 작은 데스크톱 펫, <b>Bite</b>입니다.<br />
  인증 정보는 로컬에서만 다루며, 현재 베타 버전으로 제공됩니다.
</p>

<p align="center">
  한국어 · <a href="README.en.md">English</a>
</p>

<p align="center">
  <img alt="베타" src="https://img.shields.io/badge/status-beta-orange" />
  <img alt="로컬 전용" src="https://img.shields.io/badge/privacy-local--only-success" />
  <img alt="Windows" src="https://img.shields.io/badge/platform-Windows-blue" />
  <img alt="macOS" src="https://img.shields.io/badge/platform-macOS-lightgrey" />
  <img alt="Linux" src="https://img.shields.io/badge/platform-Linux-yellow" />
  <img alt="Tauri 2" src="https://img.shields.io/badge/runtime-Tauri%202-24C8DB" />
</p>

<p align="center">
  <a href="#빠른-시작">빠른 시작</a> ·
  <a href="#cachebite-사용법">사용법</a> ·
  <a href="#데스크톱-스타일">데스크톱 스타일</a> ·
  <a href="#주요-기능">주요 기능</a> ·
  <a href="#업데이트">업데이트</a> ·
  <a href="#개인정보-보호">개인정보 보호</a> ·
  <a href="#베타-버전-상태와-제한사항">베타 버전 상태</a>
</p>

<p align="center">
  <img
    src="docs/assets/screenshots/hero.png"
    alt="Compact 캡슐과 Full 위젯, 세 제공자와 CPU/RAM/Disk를 보여주는 사용량 패널"
    width="960"
  />
</p>

---

## 빠른 시작

> **서명되지 않은 베타 버전 안내:** CacheBite 빌드에는 플랫폼 코드 서명이 적용되어 있지 않습니다. Windows에서는 SmartScreen 경고가 표시되며, macOS에서는 격리 속성을 해제하기 전까지 Gatekeeper가 DMG 실행을 차단합니다. Linux에서는 AppImage를 사용하며, 시스템에 WebKitGTK 4.1이 설치되어 있어야 합니다.

[GitHub Releases](https://github.com/chanhoan/CacheBite/releases)에서 최신 베타 버전을 다운로드하세요.

| 플랫폼 | 설치 파일 | 참고 사항 |
| --- | --- | --- |
| Windows | MSI 및 NSIS 설치 프로그램 | 업그레이드할 때는 기존 버전 위에 그대로 설치하세요. |
| macOS | 서명되지 않은 Universal DMG | Apple Silicon과 Intel에서 모두 쓰는 단일 파일입니다. 공증되지 않았습니다. |
| Linux | AppImage | WebKitGTK 4.1과 관련 데스크톱 구성 요소가 필요합니다. |

설치 전에 다운로드한 파일의 체크섬이 `SHA256SUMS.txt`와 일치하는지 확인하세요. 플랫폼별 설치 방법과 문제 제보 방법은 [docs/beta-testing.md](docs/beta-testing.md)에 있습니다.

이미 `v0.1.0-beta.4` 이상을 쓰고 있다면 앱 안에서 바로 업데이트할 수 있습니다. 자세한 내용은 [업데이트](#업데이트)를 참고하세요.

### 처음 실행하기 전에

- **Claude**: 이 컴퓨터에서 Claude Code에 로그인되어 있어야 합니다.
- **Codex**: `codex` CLI가 `PATH`에 있고 로그인된 상태여야 합니다.
- **Antigravity**: `agy` CLI가 `PATH`에 있고 **Google 계정으로** 로그인된 상태여야 합니다. API 키로 로그인하면 구독 할당량이 없으므로 사용할 수 없는 상태로 표시됩니다.
- 세 가지를 모두 쓸 필요는 없습니다. 쓰는 제공자만 켜면 됩니다. 로그인하지 않은 제공자는 데이터가 있는 것처럼 꾸미지 않고 상태(예: `Claude · Sign in needed`)를 그대로 보여줍니다.

---

## CacheBite 사용법

1. CacheBite를 실행하면 데스크톱에 Bite가 나타납니다. 원하는 곳으로 드래그해 옮길 수 있으며, 위치는 디스플레이별로 저장됩니다.
2. Bite를 **한 번 클릭**하면 사용량 패널이 열립니다. **더블 클릭**하면 패널을 열거나 닫습니다. 패널은 Bite 옆, 화면 중앙 방향으로 열립니다.
3. Bite를 마우스 오른쪽 버튼으로 클릭하면 `Show usage panel` / `Hide usage panel`, `Hide pet`, `Quit CacheBite` 메뉴가 열립니다.
4. 패널에는 선택한 제공자별로 5시간·주간 사용량과 리셋까지 남은 시간이 표시되고, 그 아래에 CPU·RAM·Disk와 디스크별 사용량이 표시됩니다. `Refresh now`를 누르면 바로 갱신합니다.
5. `Settings`는 **Style / Providers / General** 세 탭으로 나뉘며 다음을 바꿀 수 있습니다.
   - **Style**:
     - `Desktop style`: Minimal / Compact / Full
     - `Minimal` 하위 옵션: `Bite`(On desktop / Tray only — Tray only는 데스크톱 Bite를 숨기고 트레이·작업 표시줄에서만 엽니다), `Tray extra`(None / CPU / RAM / Disk — 메인 숫자 옆에 호스트 지표를 작게 덧붙입니다)
     - `Show usage as`(남은 비율 / 사용률), `Appearance`(Auto / Light / Dark)
     - `Bite`: `Let Bite wander`(돌아다니기), 말풍선
   - **Providers**: Claude·Codex·Antigravity 중 최대 3개를 켜고, 드래그(또는 `Alt + ↑ ↓` / macOS `Option + ↑ ↓`)로 순서를 바꿉니다. **첫 번째 제공자가 메인 한도**가 됩니다. Antigravity는 `Model group`에서 표시할 모델 그룹을 고릅니다.
   - **General**: 알림(`Notifications`, 다른 제공자 알림 포함 여부), 로그인 시 자동 실행, 단축키 상태, 버전 및 업데이트 확인

<p align="center">
  <img src="docs/assets/screenshots/panel.png" alt="사용량 패널: 제공자 3개와 CPU, RAM, Disk" width="320" />
  &nbsp;&nbsp;
  <img src="docs/assets/screenshots/settings.png" alt="설정 화면: 데스크톱 스타일, 제공자 선택과 순서, 표시 방식" width="320" />
</p>

Windows·Linux에서는 `Ctrl+Shift+H`, macOS에서는 `Cmd+Shift+H`를 누르면 어디서든 Bite를 숨기거나 다시 표시할 수 있습니다. 숨기면 패널도 함께 닫힙니다. `Minimal → Tray only` 모드에서는 이 단축키로 트레이/작업 표시줄 팝오버를 바로 열거나 닫습니다. 이 단축키는 고정되어 있습니다. 다른 앱이 이미 쓰고 있으면 설정 화면에 충돌을 표시하고, CacheBite는 계속 실행됩니다.

색은 항상 **사용한 비율**을 따르고, 숫자는 `Show usage as` 설정을 따릅니다. 사용률이 70% 이상이면 주황, 90% 이상이면 빨강입니다. Bite의 표정·Compact 캡슐·Minimal 배지/트레이는 **첫 번째로 선택한 제공자의 한도**를 따르고, 해당 제공자에 데이터가 없으면 잠듭니다.

---

## 데스크톱 스타일

| Compact | Full | Minimal |
| --- | --- | --- |
| <img src="docs/assets/screenshots/compact.png" alt="Compact: Bite 옆 캡슐" width="260" /> | <img src="docs/assets/screenshots/full.png" alt="Full: 제공자별 막대와 CPU/RAM/Disk 위젯" width="260" /> | <img src="docs/assets/screenshots/minimal.png" alt="Minimal: Bite와 작은 숫자 배지" width="180" /> |
| 첫 번째 제공자의 메인 한도를 캡슐로 보여주고, 마우스를 올리면 요약 카드로 부드럽게 펼쳐집니다. | 선택한 제공자의 5시간·주간 막대와 CPU/RAM/Disk를 위젯 하나에 모두 보여줍니다. 화면 모서리에 붙습니다. | Bite와 작은 배지만 남기거나 `Tray only`로 트레이에만 둡니다. macOS는 메뉴 막대 템플릿 이미지로, Windows는 작업 표시줄 섬(불가 시 트레이 아이콘·툴팁)으로 메인 숫자와 `Tray extra`를 표시합니다. |

선택한 제공자 수(1·2·3개)에 따라 Compact의 점, Full의 막대 칸, 패널의 카드 수가 함께 바뀝니다.

---

## 작동 방식

1. CacheBite는 이 컴퓨터에서 각 제공자의 사용량을 로컬로 수집합니다. 제공자마다 갱신 주기(15분)가 따로 돌기 때문에, 하나가 실패해도 나머지는 계속 갱신됩니다.
2. Rust 코어가 제공자별 응답을 공통 사용량 모델로 정규화하고, CPU·RAM·Disk를 직접 샘플링합니다.
3. Svelte 렌더러는 정규화된 상태만 받아 Bite, 캡슐/위젯, 패널, 설정 화면을 그립니다.
4. 말풍선과 알림은 원격 서비스가 아니라, 로컬에서 감지한 사용량 변화에 따라 동작합니다.

---

## 주요 기능

| 영역 | 기능 |
| --- | --- |
| 다중 제공자 | Claude·Codex·Antigravity 중 최대 3개를 골라 순서대로 표시합니다. Antigravity는 모델 그룹을 선택할 수 있습니다. |
| 호스트 리소스 | 이 PC의 CPU·RAM·Disk 사용률을 데스크톱과 패널에 보여주고, 패널에는 디스크별 사용량도 표시합니다. |
| 데스크톱 스타일 | Minimal(`On desktop` / `Tray only`)·Compact·Full 세 가지 스타일과 Light/Dark/Auto 테마를 지원합니다. |
| 사용량 패널 | 제공자별 5시간·주간 사용량, 리셋까지 남은 시간, 즉시 갱신, 탭형 설정(Style·Providers·General)을 제공합니다. |
| Bite | 첫 번째 제공자 사용량에 따라 표정이 바뀌고, 원하면 화면을 돌아다닙니다. 클릭·드래그·트레이 열기에 반응합니다. |
| 트레이 & 작업 표시줄 | Minimal 스타일에서 macOS 메뉴 막대와 Windows 작업 표시줄 섬에 메인 숫자와 선택 가능한 보조 호스트 지표(`Tray extra`: CPU/RAM/Disk)를 표시합니다. |
| 전역 단축키 | `Ctrl/Cmd+Shift+H`로 Bite를 숨기거나 다시 표시합니다(`Tray only`에서는 팝오버 토글). |
| 프레젠테이션 보호 | Windows에서 다른 앱이 전체 화면이면 Bite와 패널을 숨깁니다. 직접 숨긴 경우에는 전체 화면이 끝나도 다시 나타나지 않습니다. |
| 앱 내 업데이트 | GitHub Releases에서 서명된 업데이트 파일을 확인하고, 요청하면 설치 후 재시작합니다. |

---

## 업데이트

CacheBite는 GitHub Releases에 게시된 업데이트 매니페스트를 확인하고, 업데이터 서명이 맞는 새 빌드가 있으면 앱 안에서 알려줍니다.

- 실행 약 30초 후, 백그라운드에서 1시간마다, 패널을 열 때(최대 15분에 한 번) 자동으로 확인합니다.
- `Settings → General` 하단의 `Version` 줄에 상태가 표시됩니다. 새 빌드가 있으면 `Update available — <버전>`을 누르고 `Install and restart`로 설치합니다.
- 설치를 시작하면 현재 플랫폼용 파일을 내려받아 서명을 검증하고, 기존 빌드 위에 설치한 뒤 재시작합니다. 설정과 사용 기록은 유지됩니다. 실패하면 오류만 표시하고 현재 빌드는 그대로 둡니다.
- 채널은 실행 중인 버전에서 결정합니다. `0.2.0-beta.1` 같은 프리릴리스는 베타 릴리스를 확인하고, 정식 빌드는 안정 버전만 확인합니다.
- 앱 내 설치는 Windows에서 검증되었습니다. macOS·Linux용 파일도 게시되고 서명되지만, 실제 기기에서 교체하는 과정은 아직 검증되지 않았습니다.

렌더러는 업데이터와 직접 통신하지 않습니다. 확인, 다운로드, 서명 검증, 설치는 모두 Rust 코어에서 처리합니다.

---

## 개인정보 보호

> CacheBite는 제공자 인증 정보를 로컬에만 둡니다. CacheBite 서버를 거쳐 전송되는 정보는 없으며, 렌더러에는 정규화된 상태만 전달됩니다.

- CacheBite는 별도의 클라우드 서비스를 운영하지 않습니다.
- 인증 정보 접근, 사용량 수집, 갱신 일정, 저장은 Rust 코어에서 처리합니다.
- Codex와 Antigravity는 각 제공자의 공식 CLI(`codex`, `agy`)를 로컬에서 실행해 사용량을 읽습니다.
- 브라우저 쿠키를 읽지 않고, 인증 정보 파일은 읽기 전용으로만 다룹니다. 토큰 수로 할당량을 추정하지도 않습니다.
- 제공자의 원본 응답, 계정 식별자, 인증 정보 경로는 로그나 화면에 포함되지 않습니다.
- CPU·RAM·Disk 수치는 이 컴퓨터 안에서만 읽고 표시합니다.

---

## 베타 버전 상태와 제한사항

- 플랫폼 코드 서명이 적용되어 있지 않습니다. 업데이트 파일의 서명은 업데이터용이며, 플랫폼 코드 서명과는 다릅니다.
- 앱 내 업데이트는 Windows에서만 검증되었습니다.
- 전체 화면 감지는 Windows에서만 지원합니다. macOS·Linux에서는 설정 화면에 지원되지 않는 기능으로 표시됩니다.
- Linux에서는 Tauri가 트레이 클릭을 전달하지 않으므로 트레이 메뉴(Show / hide usage, Quit)만 쓸 수 있으며 `Tray only` 모드는 무시됩니다. 트레이를 표시할 인디케이터가 없는 환경에서는 트레이가 나타나지 않습니다.
- Antigravity 사용량은 Google 로그인일 때만 제공됩니다. `agy` CLI의 출력 형식이 바뀌면 일시적으로 오류로 표시될 수 있습니다.
- 펫 표시/숨기기 단축키는 고정되어 있습니다. 이미 다른 앱이 쓰고 있으면 사용할 수 없다고 표시합니다.
- v2부터 기본 펫은 Bite 하나입니다. 기존 Tabby·Corgi·Momo 패키지는 삭제하지 않고 `retired-pets/`로 옮겨 보관합니다.

---

## 릴리스 엔지니어링

- 태그를 푸시하면 플랫폼별 설치 파일, 체크섬, 서명된 업데이트 파일이 첨부된 GitHub 릴리스 초안이 만들어집니다.
- 릴리스 게시는 수동입니다. 초안 상태에서는 업데이터에 새 버전이 표시되지 않습니다.
- 릴리스를 게시하면 채널 매니페스트가 다시 만들어집니다. 게시하는 모든 릴리스가 `beta.json`을 갱신하고, `stable.json`은 프리릴리스가 아닌 버전을 게시할 때만 갱신됩니다.
- macOS는 하나의 Universal DMG로 배포됩니다.

---

## 라이선스

아직 프로젝트 라이선스가 정해지지 않았습니다. 라이선스가 추가되기 전까지 모든 권리는 저작권자에게 있습니다.
