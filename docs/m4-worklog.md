# M4 작업 로그 — 스토리 도입부 확정 & CH.1-01 앞부분 확장 (v0.4.0-m4)

> 시작: 2026-12-16 · 목표 버전: `v0.4.0-m4`
> 스토리 방향과 확정 설정은 [`docs/story.md`](story.md), 기존 M3 기록은 [`docs/m3-worklog.md`](m3-worklog.md).

## 범위 (요약)

1. 사용자 스토리 아이디어를 `docs/story.md`로 정리: 지하 폐허 → 하수도 → 지상 공사장 → 본사 타워 → 관리자 구역, 고유명사 없는 담백한 정보, 희망적 결말.
2. **CH.1-01 앞부분 확장**: '튜토리얼' 표기 없이 후크 없이 시작 → 이동/점프/공격으로 뿌리 장애물 파괴/대시로 붕괴 구간 통과 → 관리 로봇 잔해 옆 **후크 부품 획득** → 앵커 점등 → 낮은 앵커·릴·스윙·연속 후킹 → 언덕 위 T2 → 기존 전투 무대로 자연 연결.
3. 기존 M2 전투 무대(`createCombatLevel()`, 72×30)는 테스트·완주 봇 보존을 위해 그대로 두고, 캠페인 `ch1-01`만 새 `createCh101Level()`(168×30 = 96열 도입부 + 72열 전투 무대)로 교체.
4. 코어 확장: `TileKind.Breakable`(공격으로 파괴·전체 리셋 시 복구), `LevelData.hookPickup`, `LevelCheckpoint.hookCollected`, `PlayerSnapshot.hasHook/objective`, `hookPickup`·`breakableBroken` 이벤트.
5. 연출/UI: 후크 획득 전 앵커는 어두운 프레임, 획득 순간 점등 파동·목표 HUD(`목표 · 높은 곳의 출구로`)·하단 조작 안내 전환, 부서진 관리 로봇 잔해·후크 부품·뿌리 장애물·파괴 이펙트, `hookPickup`/`obstacleBreak` 효과음 2종 추가(총 26종).
6. 기존 세이브 호환: 예전 `ch1-01`의 `cp1`/`cp2` 체크포인트 ID를 확장 무대의 `cp-combat-1`/`cp-combat-2`로 자동 매핑. 새 체크포인트 ID: `start`, `cp-hook`, `cp-climb`, `cp-hill`, `cp-combat-1`, `cp-combat-2`.

## 파일 계획 / 변경

```text
docs/story.md                          스토리 바이블 (신규)
docs/m4-worklog.md                    이 문서
src/gameplay/collision/TileGrid.ts    + TileKind.Breakable(5), isSolidKind, breakTile, restoreBreakables, raycast 대응
src/gameplay/level/types.ts            + HookPickup, LevelData.hookPickup?, LevelCheckpoint.hookCollected?
src/gameplay/level/ch101Level.ts       확장 CH.1-01 무대 (신규, 168×30)
src/gameplay/campaign/stages.ts        ch1-01 createLevel -> createCh101Level, 부제 정리
src/gameplay/campaign/progress.ts      구 ch1-01 체크포인트 ID 별칭 매핑
src/gameplay/combat/state.ts           SimEvent + hookPickup / breakableBroken
src/gameplay/Simulation.ts             후크 능력 게이팅·픽업·목표·부서지는 타일·이벤트
src/scenes/StageScene.ts               새 이벤트 효과/오디오/토스트 처리
src/render/StageRenderer.ts            비활성/활성 앵커, 로봇 잔해·후크 부품·뿌리 타일, 목표 HUD, 하단 안내 전환, 디버그
src/render/CombatFx.ts                 부서지는 장애물 파편 이펙트
src/core/audio/AudioService.ts         + hookPickup, obstacleBreak 효과음
tests/ch101Level.test.ts               확장 무대 지형·체크포인트·앵커·전투 무대 통합 테스트
tests/simulation-opening.test.ts       후크 게이팅/픽업/체크포인트/장애물/리셋 테스트
tests/ch101-completion.test.ts         CH.1-01 전체 완주 봇 테스트 (도입부 + 기존 전투)
tests/helpers/ch101-route.ts           도입부 봇 + 기존 M2 봇 연동
tests/helpers/m2-route.ts              xOffset/checkpointOffset 옵션 (기본값 0 = 기존 동작 유지)
tests/stages.test.ts, progress.test.ts, audio.test.ts  기대값 갱신
```

