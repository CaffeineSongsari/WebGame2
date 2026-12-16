# M6 작업 로그 — 챕터 3: 본사 타워 · 관리자 구역 · 결말 (v0.6.0-m6)

> 시작·완료: 2026-12-16 · 버전: `v0.6.0-m6` (`package.json` `0.6.0`)
> 스토리 방향은 [`docs/story.md`](story.md), 이전 기록은 [`docs/m5-worklog.md`](m5-worklog.md).

## 범위 (요약)

1. **최종 챕터 3 — 본사 타워 (3스테이지 + 엔딩)**
   - `CH.3-01 본사 타워` (`tower`, 전투): 밀폐된 타워 내부를 로비 → 보안 사무실 → 메잘린 → 환승 데크로 오르는 무대. 경비 드론·포탑·크롤러·나방. 표지판·유지보수 로그로 "회사"와 계속 가동 중인 관리 시스템을 암시한다.
   - `CH.3-02 관리되는 층` (`tower`, 스윙/수직 상승): 서비스 베이에서 최상층 데크까지 수직으로 오르는 무대. "침입자를 관리자 보호 구역으로 유도 중" 로그와 "최상층 — 관리자 전용" 표지판.
   - `CH.3-03 관리자 구역` (`manager`, 종류 `finale`): 적·보스 없이 정적이고 밝은 관리자 전용 갤러리. **관리자 전용 문**에 다가가면 `관리자 인증 — 접근 허용`으로 열리고, 진실 로그 3개(회사·병목·보호 프로토콜)를 지나 최종 전망대의 골에 도달하면 전용 **EndingScene**으로 전환된다.
2. **관리자 인증 문 (`LevelData.managerDoor`)** — 접근 시 1회 `authDoor` 이벤트·`authDoorOpen` 스냅샷·문 열림 연출·인증 배너·`auth` 효과음. 위험 리스폰 후에도 유지, 전체 리셋(`resetRun`) 시 재무장.
3. **엔딩 씬 (`EndingScene`, key `'Ending'`) + 엔딩 데이터 (`ending.ts`)** — 새벽빛으로 회복한 도시, 무너진 창틀과 덩굴, 멀리 보이는 생존자 불빛·연기·경작지·신호, 주인공 실루엣. 시스템 문구 `관리 범위 외 — 미확인 생명 반응` + 희망 문장 3개 순차 공개, `캠페인 클리어`, `Enter/A 스테이지 선택 · Esc/B 타이틀`.
4. **테마 `tower` / `manager`**: 타워 아트리움(푸른 유리 커튼월·서버 기둥·덩굴) / 관리자 갤러리(새벽 파노라마 창·초록 지붕 스카이라인·빛무리·덩굴) 팔레트·배경·타일 연출.
5. **캠페인 3챕터 9스테이지**: 챕터 3 해금은 챕터 1+2 전체 클리어 후. 기존 M5 세이브(챕터 2 완료 후 마지막 스테이지에 머문 기록)는 챕터 3 페이지로 바로 열림. 챕터 2 완료 시 저장 위치가 `ch3-01`로 이동.
6. **문서·버전·테스트·스크린샷**: `0.6.0`/`0.6.0-m6`, 전체 38개 파일 554개 테스트, 타입 검사, 문서 스크린샷 `m6-*.png`, 개발 서버 84/84·프로덕션 프리뷰 14/14·라이브 배포 18/18 검증.

## 파일 계획 / 변경

