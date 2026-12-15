# M1 작업 로그 — 스윙 손맛 프로토타입

> 이 문서는 작업이 길어져도 맥락이 유실되지 않도록 **계약(인터페이스), 진행 상태, 결정 사항**을 계속 갱신한다.
> 시작: 2026-12-16 · 담당: 메인 에이전트 + 서브에이전트(충돌/후크/레벨)

## M1 목표 (완료 기준)

1. 60Hz 고정 타임스텝 시뮬레이션 + 누산기(최대 프레임 델타 클램프, 렌더 보간).
2. 회색 박스 테스트 무대에서 이동/점프(코요테·점프 버퍼·가변 높이)/대시가 손맛 있게 동작.
3. **자유 표면 후크**(조준한 지형에 부착) + **앵커 타일**(긴 사거리·자석 스냅) + 로프 진자 물리 + 릴 인/아웃 + 해제 시 운동량 유지.
4. 조준: 마우스(커서 방향) / 게임패드(오른쪽 스틱 방향 + 자동 스냅). 부착 가능 지점 하이라이트·조준선·후크 로프 렌더링.
5. 카메라: 속도 기반 전방 예측 + 부드러운 추적 + 무대 경계 클램프.
6. HUD(시간·조작 안내)와 디버그 오버레이(F1/`): 상태·속도·로프 길이·타깃·FPS·히트박스.
7. 체크포인트/위험 지대 리스폰, 골 도달 시 클리어 오버레이 + R 재시작. 플레이 시간은 기존 세이브에 자동 저장.
8. 단위 테스트(충돌·광선·후크 타깃·로프·레벨·시뮬레이션) + 라이브 브라우저 검증.

## 모듈 계약

### `src/gameplay/constants.ts` (메인, 완료)
모든 튜닝 상수(단위: px, 초). `FIXED_DT=1/60`, `PLAYER_HALF_W=5`, `PLAYER_HALF_H=11` 등.

### `src/gameplay/collision/TileGrid.ts` (메인, 완료)
- `TileKind`: Empty=0, Solid=1, Anchor=2, Hazard=3, Goal=4
- `new TileGrid(cols, rows, tiles: readonly number[], tileSize=16)`, `tileAt`, `isSolid`(Solid+Anchor), `isAnchor`, `isHazard`, `anchors: {tx,ty,x,y}[]`
- `raycastSolid(grid, ox, oy, dx, dy, maxDistance): RaycastHit | null` — 2D DDA, 첫 진입점/법선/거리 반환.

### `src/gameplay/collision/moveBody.ts` (서브에이전트 A)
```ts
export interface MoveBodyParams { x: number; y: number; halfW: number; halfH: number; dx: number; dy: number; vx: number; vy: number }
export interface MoveBodyResult { x: number; y: number; vx: number; vy: number; hitLeft: boolean; hitRight: boolean; hitTop: boolean; hitBottom: boolean }
export function moveAndCollide(grid: TileGrid, params: MoveBodyParams): MoveBodyResult
```
- AABB 중심 좌표. Solid+Anchor 충돌. 서브스텝+축 분리(X 후 Y)로 고속 tunneling 방지.
- 충돌 축 속도 제거(오른쪽 충돌 시 vx>0이면 0 등). 접촉면에 정확히/미세 여유로 배치.
- 테스트: `tests/collision.test.ts` (걷기 벽, 착지, 천장, 고속 tunneling, 벽 미끄러짐, 모서리, raycast 여러 케이스).

### `src/gameplay/grapple/targeting.ts` · `rope.ts` (서브에이전트 B)
```ts
export type GrappleTargetKind = 'surface' | 'anchor';
export interface GrappleTarget { kind: GrappleTargetKind; x: number; y: number; distance: number; nx: number; ny: number; tx: number; ty: number }
export interface AimQuery { grid: TileGrid; originX: number; originY: number; dirX: number; dirY: number; surfaceRange: number; anchorRange: number; anchorCone: number; surfaceOffset?: number }
export function findGrappleTarget(query: AimQuery): GrappleTarget | null

export interface RopeConstraintInput { x: number; y: number; vx: number; vy: number; anchorX: number; anchorY: number; length: number }
export interface RopeConstraintResult { x: number; y: number; vx: number; vy: number; taut: boolean }
export function applyRopeConstraint(input: RopeConstraintInput): RopeConstraintResult
export function adjustRopeLength(length: number, reel: number, dt: number, speed: number, minLength: number, maxLength: number): number
```
- 표면: `raycastSolid(..., surfaceRange)` 히트 → 법선 바깥 `surfaceOffset`(기본 2px) 지점.
- 앵커: `anchorRange` 내 + 조준 방향과의 각도 ≤ `anchorCone` + 시야(LOS, 중심 12px 전까지 raycast) 확보. 각도 최소(동률 시 거리 최소) 후보가 있으면 표면보다 우선.
- 로프: 거리 > 길이면 원 위로 투영하고 바깥 방향 라디얼 속도 성분만 제거(접선 유지). `taut` 플래그.
- `adjustRopeLength`: `clamp(length + reel * dt * speed, min, max)` (reel 음수 = 감기).
- 테스트: `tests/grapple.test.ts`.

### `src/gameplay/level/testLevel.ts` (서브에이전트 C)
```ts
export interface LevelCheckpoint { id: string; x: number; y: number } // x,y = 서 있는 플레이어 중심
export interface LevelData {
  id: string; name: string; grid: TileGrid;
  spawn: { x: number; y: number };
  checkpoints: readonly LevelCheckpoint[];
  goalTile: { tx: number; ty: number; x: number; y: number };
  widthPx: number; heightPx: number;
}
export function createTestLevel(): LevelData
```
- 64×30 타일(1024×480px), ASCII 30행(아래 표 참조).
- 체크포인트: start(3, 지면 row 24) → (56, 373) / cp1(23, row 22) → (376, 341) / cp2(48, row 21) → (776, 325). `spawn = checkpoints[0]`의 x,y.
- goalTile: G 타일 (60, 12), 중심 (968, 200).
- 테스트: `tests/level.test.ts`.

### `src/gameplay/Simulation.ts` (메인)
- `Simulation` 클래스: `advance(frameDt, FrameInput)`, `resetRun()`, `getState()`, `getRenderPosition(alpha)`, `getAlpha()`, `drainEvents()`.
- 플레이어 상태(grounded/airborne/dashing/swinging), 코요테·점프 버퍼·가변 점프·대시(공중 1회)·후크 부착/해제·릴·스윙 펌핑·로프 제약·체크포인트·위험/낙하 리스폰·골.
- 순수 로직(Phaser 비의존) → Vitest로 고정 스텝 시나리오 검증.

### `src/scenes/StageScene.ts` + `src/core/input` 확장 (메인)
- InputService: `getStick('left'|'right')`, 새 액션 `respawn`(R), `pause`(Esc/Start), `debugToggle`(F1/`), `jump`에서 W/Up 제거(릴 조작과 충돌 방지).
- StageScene: 월드 정적 렌더(회색 박스 타일/앵커/위험/골), 동적 렌더(플레이어/로프/조준선/리티클/체크포인트), 카메라, HUD, 디버그, 클리어 오버레이, 기존 세이브 연동.