## 새 CH.1-01 무대 계약 (`src/gameplay/level/ch101Level.ts`)

- 크기 168×30 타일(2688×480px). 도입부 96열 + 기존 전투 무대 72열(+96열 = +1536px). 높이 30행 유지.
- `id: 'ch1-01'`, `name: 'CH.1-01 이끼 깃든 회랑'`, `hookPickup: { x: 840, y: 373, objective: '높은 곳의 출구로' }`.
- 기존 전투 무대 타일·앵커 5개·적 8마리·골은 정확히 +96열 이동해 그대로 보존. 적 ID/순서 동일(도입부에는 적 없음).
- 도입부 구역:
  - cols 0-1 좌측 경계 벽, 바닥 row 24. 스폰 `start` col 4 (72, 373), 후크 없음.
  - cols 15-19 rows 22-23: 2타일(32px) 단차. 점프(최대 약 41px)로 오른다.
  - cols 21-28 rows 0-21: 두꺼운 폐허 관문 벽. 통로는 rows 22-23(2타일 높이)뿐. cols 24-25 rows 22-23의 `Breakable` 뿌리 4타일이 막고 있다. 1타 공격이 한 열(2타일)을 부수므로 두 번 공격하면 열린다. 위가 막혀 있어 점프로 우회 불가.
  - cols 31-46 rows 0-19: 낮은 붕괴 터널 천장(내부 rows 20-23 = 64px). 바닥은 cols 36-40(5타일 = 80px)가 뚫려 있고 row 29가 위험 타일. 점프+코요테 최대 수평 거리(약 79.5px) < 필요한 중심 이동(90px)이라 점프만으로는 부족, 공중 대시로 통과.
  - cols 47-58: 후크 획득실. col 52(840, 373)에 쓰러진 관리 로봇 잔해와 후크 부품. `cp-hook` col 56(904, 373, `hookCollected: true`).
  - chasm A cols 59-67(9타일, row 29 위험), 앵커 A1 `(63,18)` 중심 `(1016,296)`.
  - T1 cols 68-76 rows 22-29(상단 row 22, 중심 y 341), `cp-climb` col 70 `(1128,341)`.
  - chasm B cols 77-85(9타일, row 29 위험), 앵커 체인 A2 `(79,15)=(1272,248)` → A3 `(82,8)=(1320,136)` → A4 `(89,5)=(1432,88)`.
  - T2(언덕 위) cols 86-95 rows 9-29(상단 row 9, 중심 y 133), `cp-hill` col 92 `(1480,133)`. A4는 T2 상단 56px 위 → 최소 로프에서 떨어지면 T2에 착지.
  - T2 오른쪽(col 95 → col 96)으로 걸어 내려가면 기존 전투 무대 바닥(row 24)에 안전하게 떨어진다. T2 위에서 기존 전투 무대 시작 지점이 내려다보인다.
- 체크포인트 6곳(위치·플래그):

| ID | 인덱스 | x, y | hookCollected |
| --- | --- | --- | --- |
| `start` | 0 | 72, 373 | false |
| `cp-hook` | 1 | 904, 373 | true |
| `cp-climb` | 2 | 1128, 341 | true |
| `cp-hill` | 3 | 1480, 133 | true |
| `cp-combat-1` | 4 | 2088, 373 | true |
| `cp-combat-2` | 5 | 2296, 341 | true |

- 앵커 9개(행 우선): `(89,5),(82,8),(161,8),(124,9),(149,9),(109,10),(137,11),(79,15),(63,18)`. 앞 4개가 도입부, 뒤 5개는 구 전투 무대 앵커 이동분.
- 골: `tx=164, ty=21, x=2632, y=344`.

## 시뮬레이션 계약 (`Simulation` / `TileGrid`)

- `TileKind.Breakable = 5`: `isSolid`·`raycastSolid`에서 Solid/Anchor와 같이 취급. `grid.breakTile(tx,ty)`는 Breakable만 Empty로 바꾸고 성공 여부 반환, `grid.restoreBreakables()`는 초기 Breakable 셀을 모두 복구.
- `LevelData.hookPickup?: { x, y, objective? }`: 있으면 해당 스테이지는 **후크 없이 시작**. 없으면 기존처럼 후크 보유.
- `LevelCheckpoint.hookCollected?: boolean`: 후크 픽업이 있는 레벨에서 체크포인트로 시작/재개할 때 후크 보유 여부(미지정 시 `index > 0`).
- `PlayerSnapshot.hasHook: boolean`, `PlayerSnapshot.objective: string | null` 추가.
  - `hasHook === false`이면 `target`은 항상 null, `grapplePressed` 무시(부착 불가).
  - 플레이어 몸통이 픽업 위치 ±12×±16px에 겹치면 자동 획득: `hasHook=true`, `objective=pickup.objective ?? null`, `{ type:'hookPickup', x, y, objective }` 이벤트 1회.
  - `updateAimTarget`·액티브 공격 판정은 기존과 동일하되 `hasHook` 게이트.