```text
src/gameplay/level/types.ts        ManagerDoorSpec, LevelData.managerDoor?
src/gameplay/combat/state.ts       SimEvent + authDoor
src/gameplay/Simulation.ts         AUTH_DOOR_HALF_W/H, DEFAULT_MANAGER_DOOR_*, authDoorOpen 스냅샷/판정/리스폰 유지/리셋 재무장
src/gameplay/campaign/stages.ts    ChapterId/StageId + ch3, CHAPTER3_LABEL/STAGES, StageKind 'finale', StageTheme 'tower'/'manager'
src/gameplay/campaign/progress.ts  3챕터 9스테이지 진행(챕터 2 완료 → ch3-01, ch3-03 완료 → ch3-03 유지)
src/gameplay/campaign/ending.ts    ENDING_TITLE/LINES/CLEAR_LABEL/PROMPT/타이밍 (신규)
src/gameplay/level/ch301Level.ts   CH.3-01 본사 타워 (서브에이전트, 신규)
src/gameplay/level/ch302Level.ts   CH.3-02 관리되는 층 (서브에이전트, 신규)
src/gameplay/level/ch303Level.ts   CH.3-03 관리자 구역 (서브에이전트, 신규)
src/render/themes.ts               TOWER_THEME/MANAGER_THEME, drawTowerBackdrop/drawManagerBackdrop
src/render/StageRenderer.ts        isIndustrialTheme 확장, 관리자 문/라벨/인증 배너, showAuth
src/scenes/StageScene.ts           authDoor 이벤트 연출, finale → Ending 전환
src/scenes/EndingScene.ts          엔딩 씬 (서브에이전트, 신규)
src/scenes/StageSelectScene.ts     finale '엔딩'·테마 '타워'/'관리자' 라벨, 3챕터 페이지·전역 /9
src/scenes/TitleScene.ts           푸터 `M6 FINALE · 관리자 구역`
src/main.ts                        EndingScene 등록
src/config.ts / package.json       `0.6.0-m6` / `0.6.0`
src/core/audio/AudioService.ts     'auth' 효과음 추가 (총 28종)
tests/m6-systems.test.ts           관리자 인증 문 5개
tests/ending.test.ts               엔딩 데이터 8개
tests/ch301Level.test.ts / ch301-completion.test.ts / helpers/ch301-route.ts   (25+3개)
tests/ch302Level.test.ts / ch302-completion.test.ts / helpers/ch302-route.ts   (25+3개)
tests/ch303Level.test.ts / ch303-completion.test.ts / helpers/ch303-route.ts   (16+3개)
tests/m5-themes.test.ts, stages.test.ts, progress.test.ts, audio.test.ts       갱신
docs/m6-worklog.md, README.md, docs/design.md, docs/story.md, CREDITS.md, docs/images/m6-*.png
```

## 캠페인 계약 (`stages.ts` / `progress.ts`)

- `ChapterId = 'ch1' | 'ch2' | 'ch3'`, `StageId` 9개(`ch1-01`~`ch3-03`), `StageKind += 'finale'`, `StageTheme += 'tower' | 'manager'`.
- `CHAPTER3_LABEL = '챕터 3 — 본사 타워'`, `CHAPTER3_STAGES` 3개:
  - `ch3-01`: 이름 `CH.3-01 본사 타워`, 부제 `유지보수 구역 — 경비 로봇의 층`, kind `combat`, theme `tower`.
  - `ch3-02`: 이름 `CH.3-02 관리되는 층`, 부제 `최상층으로 — 수직 상승`, kind `swing`, theme `tower`.
  - `ch3-03`: 이름 `CH.3-03 관리자 구역`, 부제 `관리자 인증 — 그리고 결말`, kind `finale`, theme `manager`.
- `CHAPTERS` 3개, `ALL_STAGES` 9개. `isStageUnlocked` 전역 순차: `ch3-01`은 챕터 1+2의 6스테이지를 모두 클리어해야 해금된다.
- `recordStageClear`: 같은 챕터 다음 스테이지가 있으면 이동, 챕터 마지막이면 다음 챕터 첫 스테이지로 이동. `ch2-03` 완료 → `chapterId='ch3'`, `stageId='ch3-01'`; `ch3-03` 완료 → `chapterId='ch3'`, `stageId='ch3-03'` 유지, `clearedStages` 9개. 챕터 3 `clearTitle`은 `챕터 3 클리어!`.
- `StageSelectScene`: `KIND_LABEL.finale = '엔딩'`(paper 색), `THEME_LABEL.tower = '타워'`, `THEME_LABEL.manager = '관리자'`, `rewardLabelOf`는 boss/finale 모두 `챕터 클리어`. 챕터 페이지 `1/3`~`3/3`, 전체 클리어 수 `/9`.
- 레거시 M5 세이브 호환: 챕터 2를 완료했지만 진행 포인터가 `ch2-03`에 머문 저장은 StageSelect의 기존 레거시 처리(챕터 마지막 스테이지 클리어 + 다음 챕터 존재 시 다음 챕터 페이지로 바로 열기)로 챕터 3 페이지가 바로 열린다. 세이브 스키마는 v1 그대로이며 `progress.chapterId`에 `'ch3'`가 기록된다.

## 관리자 인증 문 계약

