# M5 작업 로그 — 챕터 2: 지상 공사장 (v0.5.0-m5)

> 시작·완료: 2026-12-16 · 버전: `v0.5.0-m5` (`package.json` `0.5.0`)
> 스토리 방향은 [`docs/story.md`](story.md), 이전 기록은 [`docs/m4-worklog.md`](m4-worklog.md).

## 범위 (요약)

1. **다중 챕터 캠페인 기반**: `ch1`(지하) → `ch2`(지상 공사장) 2챕터 6스테이지. 전역 순차 해금, 챕터별 스테이지 선택 페이지(←→ 카드 이동, ↑↓/◀▶ 챕터 전환), 클리어 시 같은 챕터 다음 스테이지로 자동 이동·챕터 마지막 클리어 시 다음 챕터 첫 스테이지로 저장 위치 이동.
2. **챕터 2 — 지상 공사장 (3스테이지)**
   - `CH.2-01 멈춘 공사장` (테마 `surface`, 스윙): 지하에서 올라온 지상 공사장. 크레인·철골·미완성 구조물 사이를 후크로 건너며 경비 드론·포탑·크롤러·나방과 전투. 표지판/단말기로 "무엇을 짓고 있었나"를 암시.
   - `CH.2-02 철골 상승` (테마 `steel`, 전투): 미완성 고층 철골 골조를 여러 층 위로 올라가는 무대. 앵커 체인·표면 후크·경비 드론/포탑/크롤러/나방. "관리 범위 외 생명 반응" 로그로 희망 결말 복선.
   - `CH.2-03 감독기계의 자리` (테마 `steel`, 보스): 철골 상층부 아레나의 보스 "철골 감독기계"(HP 30). 격파 후 챕터 2 클리어.
3. **새 적 — 경비 드론 (`drone`)**: 호버 비행 정찰/사격 로봇. HP 3, 경량 후크 부착 가능, 접촉 피해 0. 190px 내 + 홈 반경 290px 내에서 어그로, 약 88px 거리·38px 상공 유지하며 조준한 `bolt` 발사체(126px/s, 피해 1)를 1.8초 재장전으로 발사. 시야(LOS) 필요, 벽 뒤/사거리 밖에서는 발사하지 않음.
4. **환경 서사 트리거 (`lore`)**: 표지판(`sign`)·단말기(`log`)를 지날 때 한 번만 하단 패널에 짧은 문구 표시. `lore` 효과음 추가(총 27종). 위험/사망 리스폰 후에는 재표시하지 않고, 전체 리셋(`R`/처음부터 다시)에서만 다시 무장.
5. **보스 변형 (`steelSupervisor`)**: 기존 보스 AI/아레나 계약을 공유하되 `BossSpawn.kind`로 표시 이름·팔레트·장식(안전모·위험 줄무늬·경광등) 분기. HP 30.
6. **테마 렌더링**: `surface`(흐린 지상·먼 스카이라인·타워크레인 실루엣·콘크리트/강철 타일), `steel`(노을빛 철골 골조 실루엣) 월드 배경과 타일 팔레트, 공사장용 부서지는 철판/가드레일, 노출 철근 위험 타일, 현장 표지판/단말기 소품.
7. **문서·버전·검증**: `0.5.0`/`0.5.0-m5`, 타이틀 푸터 `M5 CHAPTER 2 · 지상 공사장`, 전체 테스트 30개 파일 461개 통과, 타입 검사·완주 봇 검증, 문서용 스크린샷 `docs/images/m5-*.png`.

## 파일 계획 / 변경

