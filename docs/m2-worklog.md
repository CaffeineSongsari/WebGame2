# M2 작업 로그 — 전투 코어 · 적 · 적 부착

> M1과 같은 방식으로 계약(인터페이스), 진행 상태, 결정 사항을 계속 갱신한다. 컨텍스트가 유실되면 이 문서부터 읽는다.
> 시작: 2026-12-16 · 목표 버전: `v0.2.0-m2`

## M2 목표 (완료 기준)

1. **플레이어 전투**: 지상 3연격(콤보), 공중 공격(행잉), 대시 무적, 피격/무적 시간/넉백/히트스톱/사망·리스폰.
2. **모멘텀 연계**: 후크 해제 직후(0.55초) 공격을 모멘텀 슬래시로 전환, 해제 속도에 비례한 추가 대미지(최대 +4)·가드 브레이크·넓은 판정.
3. **적 3종**: 이끼 크롤러(지상 근접·경량 부착), 포자 포탑(고정 원거리·장갑·부착 불가), 잔해 나방(비행·접촉 피해·경량 부착).
4. **적 부착**: 경량 적에게 후크 → 적이 경직되고 플레이어가 자동으로 당겨짐(밧줄 앵커가 적을 따라감). 해제하면 운동량 획득.
5. **M2 전투 무대**: 72×30 타일, 체크포인트 3곳, 앵커 5개, 적 8마리(크롤러 4·포탑 2·나방 2), 골.
6. **렌더링/HUD**: 적·발사체·공격 궤적·피격 이펙트/대미지 숫자, 하트 HP, 모멘텀 표시, 적 HP 바, 디버그 확장.
7. **테스트**: 공격 정의, 적 AI/타겟팅, 전투 무대, 시뮬레이션 전투 통합, 전투 봇(선택) + 기존 123개 유지.

## 파일 구조 (M2 추가)

```text
src/gameplay/level/types.ts        LevelData/EnemySpawn/LevelCheckpoint (공유)
src/gameplay/level/combatLevel.ts  M2 전투 무대 (서브에이전트 F)
src/gameplay/combat/state.ts       렌더러 공유 뷰 타입 (AttackSnapshot, AimTarget, SimEvent 등)
src/gameplay/combat/attacks.ts     공격 정의·히트박스·모멘텀 공식 (메인)
src/gameplay/combat/enemies.ts     적 타입/설정/엔티티/AI/적 후크 타겟팅 (타입 골격 메인 + 구현 서브에이전트 E1)
src/gameplay/Simulation.ts         전투·적·발사체·피격·히트스톱 통합 (메인)
src/render/StageRenderer.ts        전투 렌더/HUD/이펙트/디버그 (서브에이전트 G)
src/scenes/StageScene.ts           전투 무대 연결·이벤트 처리 (서브에이전트 G)
docs/m2-worklog.md                 이 문서
```

## 주요 수치 (`src/gameplay/combat/attacks.ts`)

| 공격 | startup / active / recovery | 대미지 | 돌진 속도 | 히트박스(앞 오프셋, 반폭×반높이, y오프셋) | 넉백(x,y) | 히트스톱 | 경직 | 가드 브레이크 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1타 | 0.05 / 0.08 / 0.12 | 1 | 120 | +16, 16×14, -2 | 120, 0 | 0.045 | 0.22 | ✗ |
| 2타 | 0.05 / 0.08 / 0.14 | 1 | 130 | +17, 17×15, 0 | 150, 0 | 0.05 | 0.24 | ✗ |
| 3타(피니셔) | 0.09 / 0.11 / 0.22 | 2 | 140 | +19, 21×18, -2 | 250, 130 | 0.08 | 0.38 | ✓ |

- 콤보 윈도우 0.4s. 공격 중 입력은 버퍼링되어 **recovery 시작 시점에 다음 타가 즉시 시작**(recovery 캔슬). 3타 후 다시 1타.
- 공중 공격은 1타 모션 재사용(연속 사용 가능, 콤보 없음). 시작 시 하강 중이면 `vy *= 0.45`(에어 스톨). 지상 공격 중에는 좌우 입력 무시 + 마찰 950px/s², 공중/스윙 중에는 기존 물리 유지.
- **모멘텀 슬래시**: 후크 해제 시 속도 ≥ 150px/s면 0.55초간 `momentum.ready`. 그 사이 공격을 시작하면 모멘텀 소비:
  - 추가 대미지 `clamp(1 + floor((speed - 150) / 70), 1, 4)` (150→+1, 220→+2, 290→+3, 360+→+4)
  - 히트박스 앞 오프셋 +4, 반폭 +6, 반높이 +5, 가드 브레이크, 넉백 ×1.35, 히트스톱 +0.02, 경직 +0.12
  - 공격 시작 시 모멘텀 소비(체인 중 다음 타는 일반 공격).