## 테스트 무대 ASCII (64×30)

```text
00 ................................................................
01 ................................................................
02 ................................................................
03 ................................................................
04 ................................................................
05 ................................................................
06 ......................................######....................
07 ......................................######...............A....
08 .............................#####....######....................
09 .............................#####..............................
10 .............................#####..A...........................
11 .............#######............................................
12 .............#######...............................A........G...
13 ..........................................A.............########
14 ............A..................A........................########
15 ........................................................########
16 ........................................................########
17 ........................................................########
18 ........................................................########
19 ........................................................########
20 ........................................................########
21 .............................................#######....########
22 ....................########.................#######....########
23 ....................########.................#######....########
24 ###########.........########.................#######....########
25 ###########.........########.................#######....########
26 ###########.........########.................#######....########
27 ###########.........########.................#######....########
28 ###########.........########.................#######....########
29 ###########^^^^^^^^^########^^^^^^^^^^^^^^^^^#######^^^^########
```

- 구간 설명: 시작 지면(0~10열) → 천장 슬래브(11~12행, 13~19열)+앵커(12,14) 너머 1차 갭(9칸) → 중간 발판(20~27열, 22행) → 넓은 2차 갭(28~44열)에 슬래브 2개(29~33열 8~10행, 38~43열 6~8행)와 앵커 3개((31,14),(36,10),(42,13)) → 3차 발판(45~51열, 21행) → 최종 상승: 앵커(51,12) 릴 인 → 앵커(59,7) 갈아타기 → 탑 위(56~63열, 13행부터) 골(60,12).
- 앵커 6개: (12,14) (31,14) (36,10) (42,13) (51,12) (59,7).
- 위험 타일 `^`: 29행의 갭 부분.