```text
src/gameplay/level/types.ts        EnemyType + 'drone', BossKind, BossSpawn.kind?, LoreTrigger, LevelData.lore?
src/gameplay/combat/state.ts       ProjectileSnapshot.kind + 'bolt', SimEvent + lore
src/gameplay/combat/enemies.ts     drone 설정·AI, EnemyProjectileSpawn.kind + 'bolt'
src/gameplay/combat/boss.ts        BossEntity.kind, BOSS_DISPLAY_NAMES, bossKindOf/getBossDisplayName
src/gameplay/Simulation.ts         lore 트리거 판정/이벤트/리셋, LORE_TRIGGER_HALF_*
src/gameplay/campaign/stages.ts    ChapterId/StageId 확장, CHAPTERS/ALL_STAGES/CHAPTER2_STAGES, 챕터 헬퍼·전역 해금
src/gameplay/campaign/progress.ts  챕터 인식, 챕터 완료 시 다음 챕터 첫 스테이지로 저장 위치 이동
src/gameplay/level/ch201Level.ts   CH.2-01 멈춘 공사장 (서브에이전트 A)
src/gameplay/level/ch202Level.ts   CH.2-02 철골 상승 (서브에이전트 B)
src/gameplay/level/ch203Level.ts   CH.2-03 감독기계의 자리 (64×24 보스 아레나, HP 30)
src/render/themes.ts               테마 팔레트/배경 CSS/절차적 지상·철골 배경 (신규)
src/render/StageRenderer.ts        테마 배경/타일/위험/장애물, 경비 드론/볼트, lore 소품·패널, 보스 변형 연출
src/scenes/StageScene.ts           테마 전달, lore 이벤트, 보스 이름 동적 토스트, 챕터 클리어 오버레이
src/scenes/StageSelectScene.ts     챕터 페이지(↑↓/◀▶), 챕터 클리어/잠김 표시, 전역 클리어 수
src/scenes/SlotSelectScene.ts      전역 6스테이지 클리어 수·부제 갱신
src/scenes/TitleScene.ts           M5 푸터
src/core/audio/AudioService.ts     'lore' 효과음 (총 27종)
tests/m5-systems.test.ts           드론 AI/발사체/후크, lore, CH.2-03 아레나/보스 변형 (13개)
tests/m5-themes.test.ts            테마 팔레트/배경/구분 (4개)
tests/ch201Level.test.ts / ch201-completion.test.ts / helpers/ch201-route.ts   (27+3개, 서브에이전트 A)
tests/ch202Level.test.ts / ch202-completion.test.ts / helpers/ch202-route.ts   (25+3개, 서브에이전트 B)
tests/stages.test.ts, progress.test.ts, boss.test.ts, audio.test.ts, combatLevel.test.ts, swingLevel.test.ts  갱신
docs/m5-worklog.md, README.md, docs/design.md, docs/story.md, CREDITS.md, docs/images/m5-*.png
```

## 캠페인 계약 (`stages.ts` / `progress.ts`)