- 플레이어: 최대 HP 5(세이브 `progress.maxHp`), 무적 0.85s, 피격 경직 0.22s, 사망 0.7s 후 체크포인트 리스폰, 피격 넉백 (170, -135), 피격 히트스톱 0.07s. 대시 중 무적. 피격 시 공격·후크·대시·모멘텀 취소.
- 장갑(포탑): `guarded && guardBrokenTimer<=0`일 때 가드 브레이크가 아닌 공격은 **완전 차단(대미지 0, 넉백 없음, 짧은 히트스톱 0.02, `blocked` 이벤트)**. 가드 브레이크 적중 시 `guardBrokenTimer=2.5s` + 정상 피해. 장갑 파괴 중에는 모든 공격이 정상 피해.

## 적 계약 (`src/gameplay/combat/enemies.ts`)

```ts
export type EnemyGrappleKind = 'light' | 'none';
export type EnemyState = 'idle' | 'patrol' | 'chase' | 'windup' | 'lunge' | 'recover' | 'staggered' | 'hurt' | 'dead';

export interface EnemyConfig {
  type: EnemyType; halfW: number; halfH: number; maxHp: number;
  grapple: EnemyGrappleKind; guarded: boolean; contactDamage: number; moveSpeed: number; aggroRange: number;
}
export interface EnemyEntity {
  id: number; type: EnemyType;
  x: number; y: number; vx: number; vy: number; halfW: number; halfH: number;
  facing: 1 | -1; hp: number; maxHp: number; alive: boolean;
  state: EnemyState; stateTimer: number; attackCooldown: number; fireTimer: number;
  hurtFlash: number; grounded: boolean;
  grapple: EnemyGrappleKind; guarded: boolean; guardBrokenTimer: number;
  homeX: number; homeY: number; patrolMinX: number; patrolMaxX: number;
  age: number;
}
export interface EnemyPlayerView { x: number; y: number; alive: boolean; }
export interface EnemyHitbox { x: number; y: number; halfW: number; halfH: number; damage: number; knockbackX: number; }
export interface EnemyProjectileSpawn { kind: 'spore'; x: number; y: number; vx: number; vy: number; radius: number; damage: number; ttl: number; }
export interface EnemyAiOutput { meleeHitbox: EnemyHitbox | null; projectiles: EnemyProjectileSpawn[]; }
export interface EnemyGrappleCandidate { kind: 'enemy'; enemyId: number; x: number; y: number; distance: number; nx: number; ny: number; tx: number; ty: number; }
export interface EnemyAimQuery { originX: number; originY: number; dirX: number; dirY: number; range: number; cone: number; grid: TileGrid; enemies: readonly EnemyEntity[]; }
```

- `ENEMY_CONFIGS`: crawler `{halfW:7, halfH:7, maxHp:3, grapple:'light', guarded:false, contactDamage:0, moveSpeed:48, aggroRange:112}` / turret `{8, 10, 4, 'none', true, 0, 0, 210}` / moth `{7, 6, 2, 'light', false, 1, 50, 125}`.
- `ENEMY_GRAPPLE_RANGE = 180`, `ENEMY_GRAPPLE_CONE = 0.36` (rad). `getEnemyGrapplePoint(e) = { x: e.x, y: e.y - e.halfH * 0.5 }`.
- `createEnemyEntities(spawns)`: 스폰 순서대로 id=1..N, 설정값 적용, home=(homeX??x, homeY??y), patrol 기본 x±24, hp=maxHp, state 'idle', facing 1.
- `resetEnemy(e)`: hp/ alive=true / x,y=home / vx,vy=0 / facing=1 / state='idle' / stateTimer=0 / attackCooldown=0 / fireTimer=0.7 / hurtFlash=0 / guardBrokenTimer=0 / grounded=false / age=0.
- `updateEnemyAi(enemy, player, grid, dt)`: 타이머 감소(hurtFlash, guardBrokenTimer, attackCooldown, fireTimer는 아래 규칙) 후 타입별 AI 수행, `{ meleeHitbox, projectiles }` 반환. `state`가 'hurt'/'staggered'/'dead'이면 AI는 상태 타이머만 감소시키고 물리(중력/마찰/위치)만 진행하며 공격하지 않는다.