## 진행 보드

| 작업 | 담당 | 상태 |
| --- | --- | --- |
| 기초 상수/수학/TileGrid/raycast | 메인 | ✅ 완료 |
| `moveBody.ts` + collision 테스트 (34개, raycast 14개 포함) | 서브에이전트 A | ✅ 완료 |
| `targeting.ts`/`rope.ts` + grapple 테스트 (32개) | 서브에이전트 B | ✅ 완료 |
| `testLevel.ts` + level 테스트 (16개) | 서브에이전트 C | ✅ 완료 |
| InputService 확장(스틱/액션) + 테스트 (13개) | 메인 | ✅ 완료 |
| Simulation(플레이어/후크/체크포인트/골) + 테스트 (14개) | 메인 | ✅ 완료 |
| `StageRenderer.ts` + StageScene 렌더/카메라/HUD/디버그/세이브 연동 | 메인 | ✅ 완료 |
| 브라우저 1차 플레이테스트(로컬): 후크·스윙·마우스 조준·릴·Start 복귀·세이브 확인 | 메인 | ✅ 완료 (오류 0) |
| ROPE_MIN_LENGTH 22→30 조정(앵커 타일 모서리 끼임 방지), HUD 바 불투명도 상향 | 메인 | ✅ 완료 |
| M1 완주 가능성 검증 봇 + 회귀 테스트 (2개) | 서브에이전트 D | ✅ 완료 (8.82초 클리어, 리스폰 0) |
| 공중 운동량 보존 수정 + 회귀 테스트 | 메인 | ✅ 완료 |
| 최종 문서/스크린샷 갱신, 전체 테스트(123개), 커밋/배포 | 메인 | 🔄 진행 중 |

### 1차 브라우저 테스트에서 확인한 것 (2026-12-16)

- 타이틀 → 새 게임 → M1 무대 진입, HUD/타이머/디버그(F1) 정상.
- 가상 게임패드(표준 매핑)로 이동·점프·오른쪽 스틱 조준·RT 후크 부착(앵커 자석 스냅)·스윙·릴 인·해제 확인.
- 마우스 조준(앵커로 리티클 스냅) → 우클릭 홀드 부착 → W 릴 인 상승 확인.
- Start 버튼으로 타이틀 복귀 시 플레이 시간이 `webgame2:save:slot:1`에 저장됨(8.8초). 페이지 오류 0, 요청 실패 0.
- 발견/수정: ROPE_MIN_LENGTH=22에서 몸통이 앵커 타일 모서리에 걸려 정지 → 30으로 상향. 하단 HUD 바 뒤로 위험 타일이 비쳐 보이던 문제 → 바 알파 0.84로 상향.
- 버전 `0.1.0-m1`로 상향, 타이틀 하단 문구 M1로 갱신.

### 2차 브라우저 테스트 (빌드 후, 2026-12-16)

- 깨끗한 타이틀/M1 무대 스크린샷을 `docs/images/m1-title.png`, `docs/images/m1-swing.png`로 저장.
- ROPE_MIN_LENGTH=30 적용 후 마우스 조준→우클릭 홀드→W 릴 인: `rope anchor len 30 taut`, 앵커 주위를 정상적으로 스윙(끼임 없음) 확인.
- 점프→공중 대시: 대시 잔상·속도 벡터 표시 확인.
- 후크 헤드 렌더를 앵커 타일을 가리지 않는 작은 다이아몬드로 개선.
- M0 회귀 테스트(타이틀·설정·크레딧·덮어쓰기 확인·마우스 클릭·저장/리로드·뷰포트 스케일) 재실행: 페이지 오류 0, 저장/설정 값 정상.
- 개발 모드 전용 훅(`window.__webgame`)으로 골 타일 도달 → 클리어 오버레이(`구간 통과!` + 기록) 표시, 골 시 플레이 시간 저장, R 입력으로 오버레이 숨김·시작 지점/타이머 리셋 확인. 프로덕션 빌드에는 DEV 분기로 제외됨.
- 착지 화면 흔들림 임계값을 300px/s로 올려 일반 점프 착지(≈252px/s)에서는 흔들리지 않게 조정.

### 완주 봇 결과 (서브에이전트 D, 2026-12-16)