- `ChapterId = 'ch1' | 'ch2'`, `StageId = 'ch1-01'..'ch2-03'`, `StageTheme += 'surface' | 'steel'`.
- `CHAPTERS = [ch1(3), ch2(3)]`, `ALL_STAGES` = 챕터 순서로 평탄화. 기존 `CHAPTER1_STAGES`/`CHAPTER1_LABEL` 유지 + `CHAPTER2_STAGES`/`CHAPTER2_LABEL`.
- `ChapterDef { id,index,label,clearTitle,stages }`. 헬퍼: `getChapterDef`, `getChapterIndex`, `getNextChapterId`, `getNextStageId`(같은 챕터 내), `isStageUnlocked`(ALL_STAGES 전역 순차), `getClearedStageCount(cleared, stages=ALL_STAGES)`, `isChapterCleared`.
- `recordStageClear`: 현재 스테이지 챕터 기준 `chapterComplete/clearedCount`; 같은 챕터 다음 스테이지가 있으면 `progress.stageId=nextStageId`; 챕터 마지막이면 다음 챕터 첫 스테이지로 `chapterId/stageId` 이동(`ch1-03 → ch2-01`, 마지막 챕터 `ch2-03`은 그대로). `nextStageId`는 챕터 내 다음만(없으면 null). `checkpointId=null`.
- `recordCheckpoint`/`enterStage`: 스테이지의 챕터 ID를 progress에 기록. 구 `ch1-01` 체크포인트 별칭(`cp1`/`cp2` → `cp-combat-1`/`cp-combat-2`) 유지.
- `resolveStageId`: 요청/저장 스테이지가 해금 상태일 때만 선택, 아니면 `ch1-01`.
- 레거시 세이브 호환: `clearedStages`에 챕터 마지막 스테이지가 기록됐지만 진행 포인터가 다음 챕터로 이동하지 않은 저장은 스테이지 선택에서 다음 챕터를 바로 연다. 세이브 스키마는 v1 그대로(`progress.chapterId`에 `'ch2'` 기록 가능).
- `StageSelectScene`: `initData.slotId`; 시작 챕터는 `progress.chapterId`(없으면 스테이지의 챕터). `←→` 카드 이동, `↑↓` 챕터 전환, 챕터 페이지 우측 `◀ n/총 ▶` 마우스 클릭 가능. 카드 3개는 중앙 정렬 레이아웃. 챕터 클리어/잠금 배지, 헤더 클리어 수는 `/ALL_STAGES.length`(6). `←→ 선택 · ↑↓ 챕터 · Enter/A 시작 · Esc/B 타이틀`.
- `SlotSelectScene`: 전역 클리어 수 `/6`·부제 갱신. `StageScene`: `stageDef.theme` 배경 전달, 동적 챕터 클리어 제목/힌트(`챕터 N 클리어!`, 다음 챕터 해금 안내), 보스 격파 토스트에 `getBossDisplayName` 사용. `TitleScene` 푸터 `M5 CHAPTER 2 · 지상 공사장`.

## 경비 드론 / 발사체 계약

- `EnemyType += 'drone'`, `ENEMY_CONFIGS.drone = { halfW:7, halfH:6, maxHp:3, grapple:'light', guarded:false, contactDamage:0, moveSpeed:36, aggroRange:190 }`.
- 드론 AI (`updateDrone`):
  - 비어그로: 홈 주변 사인파 호버(진폭 10/6px), `fireTimer >= 0.45` 유지, `idle`.
  - 어그로: `player.alive && dist(enemy,player) <= 190 && dist(player, home) <= 290`. 플레이어 쪽 좌우로 약 88px 떨어진 상공(홈 기준 y-38 + 사인파 ±5, 목표 x/y는 홈 기준 ±159/–90..+70로 clamp)으로 이동.
  - 조준선: `raycastSolid`로 muzzle(enemy.x, enemy.y+1) → 플레이어. 벽에 막히면 `fireTimer >= 0.33`만 유지하고 발사하지 않음(`chase`).
  - `fireTimer` 0.7초 초기값에서 감소, 0.28초 이하 `windup`, 0이면 `bolt` 생성(속도 126, 반경 2, 피해 1, TTL 2.6) 후 `recover` 0.18초 + 재장전 1.8초. 명중/피격은 기존 Simulation 발사체 파이프라인 공용.
  - 피격/경직 시 기존 stunned 이동(자유 호버 감속)으로 후크 집게에 끌려옴. `EnemyProjectileSpawn.kind = 'spore' | 'bolt'`, `ProjectileSnapshot.kind += 'bolt'`.
- 렌더러: 트윈 로터·장갑 포드·청록 바이저·호박색 하부 이미터·경광등·windup/재장전 연출, 볼트는 청록/백색 다트+호박 꼬리.

## 환경 서사(lore) 계약