- 공격의 active 히트박스가 Breakable 타일에 겹치면 해당 타일을 모두 파괴하고 `{ type:'breakableBroken', tiles, x, y }` 이벤트(평균 타일 중심 좌표) + `BREAKABLE_HITSTOP = 0.045s`. 파괴된 타일은 즉시 Empty(충돌·레이캐스트·후크 표면에서 제거).
- 리셋 규칙:
  - `resetRun()` / `resetRunInternal()`(스테이지 시작, 일시정지 "처음부터 다시"): 초기 체크포인트 기준으로 위치·적·보스·발사체·부서진 타일 복구, `hasHook`은 초기 체크포인트의 `hookCollected` 기준(도입 시작이면 false로 다시 벗김), `objective`도 그에 맞춤.
  - 위험물/낙하/사망 `respawnAtCheckpoint()`: 현재 `hasHook`·`objective` 유지, 이미 부순 장애물도 복구하지 않음. 체크포인트 활성화 시 HP 회복·저장은 기존과 동일.
  - `SimulationOptions.startCheckpointIndex`로 `cp-hook` 이후에서 시작하면 후크 보유 + 목표 표시 상태로 시작.
- 새 이벤트 2종으로 `StageScene`의 `switch (event.type)` exhaustive 처리 갱신.
- 효과음 `hookPickup`, `obstacleBreak` 추가(총 26종, `tests/audio.test.ts` 기대 목록 갱신).

## 연출 / UI 계약

- `StageRenderer`:
  - 정적 앵커 타일은 어두운 슬레이트 프레임(꺼짐). `s.hasHook === true`일 때만 동적 레이어에서 호박색 다이아몬드 코어·펄스·조준 링을 그림. 후크 획득 순간(이전 프레임 false → true) `hookLitAt`을 기록해 0.9초 동안 확장 사각 파동·백색 플래시를 모든 앵커에 표시.
  - `hookPickup` 위치에 쓰러진 관리 로봇 잔해(한쪽 팔 소켓이 뜯긴 몸통·분리된 머리·이끼·새싹·깜빡이는 바이저)와 후크 부품(둥둥 떠오르는 호박/청록 장치, 바닥 광원)을 그림. 획득 전에만 부품 표시.
  - 초기 Breakable 셀 목록을 생성 시 스캔해 살아 있는 타일만 동적으로 그림(녹슨 판·덩굴·균열·이끼·미세한 잎 흔들림). 파괴되면 자동으로 사라지고, 전체 리셋 시 복구되어 다시 나타남.
  - 하단 조작 안내: 후크 없을 때 `A/D 이동 · Space 점프 · Shift 대시 · J/좌클릭/X 공격`, 후크 획득 후 기존 전체 안내(후크·릴 포함)로 전환.
  - 목표 HUD: 상단 바 아래 왼쪽에 `목표 · <objective>` (어두운 배경, 호박색 텍스트). `s.hasHook && s.objective && !s.finished`일 때만 표시. 모멘텀 칩(오른쪽)과 겹치지 않음.
  - 디버그 오버레이에 `hook Y/N` 표시.
- `CombatFx.spawnObstacleBreak`: 이끼·녹·철 조각 파편 + 먼지 퍼프.
- `StageScene`: `hookPickup` → `hookPickup` 효과음, 연녹색 플래시, 토스트 `"관리 로봇의 팔 부품을 얻었다"`. `breakableBroken` → `spawnObstacleBreak`, `obstacleBreak` 효과음, 설정에 따라 약한 화면 흔들림(70ms, 0.004).
- 스테이지 선택 부제: `CH.1-01` `'전투 입문 — 크롤러 · 포탑 · 나방'` → `'지하 폐허 — 관리 로봇의 흔적'` ('튜토리얼/입문' 표기 제거).
- `stageId`/`checkpointId`/`clearedStages`/스키마 v1은 그대로. 구 `ch1-01` 저장의 `cp1`/`cp2`는 각각 `cp-combat-1`/`cp-combat-2`로 매핑.