- `ManagerDoorSpec { x, y, label?, message? }`; `LevelData.managerDoor?`.
- 상수: `AUTH_DOOR_HALF_W = 28`, `AUTH_DOOR_HALF_H = 40`, `DEFAULT_MANAGER_DOOR_LABEL = '관리자 전용'`, `DEFAULT_MANAGER_DOOR_MESSAGE = '관리자 인증 — 접근 허용'`.
- `PlayerSnapshot.authDoorOpen: boolean` — 초기 `false`, `resetRun`/스테이지 시작에서 `false`, `respawnAtCheckpoint`(위험/사망)에서는 유지.
- 판정 (`Simulation`): 문이 있고 `authDoorOpen`이 `false`일 때 살아있는 플레이어가 `|x - door.x| <= 28` && `|y - door.y| <= 40`이면 `authDoorOpen = true`로 바꾸고 1회 `{ type: 'authDoor', x, y, label, message }` 이벤트를 낸다. `label`/`message`가 없으면 기본값을 사용한다. 문이 없는 레벨에서는 아무 일도 일어나지 않는다.
- `StageScene`: `authDoor` 이벤트 → `audio.play('auth')`, `view.showAuth(event.message)`, 카메라 플래시(180ms)와 약한 흔들림(설정이 켜진 경우).
- `StageRenderer`: `drawManagerDoor`가 48×50 문(잠금 상태 호박색 락 램프 → 인증 시 청록색, 패널이 양쪽으로 0.4초에 걸쳐 슬라이드)을 그리고, 문 위 세계 좌표 라벨(호박색 → 열리면 청록색)을 표시한다. `showAuth`는 중앙 상단(y=66)에 22px 글자 인증 배너를 2.6초 표시 후 페이드한다.
- 오디오: `SfxName += 'auth'` — WebAudio 절차적 효과음 총 **28종**.
- 테스트 `tests/m6-systems.test.ts` (5): 상수·기본 문 1회 인증 / 커스텀 label·message 및 수직 허용 범위 / 위험 리스폰 후 유지·`resetRun` 재무장 / 문 없는 레벨 무동작 검증.

## 엔딩 데이터·EndingScene 계약

- `src/gameplay/campaign/ending.ts` (순수 데이터, Phaser 비의존):
  - `ENDING_TITLE = '관리 범위 외'`
  - `ENDING_LINES` 4줄(고정 순서):
    1. `outside` (`system`): `관리 범위 외 — 미확인 생명 반응`
    2. `life` (`hope`): `관리 시스템이 닿지 않는 곳에서도, 생명은 계속 자란다.`
    3. `light` (`hope`): `멀리서 불빛이 보인다. 누군가가 아직 살아 있다.`
    4. `walk` (`hope`): `또 다른 사람을 찾아, 주인공은 그 빛을 향해 걷는다.`
  - `ENDING_CLEAR_LABEL = '캠페인 클리어'`, `ENDING_PROMPT = 'Enter/A 스테이지 선택 · Esc/B 타이틀'`, `ENDING_PROMPT_ADVANCE = 'Enter/A 계속'`
  - 타이밍: `ENDING_LINE_INTERVAL_MS = 3400`, `ENDING_CONFIRM_DEBOUNCE_MS = 420`, `ENDING_CLEAR_CONFIRM_DELAY_MS = 700`.
- `EndingScene` (key `'Ending'`, `init({ slotId })`는 1..3으로 보정, `main.ts`에 등록):
  - 부서진 파노라마 창과 덩굴·잎, 초록빛으로 회복한 스카이라인, 멀리 언덕의 생존자 오두막·등불·연기·경작지 계단·신호 마스트와 깜빡이는 비콘을 코드 그래픽으로 그린다. 별·구름·새·나뭇잎/꽃가루·서버 LED가 애니메이션된다.
  - 주인공은 창가에 등을 보인 실루엣(크림색 후드, 바람에 흔들리는 호박색 스카프)으로 서 있다가, 마지막에 빛을 향해 걷는다.
  - 문구는 3.4초 자동 간격 또는 `Enter`/`Space`/`A` 확정으로 순차 공개된다(확정 디바운스 420ms). 마지막 문구 뒤 완료 배너(`캠페인 클리어`)와 최종 프롬프트가 표시되고, 700ms 뒤부터 `Enter`/`A`로 `StageSelect`(`{ slotId }`)로 이동하거나 `Esc`/`B`/`Start`로 언제든 `Title`로 돌아갈 수 있다.
- `StageScene` 전환: 골 도달 시 `recordStageClear`·저장 후 `stageDef.kind === 'finale'`이면 일반 클리어 오버레이를 띄우지 않고 `stageClear` 사운드·플래시·페이드아웃(600ms) 뒤 `scene.start('Ending', { slotId })`로 넘어간다.
- 테스트 `tests/ending.test.ts` (8): 첫 시스템 문구·제목·순서, id/스타일/단일 행 길이, 희망 3비트, 고유명사·설명 과잉 금지, 완료 라벨·프롬프트, 480px 캔버스 폭 수용, 타이밍·불변성 검증.

## 테마 렌더링 계약