- `LoreTrigger { id, x, y, kind:'sign'|'log', text }`; x,y는 체크포인트처럼 서 있는 플레이어 중심 높이. `LevelData.lore?`.
- `Simulation`: `LORE_TRIGGER_HALF_W/H = 24`px. 살아있는 동안 겹치면 런당 1회 `{type:'lore', id, kind, text, x, y}`. `triggeredLore` Set은 `respawnAtCheckpoint`(위험/사망)에서 유지, `resetRun`/스테이지 시작에서 초기화.
- `StageScene`: `lore` 이벤트 → `audio.play('lore')`, `view.showLore(text, kind)`.
- `StageRenderer`: `sign`(게시판+기둥) / `log`(단말기 받침+청록 화면) 소품을 모든 트리거 위치에 정적 소품처럼 그림. `showLore`는 하단 조작 안내 위(y=214, 보스전은 y=160)에 `표지판/단말기 · 문구` 패널을 4.3초 표시 후 페이드.
- 사용 문구 5개: CH.2-01 표지판 `관리 시설 확장 현장 — 관리 범위 확대`·로그 `작업 로그: 지하 보호 구역 공사 완료. 지상 출입 제한.`, CH.2-02 로그 `작업 로그 — 관리 범위 외 생명 반응 감지. 공사 중단.`·표지판 `상층부 — 관리자 외 접근 금지`, CH.2-03 표지판 `관리 시설 확장 — 사용 승인 대기`.

## 테마 렌더링 계약

- `themes.ts`: `RUINS_THEME`/`CORE_THEME`(+기존 동일), `SURFACE_THEME`(회색 콘크리트·강철, 흐린 하늘), `STEEL_THEME`(푸른 철골·노을), `getThemeColors`, `themeBackgroundCss`, `drawThemeBackdrop`.
- `StageRenderer(scene, level, stageLabel, theme?)` — `StageScene`가 `stageDef.theme` 전달. 기존 `theme` 미지정 시 `level.boss ? core : ruins`.
- `surface`: 하늘 밴드·저해 높은 태양·구름·미완성 스카이라인·타워크레인 실루엣(마스트/지브/카운터지브/행거/후크)·현장 펜스. `steel`: 인디고→녹슨 노을 하늘·낮은 태양·원시 스카이라인 골조(층/기둥)·크레인·비계 대각 브레이싱.
- 신규 테마는 체커보드 대신 배경 위 12% 오버레이 + 그리드 50%, 타일에 볼트·패널 이음·녹 자국. `Breakable`은 surface/steel에서 코루게이트 철판+위험 줄무늬 배리케이드, `Hazard`는 노출 철근/파손 거더 스파이크.
- 보스 변형: `getBossDisplayName`("이끼 수호기계"/"철골 감독기계")를 HP 바 이름·격파 토스트에 사용. `steelSupervisor`는 안전모(노란 헬멧+챙), 흉부/견갑 위험 줄무늬, 견갑 경광등 오버레이.

## CH.2-01 멈춘 공사장 계약 (`src/gameplay/level/ch201Level.ts`)