### 크롤러 AI
- 물리: 중력 900, 최대 낙하 380, `moveAndCollide` 사용(halfW/halfH). vx는 AI가 설정.
- 어그로: `player.alive && |dx| ≤ 112 && |dy| ≤ 34`.
- 비어그로: `patrolMinX..patrolMaxX` 왕복(22px/s), 경계 또는 앞쪽 벽/낭떠러지(앞발 아래 `(x + facing*(halfW+2), y + halfH + 3)` 타일이 고체 아님)면 반대 방향 전환, state 'patrol'.
- 어그로(대기/추격): 플레이어 방향으로 facing. `attackCooldown<=0 && |dx|≤30 && |dy|≤26`이면 'windup'(0.32s, vx→0, facing 고정). 아니면 낭떠러지/벽이 아닐 때만 `vx = facing*48`, state 'chase'.
- 'windup' 종료 → 'lunge'(0.24s, `vx=facing*150`, `attackCooldown=0.9`). 'lunge' 동안 `meleeHitbox = {x: e.x + facing*2, y: e.y, halfW: halfW+3, halfH: halfH+2, damage: 1, knockbackX: facing*170}`. 종료 → 'recover'(0.28s, vx→0) → 'idle'.
- 'staggered'/'hurt': AI 조향 없음, vx는 마찰 900으로 감소, stateTimer 종료 시 'idle'. 'dead': 물리만.

### 포탑 AI
- 고정(halfW=8, halfH=10, grounded=true, vx=vy=0). 사거리 `|dx|≤210 && |dy|≤80`, 시야: 머즐 `(x, y-2)`→플레이어 중심으로 `raycastSolid(grid, ..., dist)`가 없거나 `hit.distance ≥ dist`이면 확보.
- 발사 가능 상태(생존, 'hurt' 아님, `guardBrokenTimer<=0`, 시야·사거리 확보)일 때만 `fireTimer = max(0, fireTimer - dt)`. `fireTimer > 0.28`이면 state 'idle', `0 < fireTimer ≤ 0.28`이면 state 'windup'(예고). `fireTimer`가 0에 도달하면 그 스텝에 발사: `{kind:'spore', x:e.x, y:e.y-2, vx:dirX*85, vy:dirY*85, radius:3, damage:1, ttl:2.6}` 생성 후 `fireTimer=1.75`, state 'recover'(0.18s). 대상이 없으면 fireTimer 유지, state 'idle'.
- 'hurt': stateTimer 감소 후 'idle'. `guardBrokenTimer>0`: 감소만 하고 발사하지 않음(다른 state는 idle 유지). facing은 대상 방향으로 갱신.

### 나방 AI
- 비행(중력·타일 충돌 없음). halfW=7, halfH=6, 지상 contactDamage=1은 Simulation이 판정.
- `age += dt`. 어그로: `player.alive && dist(player,enemy) ≤ 125 && dist(player,home) ≤ 190 && dist(enemy,home) ≤ 160`.
- 어그로: state 'chase', 목표=플레이어 중심, `vx = approach(vx, dirX*50, 500*dt)`, `vy = approach(vy, dirY*50 + sin(age*6)*14, 500*dt)`, facing은 dx 방향.
- 비어그로: state 'idle', 목표=`home + (cos(age*1.6)*8, sin(age*2.3)*6)`, 최대 30px/s로 이동.
- 'staggered'/'hurt'/'dead': 조향 없음, vx/vy를 마찰 420으로 0에 접근, 위치는 v += a*dt. stateTimer 종료 시 'idle'.
- 반환 `meleeHitbox` 없음, projectiles 없음.

### 적 후크 타겟팅
- `findEnemyGrappleTarget(query)`: 살아 있고 `grapple==='light'`인 적만 후보. 후보점 `getEnemyGrapplePoint(e)`. 거리 ≤ range(180), 조준 방향과 후보 방향의 각도 ≤ cone(0.36rad), 시야: origin→후보점 방향 `raycastSolid(..., max(0, d-12))`가 null(또는 d≤12)이어야 함. 각도 최소, 동률이면 거리 최소. 반환 `{kind:'enemy', enemyId, x, y, distance, nx, ny, tx, ty}` (nx,ny는 후보점→origin 단위벡터, tx,ty는 후보점 타일 좌표).
- Simulation 우선순위: `findEnemyGrappleTarget`(범위 180, 콘 0.36)이 있으면 **적 우선**, 없으면 `findGrappleTarget`(표면/앵커).