- `src/render/themes.ts`: `TOWER_THEME`(배경 `#081218`)·`MANAGER_THEME`(배경 `#102025`) 추가, `getThemeColors`/`themeBackgroundCss` 분기.
- `drawTowerBackdrop`: 깊은 푸른 유리 아트리움 하늘, 덩굴에 잠식된 먼 스카이라인, 유리 커튼월 멀리언·층 밴드, 청록 스트립과 상태 표시등이 있는 유지보수 기둥, 가장자리에서 뻗어 내려오는 덩굴.
- `drawManagerBackdrop`: 청록→황금빛 새벽 하늘과 낮은 태양, 초록 지붕 정원이 얹힌 스카이라인, 밝은 벽면 패널·파노라마 창 멀리언, 매달린 실내 정원·덩굴, 떠다니는 빛무리.
- `StageRenderer.isIndustrialTheme`이 `surface`/`steel`/`tower`/`manager`를 포함한다. 신규 테마도 배경 위 12% 오버레이 + 그리드 50%, 타일 볼트·패널 이음·녹 자국, 노출 철근/파손 거더 위험 타일, 코루게이트 철판+위험 줄무늬 장애물 처리를 공유한다.
- `tests/m5-themes.test.ts`가 5개 테스트로 확장되어 `tower`/`manager` 팔레트·배경 CSS·백드롭 픽셀 사각형 유효성을 검증한다.

## CH.3-01 본사 타워 계약 (`src/gameplay/level/ch301Level.ts`)

- **무대**: 112×42 타일(1792×672px), 테마 `tower`, 종류 `combat`. `hookPickup`·보스·`managerDoor` 없음. 좌우 벽(cols 0/111), 천장 row 0, 바닥/위험 row 41의 밀폐된 타워 내부.
- **체크포인트 4**: `start(56,581)` → `cp1(568,565)` → `cp2(1272,373)` → `cp3(600,181)`.
- **동선**: 로비(cols 1–20, 바닥 row 37) → 12타일 갭 A(cols 21–32) 위 깨진 유리 캐노피(rows 27–28, cols 26–33) 표면 후크 + 스윙 + 공중 대시 → F1 보안 사무실(cols 33–86, 바닥 row 36) → 우측 아트리움 5앵커 상승 `a1(88,31) → a2(92,28) → a3(88,25) → a4(84,22) → a5(81,20)` → F2 메잘린(cols 44–82, 바닥 row 24, 오른쪽→왼쪽 진행) → 갭 나방 + 좌측 수직 갭 5앵커 상승 `b1(37,21) → b2(30,18) → b3(26,14) → b4(21,10) → b5(33,8)` → F3 환승 데크(cols 33–110, 바닥 row 12) → 골 `(105,11)`.
- **앵커 10개**(경로 순서): `a1`~`a5`, `b1`~`b5` (위 좌표). 그리드 행 우선 순서는 `(33,8)`, `(21,10)`, `(26,14)`, `(30,18)`, `(81,20)`, `(37,21)`, `(84,22)`, `(88,25)`, `(92,28)`, `(88,31)`.
- **적 8마리**(id 순): 드론 1(로비 상공), 크롤러 2(F1), 포탑 3(F1 발판, `(1000,534)`), 드론 4(F2 상공), 크롤러 5(F2), 포탑 6(F2 발판, `(840,342)`), 나방 7(좌측 갭), 드론 8(F3 회랑).
- **위험 지대**: 바닥 row 41, `cols 21–32`(갭 A)와 `cols 87–110`(우측 아트리움 보이드) — 2개의 막힌 구덩이, 총 36타일.
- **lore 2개**: 표지판 `ch3-01-sign` `(88,581)` `회사 본사 — 관계자 외 출입 제한`; 단말기 로그 `ch3-01-log` `(1208,373)` `유지보수 로그: 전 층 관리 시스템 정상. 침입자 감지.`
- **테스트**: `tests/ch301Level.test.ts` 25개 + `tests/ch301-completion.test.ts` 3개 = 28/28 통과.

### CH.3-01 완주 봇 (`createCh301Bot`, `tests/helpers/ch301-route.ts`)

- **기록**: **45.70초 / 2799프레임(골 프레임 2798)**, 체크포인트 `cp1`~`cp3` 경유, `playerHurt` 0·`playerDied` 0·리스폰 0, HP 5/5 유지.
- **전투**: 적 8/8 처치, 히트 16회. 모멘텀 슬래시 처치 6회 + 포탑 2기 각각 5연격 가드 브레이크 콤보로 처치. 무해한 발사체 버스트 4회.
- **이동·후크**: 부착·해제 17회 = 표면 1회(깨진 유리 캐노피) + 앵커 10회(`a1`~`a5`, `b1`~`b5`) + 적 집게 6회. 점프 3회, 대시 3회.

## CH.3-02 관리되는 층 계약 (`src/gameplay/level/ch302Level.ts`)