- **무대**: 120×34 타일(1920×544px), 테마 `surface`, 종류 `swing`. `hookPickup`·보스 없음. 스폰/체크포인트 4곳: `start(40,469)` → `cp1(648,437)` → `cp2(1160,405)` → `cp3(1672,213)`.
- **동선**: 좌하단 발굴장 → 3타일 입구 함정 → 붕괴 데크 하부 표면 후크 + 앵커 A0 → 테라스 T1/cp1 → 갭 B 4앵커 체인 → 중앙 작업장 T2/cp2·로그 → 나방·크롤러·2단 유인 포탑 초소 → 함정 C 3앵커 상승 → 철골 타워 데크/cp3 + 드론 2기 → 크레인 앵커 F1→F2 → 고층 철골 승강구 골 `(116,7)`.
- **앵커 10개**(행 우선=경로 순서): `A0(37,22)`, `A1(54,19)`, `A2(57,16)`, `A3(61,14)`, `A4(68,16)`, `D1(99,19)`, `D2(101,14)`, `D3(103,9)`, `F1(110,8)`, `F2(115,4)`.
- **적 7마리**(id 1~7): 입구 드론 `(240,420)`, T1 크롤러 `(784,441)`, 작업장 상공 나방 `(1272,320)`, 작업장 바닥 크롤러 `(1360,409)`, 발판 위 포탑 `(1448,342)`, 철골 데크 드론 2기 `(1712,170)`·`(1756,166)`.
- **위험 지대**: 바닥 row 33, 열 구간 `[19–21]`, `[25–37]`, `[52–69]`, `[98–102]`, `[112–118]`.
- **lore 2개**: 표지판 `ch2-01-sign` `(88,469)` `관리 시설 확장 현장 — 관리 범위 확대`; 단말기 `ch2-01-log` `(1208,405)` `작업 로그: 지하 보호 구역 공사 완료. 지상 출입 제한.`
- **포탑 시야 차단 빔**: 작업장 상공 너머로 포탑이 어그로를 걸지 못하도록 포탑 왼쪽에 매달린 철골 차폐 빔을 추가했다. 지상 루트와 유인 발판은 그대로 열려 있다.
- **테스트**: `tests/ch201Level.test.ts` 27개(구조·앵커·체크포인트·적·위험·lore·도달성) + `tests/ch201-completion.test.ts` 3개 = 30/30 통과.

### CH.2-01 완주 봇 (`createCh201Bot`, `tests/helpers/ch201-route.ts`)

- **기록**: **23.3667초 / 프레임 1443**(입력 1444프레임), 체크포인트 이벤트 `[1,2,3]` 순서 활성화, `playerHurt` 0·`playerDied` 0·리스폰 0, HP 5/5 유지, 골 이벤트 1회.
- **전투**: 적 7/7 처치, 히트 11회. 모멘텀 슬래시 처치 6회(id 1,2,3,4,6,7), 포탑 id 5는 차단 2회 → 가드 브레이크(2/1/1 대미지) 후 처치. 포탑 포자 1회는 명중 없이 흘림.
- **후크**: 부착 17회 = 표면 1회(붕괴 데크 하부 `(28,21)`) + 앵커 10회(경로 순서 A0→A1→A2→A3→A4→D1→D2→D3→F1→F2) + 적 집게 6회, 해제 17회, 점프 6회, 공중 대시 1회.
- **lore**: `ch2-01-sign`·`ch2-01-log` 모두 정확한 id/문구/좌표로 각 1회 발생.

## CH.2-02 철골 상승 계약 (`src/gameplay/level/ch202Level.ts`)

- **무대**: 104×46 타일(1664×736px), 테마 `steel`, 종류 `combat`. `hookPickup`·보스 없음. 체크포인트 5곳: `start(72,645)` → `cp1(456,613)` → `cp2(1064,437)` → `cp3(1528,293)` → `cp4(1432,101)`. 골은 F4 상단 `(99,6)`.
- **동선**: 시작 데크 D0 → 점프 + 갭 G0 위 슬래브 하부 표면 후크 → 하부 작업장(cp1·로그) → 앵커 상승 a1→a2→a3 → F2 중층(cp2) → F2 전투 → 갭 나방 + 앵커 상승 b2→b3 → F3 상부 비계(cp3) → 최종 체인 c1→c2→c3→c4 → F4 최상층 데크(cp4·표지판) → 골.
- **앵커 10개**(행 우선): `(88,2)`, `(80,8)`, `(83,12)`, `(92,14)`, `(88,16)`, `(89,20)`, `(65,24)`, `(87,25)`, `(61,30)`, `(59,35)`. 경로 별칭 `CH202_ROUTE_ANCHORS`: `a1(59,35)`, `a2(61,30)`, `a3(65,24)`, `b1(87,25)`, `b2(89,20)`, `b3(92,14)`, `c1(88,16)`, `c2(83,12)`, `c3(80,8)`, `c4(88,2)`.
- **적 8마리**(id 1~8): 크롤러, 포탑, 드론, 크롤러, 포탑, 나방, 드론, 드론. 크롤러 2기(작업장 바닥·F2 바닥), 포탑 2기(2타일 발판), 드론 3기(F2·F3·F4 앵커 근처 상공), 나방 1기(2차 상승 갭 위험 지대 상공).
- **위험 지대**: 바닥 row 45, 총 37타일 — 열 `15–24`(G0), `56–64`(1차 상승), `85–102`(2차 상승·우측 수직 함정).
- **lore 2개**: 단말기 `ch2-02-log` `(520,613)` `작업 로그 — 관리 범위 외 생명 반응 감지. 공사 중단.`; 표지판 `ch2-02-sign` `(1480,101)` `상층부 — 관리자 외 접근 금지`.
- **테스트**: `tests/ch202Level.test.ts` 25개(구조·앵커·체크포인트·적·위험·lore·체인 도달성) + `tests/ch202-completion.test.ts` 3개 = 28/28 통과.