## Simulation 공개 API (M2, 메인 구현)

```ts
export interface FrameInput { moveX; reel; jumpPressed; jumpHeld; dashPressed; grapplePressed; grappleHeld; attackPressed; respawnPressed; aimX; aimY; }
export function makeFrameInput(overrides?: Partial<FrameInput>): FrameInput;
export interface SimulationOptions { maxHp?: number; } // 기본 5
class Simulation {
  constructor(level: LevelData, fixedDt = FIXED_DT, options: SimulationOptions = {});
  advance(frameDtSeconds: number, input: FrameInput): void;
  resetRun(): void;
  getState(): Readonly<PlayerSnapshot>;   // state.ts 타입 + 기존 M1 필드 + hp/maxHp/invuln/hurtTimer/deadTimer/attack/momentum/hitstop
  getEnemies(): readonly EnemyEntity[];
  getProjectiles(): readonly ProjectileSnapshot[];
  getAlpha(): number; getRenderPosition(alpha?): {x,y}; getLastStepCount(): number; getLevel(): LevelData; drainEvents(): SimEvent[];
}
```
- `PlayerSnapshot` 추가 필드: `hp, maxHp, invuln, hurtTimer, deadTimer, attack: AttackSnapshot, momentum: MomentumSnapshot, hitstop`; `state`는 `'grounded'|'airborne'|'dashing'|'swinging'|'attacking'|'hurt'|'dead'`; `target: AimTarget|null`; `rope.targetKind: 'surface'|'anchor'|'enemy'|null`, `rope.enemyId: number|null`.
- `SimEvent` 전체 목록은 `combat/state.ts` 참조 (attach/release/jump/dash/land/respawn/checkpoint/goal/attack/hit/enemyDied/playerHurt/playerDied/projectileBurst).
- 히트스톱: `hitstopTimer > 0`인 고정 스텝은 전체 시뮬레이션(플레이어·적·발사체·elapsed·상태 타이머) 동결, 타이머만 감소.
- 발사체: `x += vx*dt, y += vy*dt, ttl -= dt`. 타일 고체 충돌 시 `projectileBurst(hitPlayer:false)` 후 제거. 플레이어 AABB(±5,±11) + 반지름 원형 근사(또는 AABB 확장)와 겹치면 피해 판정 후 제거 + `projectileBurst(hitPlayer:true)`; 대시/무적 중이면 피해 없이 제거.
- 적 부착: 부착 중 매 스텝 앵커=적 후크 포인트로 갱신, `rope.length = max(ROPE_MIN_LENGTH, length - 240*dt)` 자동 감기, 적 `state='staggered'`, `stateTimer=max(현재, 0.3)`. 또한 플레이어 속도의 적 방향 성분이 240px/s보다 작으면 240px/s가 되도록 속도를 보정(위치 투영만으로는 해제 시 운동량이 0이 되는 문제 방지). 적 사망 시 밧줄 해제(모멘텀 없음). 버튼 해제 시 `release` 이벤트 + 모멘텀 부여(집게 속도 240 → +2 보너스).
- 리스폰(위험/낙하/사망/수동 R): HP 회복, 무적 1.0s, 공격·모멘텀·후크·대시 초기화, 모든 적 `resetEnemy`, 발사체 제거. 체크포인트 활성화 시 HP 회복(M1의 체크포인트/골/타이머 규칙 유지).

## 렌더러/씬 계약 (서브에이전트 G)

- `StageRenderer`:
  - `drawWorld(s: Readonly<PlayerSnapshot>, enemies: readonly EnemyEntity[], projectiles: readonly ProjectileSnapshot[], position: {x,y}, elapsed: number): void`
  - `drawDebug(visible: boolean, s: Readonly<PlayerSnapshot>, enemies: readonly EnemyEntity[], position: {x,y}, fps: number, steps: number): void`
  - `spawnHitEffect(event: Extract<SimEvent, {type:'hit'}>): void` — 대미지 숫자/스파크/차단·모멘텀·처치 연출(월드 좌표, 수명 후 자동 제거)
  - `spawnProjectileBurst(x: number, y: number, hitPlayer: boolean): void`
  - 기존 `showGoal/hideGoal/showToast/setNotice` 유지.