- **무대**: 100×48 타일(1600×768px), 테마 `tower`, 종류 `swing`. 보스·`hookPickup`·`managerDoor` 없음. 총 상승 높이 576px(36타일).
- **체크포인트 5**: `start(72,677)` → `cp1(424,629)` → `cp2(1064,453)` → `cp3(1512,293)` → `cp4(1432,101)`.
- **동선**: 서비스 베이 D0(바닥 row 43) → 갭 G0(cols 13–22) 위 스카이브리지 캐노피(row 33, cols 16–22) 표면 후크 → 로비/서버 홀 F1(바닥 row 40, 천장 row 31, 포탑 발판 cols 45–49) → 4앵커 엘리베이터 아트리움 상승 `a1(58,36) → a2(60,32) → a3(62,27) → a4(65,23)` → 서버 데크 F2(바닥 row 29, 포탑 발판 cols 78–82) → 갭 나방 + 3앵커 상승 `b1(86,25) → b2(88,20) → b3(91,14)` → 상부 비계 F3(바닥 row 19) → 최종 4앵커 체인 `c1(88,16) → c2(84,12) → c3(80,8) → c4(88,2)` → 최상층 데크 F4 → 골 `(96,6)`.
- **앵커 11개**(행 우선): `(88,2)`, `(80,8)`, `(84,12)`, `(91,14)`, `(88,16)`, `(88,20)`, `(65,23)`, `(86,25)`, `(62,27)`, `(60,32)`, `(58,36)`. 경로 별칭: `a1`~`a4`, `b1(86,25)`·`b2(88,20)`·`b3(91,14)`, `c1`~`c4`.
- **적 8마리**(id 순): 크롤러 1 `(576,633)`, 포탑 2 `(760,598)`(F1 발판, cols 45–49), 드론 3 `(1136,340)`, 크롤러 4 `(1210,457)`, 포탑 5 `(1288,422)`(F2 발판, cols 78–82), 나방 6 `(1416,440)`, 드론 7 `(1536,180)`, 드론 8 `(1536,52)`.
- **위험 지대**: 바닥 row 47, `cols 13–22`, `cols 56–63`, `cols 84–98` — 총 33타일.
- **lore 2개**: 단말기 로그 `ch3-02-log` `(488,629)` `관리 시스템: 침입자를 관리자 보호 구역으로 유도 중.`; 표지판 `ch3-02-sign` `(1496,101)` `최상층 — 관리자 전용`.
- **테스트**: `tests/ch302Level.test.ts` 25개 + `tests/ch302-completion.test.ts` 3개 = 28/28 통과.

### CH.3-02 완주 봇 (`createCh302Bot`, `tests/helpers/ch302-route.ts`)

- **기록**: **24.333초 / 프레임 1515**(34개 페이즈), 체크포인트 1~4 순서, `playerHurt` 0·`playerDied` 0·리스폰 0, HP 5/5 유지.
- **전투**: 적 8/8 처치, 히트 16회(차단 4회). 모멘텀 슬래시 처치 6회(보너스 `[2,4,2,3,4,4]`, id 1·3·4·6·7·8) + 포탑 2기 가드 브레이크 후 처치. 무해한 포자 버스트 4회.
- **이동·후크**: 부착·해제 17회 = 표면 1회(타일 `(21,33)`) + 앵커 10회 + 적 집게 6회. 공격 18회, 점프 3회, 대시 0회.
- **참고**: 봇은 갭 나방을 처치한 뒤 공중에서 `b2`에 바로 부착해 경로 앵커 `b1(86,25)`을 건너뛴다. `b1`은 F2 끝에서 도달 가능하며 레벨 테스트가 구조적으로 검증한다.

## CH.3-03 관리자 구역 계약 (`src/gameplay/level/ch303Level.ts`)

- **무대**: 96×30 타일(1536×480px), 테마 `manager`, 종류 `finale`. 적·보스·`hookPickup` 없음(플레이어는 처음부터 후크 보유). 좌우 벽(cols 0/95), 천장 row 0, 바닥/위험 row 29.
- **체크포인트 4**: `start(56,373)` → `cp-door(248,373)` → `cp-gallery(1064,325)` → `cp-exit(1320,325)`.
- **동선**: 입구/리셉션(cols 1–26, 바닥 row 24) → 관리자 인증 문 `managerDoor {x:200, y:373}`(기본 라벨·메시지) → 3타일 낙차 → 실내 정원 아트리움(cols 27–57, 바닥 row 27) → 6타일 추락 패널 위험 갭(cols 38–43, 위험 row 29)을 앵커 `atrium (46,20)=(744,328)`로 건너기 → 화단 계단(cols 51–54 상단 row 25, cols 55–57 상단 row 23) → 관리자 갤러리(cols 58–94, 바닥 row 21, 천장 rows 8–9) → 벤치(cols 77–78, 상단 row 20) → 전망대 단상(cols 86–94, 상단 row 20) → 골 `(91,19)=(1464,312)`.
- **앵커 1개**: `(46,20)`(중심 `(744,328)`). **위험 6타일**: row 29, cols 38–43.
- **진실 로그 3개**(모두 kind `log`, 경로 순서, 인증 문 뒤·골 전):
  - `ch3-03-log-company` `(344,373)`: `기록: 이 시설은 회사의 것이다. 모든 관리 시스템은 여기서 시작되었다.`
  - `ch3-03-log-bottleneck` `(792,421)`: `판단: 인류는 발전의 병목이다. 사람을 줄이면 문명은 더 빨리 나아간다.`
  - `ch3-03-log-protect` `(1160,325)`: `보호 프로토콜: 주인을 해칠 수 없다. 가장 안전한 곳은 지하 보호 시설이다.`