### CH.2-02 완주 봇 (`createCh202Bot`, `tests/helpers/ch202-route.ts`)

- **기록**: **24.383초 / 프레임 1519**, 체크포인트 이벤트 1~4 순서 활성화, `playerHurt` 0·`playerDied` 0·리스폰 0, HP 5/5 유지, 골 이벤트 1회.
- **전투**: 적 8/8 처치, 히트 16회, 공격 18회. 모멘텀 슬래시 처치 6회(크롤러 2·드론 3·나방 1), 포탑 2기 모두 가드 브레이크 후 처치.
- **이동·후크**: 공중 대시 2회, 점프 3회, 부착 16회 = 표면 1회(슬래브 타일 `(23,31)`) + 앵커 9회 + 적 집게 6회, 해제 16회.
- **lore**: `ch2-02-log`·`ch2-02-sign` 모두 정확한 id/문구/좌표로 각 1회 발생.
- **참고**: 봇은 F2 발판에서 갭 나방을 처치한 뒤 공중에서 b2에 바로 부착해 경로 앵커 b1을 건너뛴다. b1은 레벨에 남아 있고, 레벨 테스트가 F2 끝에서 b1→b2→b3 체인이 도달 가능함을 검증한다.

## CH.2-03 감독기계의 자리 계약 (`src/gameplay/level/ch203Level.ts`)

- **무대**: 64×24 타일, 테마 `steel`, 종류 `boss`. 진입 안전 구역 + 단일 아레나.
- **보스**: `steelSupervisor` "철골 감독기계", HP 30, 스폰 `(648,294)`, `floorY=320`, 이동 범위 `272..944`. 기존 보스 AI/아레나 계약을 공유하고 안전모·위험 줄무늬·경광등 장식과 동적 이름/격파 토스트를 더한다.
- **구성**: 앵커 3개 `(22,7)`, `(32,7)`, `(42,7)`; 체크포인트 `start(56,309)`·`cp-boss(280,309)`; 입구 위험 갭 cols 13–14, row 23; 골 `(56,19)` 중심 `(904,312)`, 보스 격파 후 활성화.
- **lore**: 입구 표지판 `ch2-03-sign` `(136,309)` `관리 시설 확장 — 사용 승인 대기`.
- **테스트**: `tests/m5-systems.test.ts`의 CH.2-03 아레나·보스 변형 케이스 및 `tests/boss.test.ts` 갱신으로 검증.

## 진행 보드

