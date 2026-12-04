# Implementation Report: Phase 4 — v2 디자인

## Summary
Claude Design artifact "CacheBite v2 UI"(https://claude.ai/artifact/FvHUSornvQ7TuJ9j3CqnsD)로 v2 화면 전체를 설계하고 제품 오너와 확정했다. v1의 틀(링, 240×240 창, 기존 펫 에셋)은 버렸고, Apple HIG/Liquid Glass 원칙으로 다시 디자인했다. 화면 구성은 Desktop style 3단계(Minimal·Compact·Full, 기본 Compact), 공용 팝오버, Settings, 상태·동작 규칙, 새 마스코트 Bite(애니메이션 클립 11종), 홈 존·배치 규칙이다. 코드는 바꾸지 않았다.

> **⚠️ Phase 5 구현 기준**: 이 artifact가 단일 원본이다. 치수·색·문구·상태·애니메이션·배치 규칙을 100% 그대로 구현한다. 바꾸려면 먼저 artifact를 고치고 승인을 받는다. 같은 경고를 PRD Phase 5와 artifact Brief 맨 위에도 적었다.

## Assessment vs Reality

| Metric | Predicted (Plan) | Actual |
|---|---|---|
| Complexity | Medium (프레임 14, 결정 4) | Large. 방향을 두 번 바꿨고, 최종 artboard 20개 |
| Files Changed | artifact 1 + PRD | artifact 1(파일 20 + asset 37) + PRD + 이 보고서 |

## 진행 경과
1. 계획대로 v1 링 확장안 → 제품 오너가 반려(링을 쓰기로 한 적 없음).
2. 펫 + 미니 카드 안 → 반려("위젯처럼 떠 있으면 난잡함"). 전면 리워크와 Apple 가이드 참고를 지시받음.
3. 콘셉트 A(Island)·B(Shelf)·C(Ambient) → 제품 오너가 세 가지를 모두 Settings에서 고르는 안을 제안. 3단계 스타일과 공용 팝오버로 확정.
4. 마스코트는 제품 오너가 다른 에이전트와 제작(키캡 몸통 Bite, 스프라이트 시트 87프레임 + 클립 manifest). 받은 파일을 asset으로 올려 반영.
5. 추가 요구 반영: 모든 클립을 무작위로 재생(심각도 클립만 조건부), 스타일별 클립 장면, 홈 존 이동 제약, 경계에서 제자리걸음 금지, 위치 기반 팝업 배치, 줄바꿈과 artboard 잘림 정리.

## 최종 artboard
| 구분 | Artboard |
|---|---|
| 방향 | Brief(구현 기준 경고 포함), Concept A/B/C(탐색 기록) |
| 컴포넌트 | Mascot(Bite, 클립 11종), Island(Compact), Shelf(Full), Ambient(Minimal), Popover |
| 스타일 | Style-Compact, Style-Full, Style-Minimal(macOS·Windows) |
| 화면 | Popover-Variants(5 상태), Settings |
| 규칙 | States & motion(클립 선택 규칙, 홈 존, 모션 줄이기, 상태 매트릭스), Placement |
| 애니메이션 | Motion-Compact, Motion-Full, Motion-Minimal(클립별 앱 반응) |

## Decisions (PRD Decisions Log에 기록)
- Desktop style 3단계, 기본 Compact / 상세는 공용 팝오버 하나
- 마스코트 Bite, 클립 11종 / 무작위 재생 + 심각도 클립(warn ≥70%, critical ≥90%)만 조건부
- 홈 존 안에서만 이동(Minimal은 빛 240px), 경계 쪽 걷기는 후보에서 제외, 중앙 가중치
- 팝업은 Bite 위치 기준으로 화면 안쪽으로 열고, 공간이 없으면 flip, 그래도 안 되면 작업 영역 안으로 clamp
- 기본 표기는 남은 비율, 색은 사용률 기준(Apple 시스템 컬러), 서체 Inter, UI 색은 Apple 중립
- Open Questions 해결: 펫 기분 기준, 펫 비중, 알림 기준

## Validation
| Check | Result |
|---|---|
| 브라우저 렌더 점검 | 전 artboard를 Chrome에서 열어 확인. 잘림 5곳(Full 위젯, Motion 4열, Settings·Popover 높이, Motion 걷기 자취)과 데이터 불일치 1곳(Minimal Windows)을 찾아 수정한 뒤 다시 확인 |
| 줄바꿈 | 전 artboard에 `word-break: keep-all`, `text-wrap` balance·pretty 적용. 팝오버 제목 꺾임, Settings 라벨 넘침, Brief 괄호 꺾임 수정 |
| 프라이버시 | 화면에 자격증명·계정 식별자 없음. 그룹 이름만 표시 |

## Phase 5로 넘기는 것
- PRD "Phase 5 필수 요구사항" 8개 항목(스타일, 팝오버, Bite 패키지, 클립 선택 규칙, 홈 존, Placement, 줄바꿈, 표기)
- Bite 원본 파일: 제품 오너의 `Downloads/CacheBite-Bite-preview.html`(스프라이트 시트 + manifest), `Downloads/Mascot.dc.html`. Phase 5에서 `resources/pets/bite` 패키지로 옮긴다.
- settings 스키마에 `desktop_style`을 추가해야 한다(Phase 1 v7 위에 기본값과 함께).