## 진행 보드

| 작업 | 담당 | 상태 |
| --- | --- | --- |
| `docs/story.md` 스토리 바이블 (확정 4항목 반영) | 메인 | ✅ 완료 |
| 코어 계약: TileGrid Breakable / 타입 / Simulation 후크 게이팅·픽업·장애물·이벤트 | 메인 | ✅ 완료 |
| `ch101Level.ts` 확장 무대 + 레거시 전투 무대 +96열 통합 | 메인 | ✅ 완료 |
| `tests/ch101Level.test.ts` (16개) | 메인 | ✅ 완료 |
| `tests/simulation-opening.test.ts` (7개) | 메인 | ✅ 완료 |
| `stages.test.ts` / `progress.test.ts`(구 체크포인트 별칭) / `audio.test.ts` 갱신 | 메인 | ✅ 완료 |
| 레거시 진행 호환: `ch1-01` 구 `cp1`/`cp2` 별칭 매핑 | 메인 | ✅ 완료 |
| `StageRenderer` / `CombatFx` / `AudioService` / `StageScene` 연출·UI·오디오 | 메인 | ✅ 완료 |
| CH.1-01 전체 완주 봇(`ch101-route.ts`, `ch101-completion.test.ts`, 3개) + M2 봇 오프셋 옵션 | 서브에이전트 | ✅ 완료 (27.78초·1709프레임·체크포인트 1~5·피격/리스폰 0) |
| 문서·버전 갱신(v0.4.0-m4), 스크린샷(`docs/images/m4-*.png`), 최종 검증·커밋/배포 | 메인 | ✅ 완료 |

## 설계 메모 / 결정

- **기존 M2 테스트 보존**: `createCombatLevel()`/`COMBAT_LEVEL_ROWS`/M2 완주 봇은 그대로 유지. 캠페인 `ch1-01`만 `createCh101Level()`로 연결. 새 무대는 기존 전투 무대 타일을 +96열 이동해 그대로 포함하므로, 전투 구간 검증은 기존 M2 테스트 + 새 완주 봇의 전투 파트(오프셋 적용 M2 봇)가 함께 담당.
- **후크 없는 도입부의 저장**: 별도 스키마 필드 없이 `checkpointId`(`cp-hook` 이후는 후크 보유)와 체크포인트 인덱스로 결정. 픽업 직후 `cp-hook`이 64px 뒤에 있어 재접속 시 도입부를 반복하지 않는다.
- **장애물 2회 공격**: 뿌리 벽이 2열 두께라 1타당 한 열(2타일)을 부순다. 공격 판정이 열 단위로 겹치도록 좌표를 잡았고, 위가 관문 벽으로 막혀 있어 점프로 우회할 수 없다.
- **대시 구간 정량 근거**: 터널 내부 64px(플레이어 22px + 점프 상승 여유 42px)로 천장에 막히지 않지만, 5타일 갭 80px + 몸통 폭 10px = 90px 이동이 필요하다. 점프+코요테 최대 수평 이동은 `(0.09 + 2×252/780)×108 ≈ 79.5px`로 부족하다. 공중 대시(265px/s×0.14s)로 여유 있게 건넌다.
- **앵커 체인 동선**: T1 오른쪽 끝에서 A2를 조준(기본 수평 조준만으로는 각도가 커서 마우스/스틱 조준이 필요) → 릴 인 → 최소 로프 부근에서 A3로 갈아타기 → A4로 갈아타기 → T2 위에서 해제·낙하. A1은 획득 직후 오른쪽을 보면 기본 조준 콘에도 들어와, 처음에는 키만 눌러도 걸리는 난이도로 설계.
- **A2 타일 자체의 시야 차단**: A2 바로 아래에서 A3를 향하면 A2 앵커 타일이 시야를 막지만, 실제 릴/스윙으로 오른쪽으로 살짝 이동한 위치(프로브 약 1292,270)에서는 시야가 열린다.
- **연출 텍스트 최소화**: 스테이지 내 "튜토리얼" 단어 없음. 하단 조작 안내는 능력에 맞춰 자연히 바뀌고, 획득 토스트는 세계관 문장(`관리 로봇의 팔 부품을 얻었다`), 목표는 한 줄(`높은 곳의 출구로`)만 사용.

## 검증 (2026-12-16)