- `StageScene`:
  - `createCombatLevel()` 사용, `new Simulation(this.level, FIXED_DT, { maxHp: this.saveData.progress.maxHp })`.
  - FrameInput에 `attackPressed: this.controls.wasPressed('attack')` 추가.
  - 이벤트 처리: `hit` → `view.spawnHitEffect(event)` + 화면 흔들림(모멘텀/처치 강하게, 일반 약하게, screenShake 설정 존중), `playerHurt` → 붉은 카메라 플래시 + 흔들림, `playerDied` → 토스트, `projectileBurst` → `view.spawnProjectileBurst`, `respawn` reason 'death' 포함 기존 처리, `attack`/`enemyDied` 필요 시 연출.
  - HUD: 상단 바에 하트 HP(현재/최대), 모멘텀 준비 표시(플레이어 오라 + HUD 칩), 하단 조작 안내에 공격 추가(넘치지 않게 조정). 적 체력 바, 피격/무적 점멸, 사망 표현.
  - 전투 시각물: 크롤러(이끼 낀 갑각형 4족), 포탑(장갑 돔 + 포자 포신, windup 예고 발광), 나방(날갯짓 비행체), 포자 발사체(궤적 포함), 플레이어 공격 궤적(1타/2타/3타/모멘텀 색·크기 구분), 적 경직/가드 브레이크 표시.
  - 디버그: 기존 항목 + hp/invuln/hurtTimer/attack(step,phase,timer,momentum)/momentum/hitstop/combo, 적별 상태·hp·거리, 적/공격 히트박스, 발사체.
- 개발 전용 `window.__webgame` 훅은 유지(프로덕션 제거).

## M2 전투 무대 (`combatLevel.ts`, 서브에이전트 F)

- 72×30 타일(1152×480px), id `'m2-combat-room'`, name `'M2 전투 테스트 무대'`.
- ASCII 30행(아래 표 그대로):
```text
00 ........................................................................
01 ........................................................................
02 ........................................................................
03 ........................................................................
04 ........................................................................
05 ........................................................................
06 ..............................................................#######...
07 .........................#######..................######......#######...
08 ..........######.........#######..................######.........A......
09 ..........######............A..........#####.........A..................
10 .............A.........................#####............................
11 .........................................A..............................
12 ........................................................................
13 .......................................................................#
14 .......................................................................#
15 .......................................................................#
16 .......................................................................#
17 .......................................................................#
18 ........................................................#####..........#
19 ........................................................#####..........#
20 ...............####....................................................#
21 ...............####.................................................G..#
22 .....................###......................##########################
23 .....................###......................##########################
24 #####################################.........##########################
25 #####################################.........##########################
26 #####################################.........##########################
27 #####################################.........##########################
28 #####################################.........##########################
29 #####################################^^^^^^^^^##########################
```
- 타일 수: Empty 1620, Solid 525, Anchor 5, Goal 1, Hazard 9. 앵커(행 우선): (65,8), (28,9), (53,9), (13,10), (41,11) → 픽셀 중심 (1048,136), (456,152), (856,152), (216,168), (664,184).
- 체크포인트(플레이어 중심):
  - start: col 3, groundRow 24 → (56, 373)
  - cp1: col 34, groundRow 24 → (552, 373)
  - cp2: col 47, groundRow 22 → (760, 341)
- 골: (68, 21) 중심 (1096, 344).
- 적 8마리 (`enemies` 배열, 좌표는 몸통 중심 px):
  - crawler (184, 377), patrolMinX 152, patrolMaxX 216 — 시작 지면~1차 아레나
  - crawler (440, 377), patrolMinX 392, patrolMaxX 536 — 1차 아레나 우측
  - turret (280, 310) — 1차 아레나 벽돌 발판(cols 15..18, top row 20) 위
  - moth (680, 264), home (680, 264) — 1차 갭 상공
  - crawler (840, 345), patrolMinX 824, patrolMaxX 880 — 2차 아레나(발판 P1 아래) 좌측
  - turret (936, 278) — P1 발판(cols 56..60, top row 18) 위
  - moth (1000, 248), home (1000, 248) — 2차 아레나 상공
  - crawler (1064, 345), patrolMinX 1000, patrolMaxX 1104 — 2차 아레나 우측(골 근처)
- `createCombatLevel(): LevelData`, `COMBAT_LEVEL_ROWS`, `COMBAT_LEVEL_ENEMIES`(또는 동등) export + `tests/combatLevel.test.ts`.

## 진행 보드