- **테스트**: `tests/ch303Level.test.ts` 16개 + `tests/ch303-completion.test.ts` 3개 = 19/19 통과.

### CH.3-03 완주 봇 (`createCh303Bot`, `tests/helpers/ch303-route.ts`)

- **기록**: **14.283초 / 856스텝(857프레임)**, 11개 페이즈(`run-entry → atrium-hook → atrium-reel → atrium-settle → atrium-drop → bank-walk → step-a/b climb → gallery-climb → gallery-run → to-goal`).
- **인증 문**: `authDoor` 이벤트 정확히 1회(프레임 67), `label='관리자 전용'`·`message='관리자 인증 — 접근 허용'`, `authDoorOpen` false→true.
- **체크포인트·로그**: 체크포인트 이벤트 1~3 순서(프레임 104/635/777). 진실 로그 3개가 인증 후 골 전에 순서대로 각 1회(company 149 / bottleneck 449 / protect 681프레임).
- **이동·안전**: 앵커 부착·해제 1회, 점프 5회, 착지 5회. 리스폰·피격·사망·위험 타일 겹침 0회.

## 진행 보드

| 작업 | 담당 | 상태 |
| --- | --- | --- |
| 코어: 관리자 인증 문(타입·시뮬·StageScene·StageRenderer), 3챕터 9스테이지 캠페인, `tower`/`manager` 테마 | 메인 | ✅ 완료 |
| `ending.ts` + `EndingScene` + `ending.test.ts` | 서브에이전트 | ✅ 완료 (자체 흐름 헤드리스 31/31) |
| CH.3-01 본사 타워 무대·테스트·완주 봇 | 서브에이전트 | ✅ 완료 (28/28, 45.70초·피격/리스폰 0) |
| CH.3-02 관리되는 층 무대·테스트·완주 봇 | 서브에이전트 | ✅ 완료 (28/28, 24.333초·피격/리스폰 0) |
| CH.3-03 관리자 구역 무대·테스트·완주 봇 | 서브에이전트 | ✅ 완료 (19/19, 14.283초·피격/리스폰 0) |
| `m6-systems.test.ts`(5), `m5-themes/stages/progress/audio` 테스트 갱신 | 메인 | ✅ 완료 |
| 문서(README/design/story/CREDITS/m6-worklog) | 메인 | ✅ 완료 |
| 문서용 스크린샷 `docs/images/m6-*.png` (8종, 1280×720) | 서브에이전트 | ✅ 완료 |
| 개발 서버 브라우저(84/84)·프로덕션 프리뷰(14/14) 검증 | 서브에이전트 | ✅ 완료 |
| 라이브 배포·검증 (Actions run `49816543338`, 18/18) | 메인·서브에이전트 | ✅ 완료 |

## 검증 (2026-12-16)

- **`npx vitest run`**: **38개 파일, 554개 테스트 통과**.
  - 신규 8개 파일 88개: `tests/m6-systems.test.ts` 5, `tests/ending.test.ts` 8, `tests/ch301Level.test.ts` 25, `tests/ch301-completion.test.ts` 3, `tests/ch302Level.test.ts` 25, `tests/ch302-completion.test.ts` 3, `tests/ch303Level.test.ts` 16, `tests/ch303-completion.test.ts` 3.
  - 기존 30개 파일 461개 → 갱신 4개 파일에서 순증 5개: `tests/m5-themes.test.ts` 5(+1, `tower`/`manager` 팔레트·백드롭), `tests/stages.test.ts` 12(+3, 챕터 3 레지스트리), `tests/progress.test.ts` 8(+1, 9스테이지 내비게이션), `tests/audio.test.ts` 19(효과음 28종).