- **`npm.cmd test`**: **24개 파일, 381개 테스트 통과** (기존 354개 + 신규 27개: `ch101Level` 16 + `simulation-opening` 7 + `ch101-completion` 3 + `progress` 별칭 1). 기존 M1·M2·CH.1-02 완주 봇과 기존 354개 테스트 모두 유지.
- **`npm.cmd run typecheck` · `npm.cmd run build`**: 통과. 프로덕션 번들에 `__webgame` 개발 훅 미포함 확인.
- **CH.1-01 전체 완주 봇 (`tests/ch101-completion.test.ts`, 실제 `createCh101Level()` + maxHp 5)**:
  - 골 도달 **27.78초(1709프레임)**, 체크포인트 이벤트 `[1,2,3,4,5]` 순서(총 6곳), 골 이벤트 1회, HP 5/5 유지, `playerHurt`·`playerDied`·`respawn` 0회, 수동 리스폰 입력 0회.
  - 후크 픽업: 프레임 466에 `(840,373)`, `objective='높은 곳의 출구로'` 딱 1회. 픽업 전 `attach` 0회.
  - 뿌리: `breakableBroken` 2회·총 4타일(cols 24-25, rows 22-23). 두 번째 파괴는 A1에 이은 콤보 2타로 발생.
  - 도입 앵커: `a1(63,18) → a2(79,15) → a3(82,8) → a4(89,5)` 순서로 사용(적 집게 5회 `[1,2,4,5,8]`, 표면 후크 0회).
  - 전투: 히트 10회, 모멘텀 슬래시 5회(전부 처치·추가 대미지 +1~+4), 처치 6마리 `[1,2,3,4,5,8]`, 포탑 가드 브레이크(차단 2회 → 피니셔 가드 브레이크 → 처치), 결정성/입력 재생 검증.
- **개발 서버 브라우저 검증(페이지 오류 0건)**:
  - 새 게임 → 슬롯 1 → 스테이지 선택 → CH.1-01: 시작 시 `hasHook=false`, 하단 안내에 후크/릴 없음, 뿌리 4타일 `Breakable`, 앵커 꺼짐.
  - 뿌리 2회 공격 파괴(타일 4개 Empty, 파편 이펙트) → 후크 픽업(`hasHook=true`, 목표 HUD `목표 · 높은 곳의 출구로`, 토스트 `"관리 로봇의 팔 부품을 얻었다"`, 하단 안내 전체 목록 전환, A1 조준 타깃 점등·점선) → T1/T2 배치·앵커 체인 확인.
  - `R` 전체 리셋: 스폰 (72,373)으로 복귀, `hasHook=false`, 목표 숨김, 뿌리 4타일 복구.
  - 골 도달: 스테이지 클리어 오버레이, 저장 `clearedStages=['ch1-01']`, `stageId='ch1-02'`, `checkpointId=null`.
  - 마우스 조준으로 T1 오른쪽 끝에서 A2 타깃(`kind:'anchor', tx:79, ty:15`) 잡히는 것 확인.
- **프로덕션 프리뷰 검증(개발 훅 없음, 상태 200, 실패 요청 0, 페이지 오류 0)**:
  - 타이틀(`M4 STORY OPENING · v0.4.0-m4`) → 새 게임 → 슬롯 1 → 스테이지 선택(CH.1-01 부제 `지하 폐허 — 관리 로봇의 흔적`) → CH.1-01 시작.
  - 실제 키보드 입력으로 2타일 단차 점프 → 뿌리 장애물 앞 도달 → 공격 2회로 뿌리 4타일 파괴·통로 개방 확인 → 일시정지 → 스테이지 선택 → 타이틀 → 이어하기 → 스테이지 선택. 플레이 시간 저장(5880ms) 확인.
- **문서용 스크린샷**: `docs/images/m4-opening.png`, `m4-root-barrier.png`, `m4-hook-pickup.png`, `m4-anchor-chain.png` (개발 서버 1280×720 캡처).
- **GitHub Pages 라이브 검증**: 커밋 `7ef480f` 푸시 → Actions run `49782445118` build/deploy 모두 success. <https://caffeinesongsari.github.io/WebGame2/?live=m4-…> 응답 200, 개발 훅 없음, 타이틀 `M4 STORY OPENING · v0.4.0-m4`, 스테이지 선택 CH.1-01 새 부제, 실제 키보드로 단차 점프 → 뿌리 4타일 파괴 통과, `webgame2:save:slot:1` 플레이 시간(6027ms) 저장, 실패 요청·페이지 오류 0건.