| 작업 | 담당 | 상태 |
| --- | --- | --- |
| 공유 타입(`level/types.ts`, `combat/state.ts`), 공격 정의(`combat/attacks.ts`) | 메인 | ✅ 완료 |
| `combat/enemies.ts` 타입 골격 + M2 작업 로그 | 메인 | ✅ 완료 |
| `combat/enemies.ts` AI·타겟팅 구현 + 테스트 (38+15개) | 서브에이전트 E1 | ✅ 완료 |
| `level/combatLevel.ts` + 테스트 (23개) | 서브에이전트 F | ✅ 완료 |
| `render/StageRenderer.ts` + `CombatFx.ts` + `scenes/StageScene.ts` 전투 렌더/HUD/이벤트 | 서브에이전트 G | ✅ 완료 (브라우저 확인) |
| `Simulation.ts` 전투·적·발사체·피격·히트스톱 통합 + 통합 테스트 (15개) | 메인 | ✅ 완료 |
| `tests/attacks.test.ts` (4개) | 메인 | ✅ 완료 |
| 적 부착 집게 속도 보정: 300 위치투영 → 240 + 속도 정렬(해제 모멘텀 보장) | 메인 | ✅ 완료 |
| HUD 하트 배치 조정(타이머 옆으로 밀착, 우측 안내와 간격 확보) | 메인 | ✅ 완료 |
| M2 제목/버전 v0.2.0-m2, README/design/스크린샷 갱신 | 메인 | ✅ 완료 |
| M2 전투 무대 완주 봇 테스트 (2개) | 서브에이전트 H | ✅ 완료 (13.00초 클리어, 킬 6, 리스폰 0) |
| M2 최종 커밋·배포 (`f90f291`, Actions 성공, 라이브 확인) | 메인 | ✅ 완료 |

### M2 완주 봇 결과 (서브에이전트 H, 2026-12-16)

- `tests/helpers/m2-route.ts` + `tests/m2-completion.test.ts`: 상태 기반 폐루프 봇으로 전투 무대(적 8마리) 완주. **13.00초(816프레임)**, 체크포인트 `[1, 2]` 순서 활성화, **리스폰 0회·피격 0회·HP 5/5 유지**.
- 전투 증명: 히트 10회(차단 2, 모멘텀 슬래시 5, 포탑 가드 브레이크 후 일반 3), 처치 6(크롤러 4 전부 + 갭 나방 1 + 포탑 1). 포탑 1은 점프→에어 대시로 탄을 넘긴 뒤 A1(차단)·A2(차단)·A3(가드 브레이크 2뎀)·A1·A2로 격파. 나방은 집게 후 5스텝 히트박스 예측으로 공중 모멘텀 슬래시(5뎀, 보너스 4).
- 생존한 적은 의도적으로 남긴 포탑 2(발판 위)와 나방 2뿐이며 테스트가 명시적으로 검증.
- 결정성: 같은 실행 2회 + 기록 입력 재생 시 동일 타임라인. 테스트 파일 2개, 실행 시간 ~1~2초.
- 참고: 포탑 2는 자기 발판 때문에 지상의 플레이어에게 시야가 막히고 공중에 뜬 플레이어에게만 발사하는 배치 특성이 있음(프로토타입 무대 한정, M3에서 레벨 조정 가능).
- M2 최종 테스트: M2 커밋 시점 268개(14파일) + M2 봇 2개 = 270개(15파일) → 이후 M3 모듈 추가로 전체 307개(17파일) 확인.

## 결정 사항 / 메모

- 적 후크 우선순위: 적 후보(콘 0.36rad·사거리 180px)가 있으면 표면/앵커보다 적 우선. (플레이어가 적을 정확히 겨냥했을 때만 적용되는 좁은 콘)
- 장갑 적은 3타(피니셔) 또는 모멘텀 슬래시로만 가드 브레이크. 일반 공격은 완전 차단(대미지 0) + `blocked` 이벤트.
- 터렛/크롤러는 접촉 피해 없음. 크롤러는 돌진(lunge) 중에만 meleeHitbox 활성. 나방은 비경직 상태에서 몸통 접촉 피해 1.
- 리스폰/수동 리셋 시 모든 적·발사체 초기화, HP 회복.
- M1 순수 이동 무대(`testLevel.ts`)와 완주 봇 테스트는 그대로 유지(무대에 `enemies`가 없으므로 영향 없음).
- M2 최종 수치는 전투 봇/브라우저 테스트 후 조정하고 이 문서에 기록한다.