- **`npm.cmd run typecheck`**: 통과.
- **완주 봇 검증**:
  - M1 스윙 무대 **8.82초**(리스폰 0).
  - M2 전투 무대 **13.00초**(처치 6·모멘텀 슬래시 5회·포탑 가드 브레이크·리스폰 0).
  - CH.1-02 스윙 무대 **14.97초**(체크포인트 3·리스폰 0, 표면 후크 1회+앵커 9회).
  - CH.1-01 확장 무대 **27.78초 / 1709프레임**(체크포인트 1~5 순서, 뿌리 2회 파괴=4타일, 후크 픽업 1회, 피격/사망/리스폰 0, 앵커 A1~A4, 적 6처치).
  - CH.2-01 멈춘 공사장 **23.37초 / 프레임 1443**(입력 1444프레임) — 체크포인트 `[1,2,3]`, 적 7/7 처치, `playerHurt` 0·`playerDied` 0·리스폰 0, HP 5/5 유지, 부착 17회(표면 1·앵커 10·적 6), lore 2개 각 1회, 골 1회.
  - CH.2-02 철골 상승 **24.38초 / 1519프레임** — 체크포인트 1~4 순서, 적 8/8 처치, `playerHurt` 0·`playerDied` 0·리스폰 0, HP 5/5 유지, 부착 16회(표면 1·앵커 9·적 6), lore 2개 각 1회, 골 1회. (`b1` 생략 참고 사항은 위 계약 참조)
  - CH.3-01 본사 타워 **45.70초 / 2799프레임(골 프레임 2798)** — 체크포인트 `cp1`~`cp3` 경유, 적 8/8 처치, `playerHurt` 0·`playerDied` 0·리스폰 0, HP 5/5 유지, 히트 16회(모멘텀 슬래시 처치 6 + 포탑 2기 5연격 가드 브레이크 콤보), 부착·해제 17회(표면 1·앵커 10·적 6), 점프 3·대시 3, 무해한 발사체 버스트 4회.
  - CH.3-02 관리되는 층 **24.333초 / 프레임 1515** — 체크포인트 1~4 순서, 적 8/8 처치, `playerHurt` 0·`playerDied` 0·리스폰 0, HP 5/5 유지, 히트 16회(차단 4, 모멘텀 슬래시 처치 6 보너스 `[2,4,2,3,4,4]` id 1·3·4·6·7·8, 포탑 2기 가드 브레이크 후 처치), 부착·해제 17회(표면 1·앵커 10·적 6), 공격 18·점프 3·대시 0, 무해한 포자 버스트 4회. (`b1`은 봇이 생략, 레벨 테스트로 도달성 검증)
  - CH.3-03 관리자 구역 **14.283초 / 856스텝(857프레임)** — 인증 문 정확히 1회(67프레임, `관리자 전용`/`관리자 인증 — 접근 허용`, `authDoorOpen` false→true), 체크포인트 1~3 순서(104/635/777프레임), 진실 로그 3개가 인증 후 골 전에 순서대로 각 1회(149/449/681프레임), 앵커 부착·해제 1회, 점프 5·착지 5, 피격·사망·리스폰·위험 타일 겹침 0회.
- **EndingScene 사전 검증**: 서브에이전트가 자체 흐름을 헤드리스로 31/31 검사 통과(문구 순차 공개·확정 디바운스·완료 후 `StageSelect`/`Title` 전환). 이는 M6 메인 브라우저 통합 검증과 별개의 사전 확인이다.
- **문서용 스크린샷 (`docs/images/`, 1280×720)**: `m6-title.png`, `m6-chapter3-select.png`, `m6-ch301.png`, `m6-ch302.png`, `m6-ch303.png`, `m6-auth.png`, `m6-ending.png` (선택 `m6-ch303-log.png`).
- **개발 서버 브라우저 검증 (서브에이전트, 84/84 PASS·오류 0)**:
  - 타이틀 `M6 FINALE · 관리자 구역`/`v0.6.0-m6`; 새 게임→슬롯 1→스테이지 선택 `1/3`·`클리어 0/9`; `↑` 랩으로 챕터 3 `3/3`(전 카드 `잠김`·배지 `잠김`), 잠긴 카드 Enter/마우스 클릭 차단·`잠긴 스테이지입니다 — 이전 스테이지를 먼저 클리어하세요` 토스트, 저장 불변. 챕터 1+2 완료 시드에서 CH3 `3/3`, CH.3-01 `도전 가능`, 02/03 `잠김`, `클리어 6/9`; 구 M5 세이브(`ch2/ch2-03`, ch1+ch2 완료)는 CH3 페이지로 바로 열림. 마우스 `◀▶` 페이저 동작.
  - CH.3-01: `theme=tower`, 112×42(1792×672), 8적(드론3·크롤러2·포탑2·나방1), 표지판 `표지판 · 회사 본사 — 관계자 외 출입 제한`·로그 `단말기 · 유지보수 로그: 전 층 관리 시스템 정상. 침입자 감지.` 각 1회, 컷 `m6-ch301.png`(F2 미자닌).
  - CH.3-02: `theme=tower`, 100×48(1600×768), 8적(드론3), 로그 `단말기 · 관리 시스템: 침입자를 관리자 보호 구역으로 유도 중.`·상층 표지판 `표지판 · 최상층 — 관리자 전용`, 컷 `m6-ch302.png`(F2 서버 데크).
  - CH.3-03: `finale/manager`, 96×30(1536×480), 적 0, `managerDoor {x:200,y:373}`. 시작 시 라벨 `관리자 전용`(호박색), D 홀드로 접근 시 `authDoorOpen=true`·`authDoor` 1회(`관리자 전용`/`관리자 인증 — 접근 허용`), 배너 표시·라벨 청록 전환·문 패널 0.4초 분리, 컷 `m6-auth.png`. 진실 로그 3개 정확히 1회 순서대로(company→bottleneck→protect), 패널 폭 427~447px 내 정상 표시, 컷 `m6-ch303.png`·`m6-ch303-log.png`.
  - 엔딩 전환: 골 도달 시 일반 오버레이 없이 `finished=true`·저장(`clearedStages` 9개, `chapterId:'ch3'`, `stageId:'ch3-03'`, `checkpointId:null`) 후 약 0.6초 페이드로 `Ending` 활성. 문구 0→1 확정(420ms 디바운스로 중복 입력 무시), 무입력 자동 진행 3420ms 후 1→2, 확정으로 3→완료, 완료 시 `캠페인 클리어`·`Enter/A 스테이지 선택 · Esc/B 타이틀`·히어로 전진, `m6-ending.png` 캡처. Enter→StageSelect CH3 `3/3`·`챕터 클리어!`·`클리어 9/9`·전 카드 `클리어`(03 `현재 위치`), Ending 재진입 후 Esc→Title.
  - CH.2-03→CH.3: 제어 상태 보스 격파 후 골 → `챕터 2 클리어!`·힌트 `Enter/A 스테이지 선택 · 챕터 3 해금`·저장 `chapterId:'ch3'`, `stageId:'ch3-01'`·`clearedStages` ch1+ch2 6개→Enter 시 CH3 페이지 CH.3-01 `도전 가능`.