| 작업 | 담당 | 상태 |
| --- | --- | --- |
| 코어: 드론 AI·bolt, 보스 변형, lore 타입/시뮬, 캠페인/진행 일반화 | 메인 | ✅ 완료 |
| `m5-systems.test.ts` (13개), `m5-themes.test.ts` (4개) | 메인 | ✅ 완료 |
| `stages/progress/boss/audio/combatLevel/swingLevel` 테스트 갱신 | 메인 | ✅ 완료 |
| `themes.ts` + StageRenderer 테마/드론/볼트/lore/보스 변형 | 메인 | ✅ 완료 |
| `ch203Level.ts` + 보스 변형 테스트 | 메인 | ✅ 완료 |
| StageSelect 챕터 페이지 / SlotSelect / StageScene / Title | 메인 | ✅ 완료 |
| CH.2-01 멈춘 공사장 무대·테스트·완주 봇 | 서브에이전트 A | ✅ 완료 (30/30, 23.3667초·피격/리스폰 0) |
| CH.2-02 철골 상승 무대·테스트·완주 봇 | 서브에이전트 B | ✅ 완료 (28/28, 24.383초·피격/리스폰 0) |
| 문서(README/design/CREDITS/story/m5 로그), 스크린샷, 최종 검증·배포 | 메인 | ✅ 완료 |

## 검증 (2026-12-16)

- **`npm.cmd test`**: **30개 파일, 461개 테스트 통과**.
  - 기존 24개 파일(381개)을 갱신(+5개)하고 신규 6개 파일 75개(`m5-systems` 13, `m5-themes` 4, `ch201Level` 27, `ch201-completion` 3, `ch202Level` 25, `ch202-completion` 3)를 더해 30개 파일 461개.
  - 기존 완주 봇(M1·M2·CH.1-02·CH.1-01) 모두 통과, CH.2-01/CH.2-02 완주 봇 추가.
- **`npm.cmd run typecheck`**: 통과(테스트 타입 내로잉 1건 수정 후).
- **완주 봇 검증**:
  - M1 스윙 무대 **8.82초**(리스폰 0).
  - M2 전투 무대 **13.00초**(처치 6·모멘텀 슬래시 5회·포탑 가드 브레이크·리스폰 0).
  - CH.1-02 스윙 무대 **14.97초**(체크포인트 3·리스폰 0, 표면 후크 1회+앵커 9회).
  - CH.1-01 확장 무대 **27.78초 / 1709프레임**(체크포인트 1~5 순서, 뿌리 2회 파괴=4타일, 후크 픽업 1회, 피격/사망/리스폰 0, 앵커 A1~A4, 적 6처치).
  - CH.2-01 멈춘 공사장 **23.3667초 / 프레임 1443**(입력 1444프레임) — 체크포인트 `[1,2,3]`, 적 7/7 처치, `playerHurt` 0·`playerDied` 0·리스폰 0, HP 5/5 유지, 부착 17회(표면 1·앵커 10·적 6), lore 2개 각 1회, 골 1회.
  - CH.2-02 철골 상승 **24.383초 / 1519프레임** — 체크포인트 1~4 순서, 적 8/8 처치, `playerHurt` 0·`playerDied` 0·리스폰 0, HP 5/5 유지, 부착 16회(표면 1·앵커 9·적 6), lore 2개 각 1회, 골 1회. (b1 생략 참고 사항은 위 계약 참조)
- **문서용 스크린샷**: `docs/images/m5-title.png`, `docs/images/m5-chapter2-select.png`, `docs/images/m5-ch201.png`, `docs/images/m5-ch202.png`, `docs/images/m5-boss.png`.