- `tests/m1-completion.test.ts` + `tests/helpers/m1-route.ts`: 실제 `Simulation`을 상태 기반 폐루프 봇으로 조종해 스폰→골 완주 검증.
- 결과: **8.817초(529 고정 스텝)**, 체크포인트 `[1, 2]` 순서대로 활성화, 리스폰 0회, 골에서 `finished=true`, `finishTime=8.8167`.
- 경로: (64프레임) 앵커 `(12,14)` 부착 → 릴 인 → 8프레임 유지 → 해제 → 8프레임 후 공중 대시 → 중간 발판 착지(x=344.7) → cp1 → 앵커 `(31,14)` 릴 인 → 해제 → 즉시 앵커 `(42,13)` 체인 부착 → 최소 로프 궤도에서 `vx≥300 && vy≥100`일 때 해제 → 3차 발판 착지(x=742) → cp2 → 앵커 `(51,12)` 릴 인 → 해제 → 즉시 앵커 `(59,7)` 체인 부착 → 20프레임 유지 → 해제 → 탑 위 착지(x=936) → 골(x=955.4).
- 앵커 `(36,10)`은 미사용(대안 경로). 점프 입력 없이 훅·릴·대시·펌핑만으로 완주 가능. 같은 입력을 재생하면 이벤트 타임라인이 동일함(결정성 검증).
- 봇 테스트는 2개이며 전체 실행 시간은 1초 미만.

### 봇이 발견한 튜닝 이슈와 조치

1. **공중 동일 방향 입력 감속(수정함)**: 기존에는 공중에서도 `AIR_ACCEL`로 `vx`를 ±`RUN_SPEED`(108)로 당겨, 스윙 해제 후 빠른 속도(예: 대시 종료 150, 펌핑 300+)에서도 전방 키를 누르면 오히려 감속했다. → 공중에서 `vx`와 입력이 같은 방향이고 `|vx| > RUN_SPEED`이면 가속을 건너뛰어 운동량을 보존하도록 수정. 반대 방향 입력은 기존대로 감속(에어 브레이크). `tests/simulation.test.ts`에 회귀 테스트 추가(15번째). 완주 봇은 해제 후 `moveX=0`을 쓰므로 수정 후에도 동일하게 통과.
2. **최소 로프 궤도 속도**: `ROPE_MIN_LENGTH=30` + `moveX` 펌핑 시 앵커 주위를 ~330–370px/s로 회전(상한 430). 2차 갭은 앵커 `(42,13)`의 오른쪽 아래 분면에서 해제할 때 3차 발판에 안정적으로 착지. M2 이후 수치 조정 시 봇 테스트 재확인 필요.
3. **점프 필수 아님**: 현재 코스는 릴 인만으로 상승 가능. 점프/코요테/버퍼/가변 높이는 단위 테스트로 검증되어 있고, M3 실제 스테이지에서 점프 활용 구간을 설계해야 함.
4. **cp2 위치**: 3차 발판 착지 구간(≈738–799)이 cp2(x=776)와 겹쳐 짧게 착지하면 달리며 몇 프레임 뒤 활성화됨. 동작에는 문제 없음.

### 최종 테스트 현황

- `npm.cmd test`: **7개 파일, 123개 통과** (collision 34, grapple 32, level 16, simulation 15, input 13, save 11, m1-completion 2)
- `npm.cmd run typecheck`, `npm.cmd run build` 통과.

## 결정 사항 / 메모

- 후크는 누르는 순간 조준 대상에 즉시 부착(홀드 유지, 떼면 해제). 빗나가면 아무 일도 없음.
- 점프는 `Space`/패드 `A`만. `W/S`(스틱 상/하)는 후크 유지 중 릴 인/아웃 전용(점프와 충돌 방지).
- 게임패드 `B`는 대시, `Start`는 타이틀 복귀(`pause` 액션). 메뉴의 뒤로(`back`)는 그대로 `Esc`/`B`.
- 대시 중에는 후크를 끊고, 후크 부착은 대시를 취소한다. 후크 부착 중 점프는 불가(릴 인으로 상승).
- 로프는 최대 길이 제약만 거는 유연한 줄(늘어나지 않음, 느슨해질 수 있음).
- 체크포인트/타이머는 세션 내 상태. 세이브에는 기존처럼 플레이 시간만 누적.
- 최종 수치는 브라우저 플레이테스트 후 `constants.ts`에서 조정하고 이 문서에 기록한다.
- 공중 동일 방향 입력은 빠른 운동량(`|vx| > RUN_SPEED`)을 감속시키지 않는다(봇 피드백 반영). 반대 입력은 에어 브레이크.
- 개발 모드에서만 `window.__webgame = { game }` 훅을 노출한다(브라우저 자동화 디버깅용, 프로덕션 빌드에서 제거됨).