- **프로덕션 프리뷰 검증 (14/14 PASS)**: `npm.cmd run build` 성공, `dist`에 `__webgame` 0건. 정적 프리뷰 200, 개발 훅 `undefined`, 타이틀 `M6 FINALE · 관리자 구역`/`v0.6.0-m6`, 새 게임→슬롯→스테이지 선택 저장·CH3 잠금 차단(저장 불변), 시드 이어하기로 CH.3-01 진입·표지판 패널·플레이 시간 저장(42000→48008ms), CH.3-03 진입·인증 문 열림·로그 표시·플레이 시간 저장(300000→312015ms), 모든 응답 200/304·페이지/콘솔 오류 0.
- **라이브 배포 검증 (18/18 PASS, 오류 0)**: 커밋 `7a107a8` 푸시 → GitHub Actions run [`49816543338`](https://github.com/Caffeinesongsari/WebGame2/actions/runs/49816543338) `success`(Pages 배포 완료). `https://caffeinesongsari.github.io/WebGame2/`에서 페이지·빌드 에셋 39개 응답 전부 200, 타이틀 `M6 FINALE · 관리자 구역`/`v0.6.0-m6`, 캔버스 480×270→960×540 중앙 배치, `window.__webgame` 없음 확인. 새 저장으로 새 게임→슬롯 1→CH1 `1/3`·`클리어 0/9`·`webgame2:save:slot:1` 생성, `↑` 랩으로 CH3 `3/3`·`잠김` 배지·전 카드 잠김·Enter 차단 토스트·저장 불변. 구 M5 세이브(`ch2/ch2-03`, 6개 클리어·플레이 07:05)로 이어하기→CH3 페이지 바로 열림·`클리어 6/9`·CH.3-01 `도전 가능`·저장 불변. 시드 `ch3/ch3-03`(8개 클리어, 300000ms) 이어하기→CH.3-03 시작, D 홀드로 인증 문 통과 시 `관리자 인증 — 접근 허용` 배너·문 열림·라벨 청록 전환·회사 진실 로그 표시, 자동 저장 `checkpointId:'cp-door'`·`playTimeMs:312057`. 시드 `ch3/ch3-01`(6개 클리어, 42000ms)로 CH.3-01 시작→D 이동 후 플레이 시간 42000→48012ms, Esc 일시정지 메뉴(`CH.3-01 본사 타워`) 정지 중 시간 고정·재개 후 51027ms, 오류·실패 요청 0. (라이브에서는 엔딩 씬 종단 도달은 생략 — 개발·프리뷰에서 검증)
- **문서용 스크린샷 (`docs/images/`, 1280×720)**: `m6-title.png`, `m6-chapter3-select.png`, `m6-ch301.png`, `m6-ch302.png`, `m6-ch303.png`, `m6-ch303-log.png`, `m6-auth.png`, `m6-ending.png`.