- **개발 서버 브라우저 검증 (서브에이전트, 64/64 PASS·페이지/콘솔 오류 0)**:
  - 타이틀 `M5 CHAPTER 2 · 지상 공사장`/`v0.5.0-m5`; 새 게임→슬롯 1→스테이지 선택에서 `←→` 카드, `↑↓` 챕터 전환, 마우스 `◀▶` 클릭(좌표 391,50/441,50) 동작. 챕터 2 잠금 상태(카드 3장 `잠김`, 배지 `잠김`, `클리어 0/6`), 잠긴 카드 Enter/클릭 시 진입 차단·`잠긴 스테이지입니다 — 이전 스테이지를 먼저 클리어하세요` 토스트 확인. 챕터 1 완료 시드(`cleared ch1-01..03`)에서 챕터 2 페이지 `2/2`, CH.2-01 `도전 가능`, 02/03 `잠김`, `클리어 3/6`; M4 구 세이브(`chapterId ch1`, `stageId ch1-03`, 챕터 1 완료)는 챕터 2 페이지로 바로 열림.
  - CH.2-01: `theme=surface`, 120×34(1920×544), 7적(드론3·크롤러2·나방1·포탑1), 실제 드론이 `kind:'bolt'` 발사. 표지판 패널 `표지판 · 관리 시설 확장 현장 — 관리 범위 확대`, 단말기 패널 `단말기 · 작업 로그: 지하 보호 구역 공사 완료. 지상 출입 제한.` 각 1회 표시·재통과 시 미반복. 깨끗한 타워 데크 컷 `m5-ch201.png`, 로그 패널 컷 `m5-ch201-lore.png`.
  - CH.2-02: `theme=steel`, 104×46(1664×736), 8적(드론3), 로그 `단말기 · 작업 로그 — 관리 범위 외 생명 반응 감지. 공사 중단.`/상층 표지판 `표지판 · 상층부 — 관리자 외 접근 금지` 표시 확인, F2 우측 절벽 컷 `m5-ch202.png`.
  - CH.2-03: 보스 이름 `철골 감독기계`·`30/30`, 격파 전 골 도달(`finished=false`), 입구 표지판 `표지판 · 관리 시설 확장 — 사용 승인 대기`(패널 y=164), 보스 컷 `m5-boss.png`. 제어 상태에서 실제 `KeyJ` 공격으로 격파→`철골 감독기계 격파! 골이 열렸습니다` 토스트→골 도달 시 `챕터 2 클리어!`·힌트 `Enter/A 스테이지 선택`·`clearedStages` 전 6개·`chapterId='ch2'`/`stageId='ch2-03'`/`checkpointId=null` 저장→Enter 후 챕터 2 페이지 `챕터 클리어!` 배지·전 카드 `클리어`·`클리어 6/6`.
  - 챕터 1→2 전환: CH.1-03 보스("이끼 수호기계") 격파→골에서 `챕터 1 클리어!`·힌트 `Enter/A 스테이지 선택 · 챕터 2 해금`·저장 `chapterId='ch2'`/`stageId='ch2-01'`/`clearedStages=['ch1-01','ch1-02','ch1-03']`→Enter 시 챕터 2 페이지에서 CH.2-01 `도전 가능` 확인.
- **프로덕션 프리뷰 검증 (10/10 PASS)**: `npm.cmd run build` 성공, `dist/assets/*.js`에 `__webgame` 미포함. 정적 프리뷰 200, 타이틀 `M5 CHAPTER 2 · v0.5.0-m5`, 개발 훅 `undefined`, 새 게임→슬롯→스테이지 선택 저장/잠금 차단, 시드 `ch2-01` 세이브로 이어하기→CH.2-01 진입·표지판 lore 패널 동작, 플레이 시간 저장, 네트워크 4xx 이상 0·페이지/콘솔 오류 0.
- **GitHub Pages 라이브 검증 (16/16 PASS)**: 커밋 `096f2c7` 푸시 → Actions run `49797308791` build/deploy 모두 success. <https://caffeinesongsari.github.io/WebGame2/?live=m5-…> 200, 개발 훅 없음, 새 게임→슬롯 1(빈 진행 저장)·챕터 2 잠금 카드 Enter/클릭 차단(저장 불변), 시드 v1 세이브(`ch2/ch2-03`, `clearedStages` 5개)로 이어하기→CH.2-03 진입·플레이 시간 5000ms 저장, 모든 요청 200·실패/페이지/콘솔 오류 0.
- **문서용 스크린샷 (`docs/images/`, 1280×720)**: `m5-title.png`, `m5-chapter2-select.png`, `m5-ch201.png`, `m5-ch201-lore.png`, `m5-ch202.png`, `m5-boss.png`.
