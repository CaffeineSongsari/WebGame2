# M3 작업 로그 — 챕터 1 버티컬 슬라이스 (v0.1)

> M2와 동일한 방식: 계약을 먼저 고정하고, 진행 상황·결정을 계속 갱신한다. 큰 그림은 `docs/m3-plan.md`.
> 시작: 2026-12-16 · 목표 버전: `v0.3.0-m3` (v0.1 버티컬 슬라이스)

## 범위 (요약)

1. 캠페인 레지스트리(챕터 1: `ch1-01` 전투 → `ch1-02` 스윙 → `ch1-03` 보스) + 스테이지 해금/클리어 저장 + 체크포인트 저장.
2. 슬롯 선택(새 게임/이어하기/삭제/내보내기/가져오기) · 스테이지 선택 · 일시정지 UI.
3. 보스 "이끼 수호기계" AI/패턴/HP 바 + 보스 격파 → 골 활성화/클리어.
4. WebAudio 절차적 효과음/앰비언트 + 설정 볼륨 연동.
5. 스테이지 테마 배경/타일 팔레트(임시 아트), 문서/테스트/배포.

## 파일 계획

```text
src/gameplay/level/types.ts        + BossSpawn, LevelData.boss?
src/gameplay/level/swingLevel.ts   ch1-02 (서브에이전트 F)
src/gameplay/level/bossLevel.ts    ch1-03 (서브에이전트 E1)
src/gameplay/combat/boss.ts        보스 엔티티/AI (신규 서브에이전트 + 메인 검토)
src/gameplay/Simulation.ts         보스 통합, 골 게이팅, 이벤트 확장
src/gameplay/campaign/stages.ts    스테이지 레지스트리/해금/다음 스테이지
src/core/audio/AudioService.ts     WebAudio 효과음/음악 (서브에이전트 D)
src/scenes/SlotSelectScene.ts      슬롯 선택/내보내기/가져오기/삭제
src/scenes/StageSelectScene.ts     스테이지 선택
src/scenes/StageScene.ts           스테이지 파라미터화, 일시정지, 클리어→다음 스테이지, 오디오
src/scenes/TitleScene.ts           새 게임/이어하기 → SlotSelect, 버전/문구
src/render/StageRenderer.ts        테마 배경, 보스/보스 HP 바/충격파/이펙트, 일시정지 오버레이(또는 씬)
tests/                             stages, boss AI, 보스 시뮬레이션, 스테이지 봇, 기존 전체 유지
```

## 보스 계약 (`src/gameplay/combat/boss.ts`)

```ts
export type BossState =
  | 'intro' | 'idle' | 'windupVolley' | 'recoverVolley'
  | 'windupCharge' | 'charge' | 'recoverCharge' | 'chargeStun'
  | 'windupSlam' | 'slamJump' | 'recoverSlam'
  | 'staggered' | 'dead';

export interface BossSpawn {   // level/types.ts에 정의, LevelData.boss?: BossSpawn
  x: number; y: number; halfW: number; halfH: number; maxHp: number;
  floorY: number;              // 아레나 바닥 상단 y (보스 중심 y = floorY - halfH)
  minX: number; maxX: number;  // 보스 중심 x 이동 범위
}

export interface BossEntity {
  x: number; y: number; vx: number; vy: number;
  halfW: number; halfH: number; facing: 1 | -1;
  hp: number; maxHp: number; alive: boolean; phase: 1 | 2;
  state: BossState; stateTimer: number; actionCooldown: number; patternIndex: number;
  invulnTimer: number;         // 페이즈 전환/등장 연출 중 피해 무시
  hurtFlash: number; guardBrokenTimer: number; grounded: boolean;
  age: number; homeX: number; homeY: number;
}
export interface BossAiOutput { meleeHitbox: EnemyHitbox | null; projectiles: EnemyProjectileSpawn[]; }
export function createBoss(spawn: BossSpawn): BossEntity;
export function resetBoss(boss: BossEntity, spawn: BossSpawn): void;
export function updateBossAi(boss: BossEntity, player: EnemyPlayerView, dt: number): BossAiOutput;
```
(실제 필드/시그니처는 구현 에이전트가 세부 조정 가능하나, Simulation/Renderer가 쓰는 필드는 유지.)
- 보스는 `guarded=true` 취급: Simulation이 `guardBrokenTimer`를 관리(피니셔/모멘텀 슬래시로 1.8초 가드 브레이크, 벽 돌진 스턴 시에도 1.6초 설정), 가드 브레이크 중에는 모든 공격 정상 피해. 일반 공격은 차단(0 피해, blocked).
- 패턴: 3종 순환(포자 산탄 → 돌진 → 지면 충격파). phase 2(HP ≤ 50%)에서 탄 수/속도/연속 돌진 강화. 모든 공격은 예고(windup) 후 발동.
- 이벤트 추가: `hit.enemyType`에 `'boss'` 허용, `{ type:'bossDefeated'; x; y }`, 프로젝타일 kind `'spore' | 'shockwave'`.
- 골 게이팅: `LevelData.boss`가 있으면 보스가 살아있는 동안 Goal 타일 판정 무시; 보스 격파(`bossDefeated` + 사망 연출 종료 후 alive=false) 후 골 비콘 활성화 → 기존 goal 이벤트로 클리어.

## 캠페인/세이브 계약

```ts
// src/gameplay/campaign/stages.ts
export type StageId = 'ch1-01' | 'ch1-02' | 'ch1-03';
export interface StageDef {
  id: StageId; index: number; chapterId: 'ch1'; chapterLabel: string;
  name: string; subtitle: string; kind: 'combat' | 'swing' | 'boss';
  theme: 'ruins' | 'canopy' | 'core';
  createLevel(): LevelData;
}
export const CHAPTER1_STAGES: readonly StageDef[];
export function getStageDef(id: string): StageDef | undefined;
export function getNextStageId(id: StageId): StageId | null;
export function isStageUnlocked(id: StageId, clearedStages: readonly string[]): boolean; // index 0 always; others if previous cleared
```
- `ch1-01` = `createCombatLevel()`(M2 전투 무대, 이름/테마 정리), `ch1-02` = `createSwingLevel()`, `ch1-03` = `createBossLevel()`.
- StageScene 데이터: `this.scene.start('Stage', { slotId, stageId })`; StageScene는 저장 슬롯을 읽어 `stageId`에 맞는 레벨 생성, `checkpointId`가 있으면 해당 체크포인트 인덱스에서 시작(Simulation 옵션 `startCheckpointIndex` 추가 또는 StageScene에서 시작 체크포인트 override).
- 시뮬레이션 옵션 확장: `SimulationOptions { maxHp?: number; startCheckpointIndex?: number }` — 생성 시 `checkpointIndex` 설정 & 해당 위치에서 시작.
- 체크포인트 활성화 시 `saveData.progress.checkpointId = cp.id`, `stageId = 현재 스테이지`, 저장.
- 골 도달(goal 이벤트) 시: `clearedStages`에 stageId 추가(중복 제거), `stageId = nextStageId ?? 현재`, `checkpointId = null`, 저장. 클리어 오버레이: Enter/A → 다음 스테이지(또는 챕터 클리어 → 스테이지 선택), R → 재도전, Esc → 스테이지 선택.
- 일시정지(Esc/Start): 오버레이 메뉴(계속 / 체크포인트에서 재시작 / 스테이지 선택 / 타이틀). 시뮬레이션 정지, 오디오 유지. R은 기존처럼 처음부터 리셋.
- 새 게임: 슬롯 선택 → `createNewGame(slot)` 저장 → StageSelect(또는 ch1-01 바로 시작). 이어하기: 슬롯 선택(저장 있는 슬롯) → StageSelect.
- SlotSelect: 3슬롯 요약 + 내보내기(JSON 파일 다운로드)/가져오기(파일 input)/삭제. Title에서 새 게임/이어하기 진입.
- StageSelect: ch1 스테이지 3개 카드(잠금/해금/클리어), Enter/A 시작, Esc/B 뒤로(타이틀). 하단 슬롯 요약.

## 오디오 계약

- `AudioService` (서브에이전트 D): `unlock()`, `setVolumes({masterVolume,musicVolume,sfxVolume})`, `play(SfxName, opts?)`, `startMusic()`, `stopMusic()`, `isUnlocked()`.
- main.ts에서 `AudioService` 생성 후 registry `services.audio`로 등록(기존 GameServices 확장). 첫 사용자 입력(pointerdown/keydown/gamepad 버튼)에서 `audio.unlock()` + 필요 시 `startMusic()`. 설정 변경 시 `audio.setVolumes`. 이벤트별 `play()`는 StageScene/Title/Menu/StageSelect/SlotSelect에서 호출.

## 진행 보드

| 작업 | 담당 | 상태 |
| --- | --- | --- |
| M2 렌더러/HUD/씬 + M2 완주 봇 (13.00초 클리어) | G / H | ✅ 완료 (M2 `f90f291` 배포됨) |
| ch1-02 스윙 무대 (`swingLevel.ts` + 테스트 35개) | 서브에이전트 F | ✅ 완료 |
| ch1-03 보스 아레나 (`bossLevel.ts` + 테스트 31개) + `boss` 필드 연결 | 서브에이전트 E1 / 메인 | ✅ 완료 |
| AudioService + 테스트 (19개) | 서브에이전트 D | ✅ 완료 |
| 보스 AI 모듈 (`combat/boss.ts` + 테스트 31개) | 서브에이전트 (보스AI) | ✅ 완료 |
| 오디오 코어 연결(main.ts unlock/music, services, Settings, StageScene SFX) | 메인 | ✅ 완료 |
| 시뮬레이션 시작 체크포인트 옵션(`startCheckpointIndex`) + 테스트 | 메인 | ✅ 완료 |
| 보스 시뮬레이션 통합(장갑/가드 브레이크/포자/충격파/페이즈2/리스폰/골 게이팅) + 테스트 6개 | 메인 | ✅ 완료 |
| 캠페인 레지스트리(`campaign/stages.ts`) / 진행 헬퍼(`progress.ts`) + 테스트 10개 | 메인 | ✅ 완료 (`ch1-02` 연결됨) |
| 타이틀 → SlotSelect/이어하기 흐름 갱신 | 메인 | ✅ 완료 |
| 보스·충격파 렌더링 + 보스 HP 바 + 보스 이펙트 | 서브에이전트 G (후속) | ✅ 완료 (상태별 연출·HP 바·충격파·디버그) |
| SlotSelectScene / StageSelectScene / ui/card·Toast | 서브에이전트 (메뉴 UI) | ✅ 완료 (동작 132체크 + 브라우저 검증) |
| StageScene M3 리팩터(스테이지 파라미터화·체크포인트/클리어 저장·일시정지·다음 스테이지) + main 씬 등록 | 메인 | ✅ 완료 |
| 스윙 무대 완주 봇 테스트 (`swing-route.ts` + `swing-completion.test.ts`, 2개) | 서브에이전트 F | ✅ 완료 (14.97초, 체크포인트 3, 리스폰 0) |
| 테마 배경/타이틀·문서·버전 v0.3.0-m3 | 메인 | ✅ 완료 |
| 최종 검증(테스트 354개·프로덕션 빌드·브라우저 흐름) 및 커밋/배포 | 메인 | 🔄 진행 중 |

### ch1-02 스윙 무대 완주 봇 결과 (서브에이전트 F)

- `tests/helpers/swing-route.ts` + `tests/swing-completion.test.ts` (2개): 실제 `createSwingLevel()`(적 5·위험물 포함)을 상태 기반 봇으로 완주. **14.97초**(908프레임, 피격 히트스톱 2회로 타이머 10스텝 손실), 체크포인트 `[1,2,3]` 순서 활성화, **리스폰 0·사망 0**, 골 발판 위 `(1339.5, 85.0)` 착지.
- 후크 10회(표면 1회: 갭 A 천장 슬래브 + 앵커 9회 전부 사용), 점프 2회, 대시 0회. 테라스 B에서 크롤러 근접 1회·포탑 포자 1회 피격(HP 4→3) 후 cp2에서 HP 5 회복, 적은 처치하지 않고 통과. 결정성/입력 재생 검증 포함.

### 최종 검증 (2026-12-16)

- `npm.cmd test`: **21개 파일, 354개 통과** (M1 봇 2 + M2 봇 2 + 스윙 봇 2 포함).
- `npm.cmd run typecheck`, `npm.cmd run build` 통과, 프로덕션 번들에 `__webgame` 개발 훅 미포함 확인.
- 로컬 개발 서버 브라우저 검증(오류 0):
  - 타이틀 → 새 게임 → 슬롯 2 생성 → (슬롯 데이터 수정) → 이어하기 목록 → `E` 내보내기(파일 다운로드 `webgame2-slot2-20261216-0233.json`) → `I` 가져오기(파일 선택으로 슬롯 1에 복사) → `Delete` 삭제 확인 → 빈 슬롯 내보내기 토스트 → 새 게임에서 점유 슬롯 덮어쓰기 확인·취소·확정(슬롯 초기화)까지 전부 정상.
  - 새 게임 → 슬롯 1 → 스테이지 선택 → CH.1-01 시작 → 일시정지/계속 → 골 도달: `스테이지 클리어!` 오버레이, `clearedStages=['ch1-01']`, `stageId='ch1-02'` 저장 → Enter로 CH.1-02 진입(적 5) → cp1 텔레포트: `checkpointId='cp1'` 저장 → 일시정지 → 스테이지 선택 → CH.1-02 재진입: cp1(376,373)에서 시작·`checkpointIndex=1` 확인 → 골 도달: `clearedStages=['ch1-01','ch1-02']`, `stageId='ch1-03'` → Enter로 보스 스테이지 → 보스 아레나/공격 연출 → 가드 브레이크 상태에서 콤보로 격파(`bossDefeated`, 보스 dead) → 골 도달: `챕터 1 클리어!` 오버레이, `clearedStages` 3개·플레이 시간 저장 → Enter로 스테이지 선택(전부 클리어 표시).
  - 가상 게임패드/키보드 입력, 오디오 언락(`audio.isUnlocked() === true`), 일시정지 오버레이(스크롤 팩터 0 수정 후 메뉴 표시 확인).
- 프로덕션 프리뷰 빌드 검증(개발 훅 없음, 오류 0·실패 요청 0): 타이틀 → 새 게임/슬롯 → 스테이지 선택 → CH.1-01 실제 이동·점프·공격·대시 → 일시정지 → 스테이지 선택 → 타이틀 → 이어하기 → 슬롯 → 스테이지 선택, 플레이 시간 저장(3.09초) 확인.

### 알려진 한계 / M4+ 후보

- v0.1 범위: 챕터 1(3스테이지+보스)까지. 챕터 2+, 수집품/업그레이드, 최고 기록 저장, 정식 아트/음악, 키 리맵은 미구현.
- 보스전은 수동 플레이 외에 봇 완주 테스트가 없음(보스 AI 31개 단위 테스트 + 시뮬레이션 통합 6개 + 브라우저 격파 흐름으로 검증).
- 스윙 무대 봇은 적을 처치하지 않고 통과하는 경로(피격 2회). 전투 포함 완주 경로는 아님.
- `SlotSelect`의 가져오기 파일 선택은 헤드리스에서 `filechooser` 이벤트로 검증됨. 실제 OS 파일 대화상자는 수동 확인 권장.

### ch1-02 스윙 무대 요약 (서브에이전트 F)

- `CH.1-02 잠식된 수로`: 88×32 타일(1408×512), Empty 2176 / Solid 601 / Anchor 9 / Goal 1 / Hazard 29.
- 경로: 시작 테라스 → 갭 A(10칸, 천장 슬래브 표면 후크만으로 통과, 앵커 없음) → 테라스 B(cp1, 포탑 발판·크롤러) → 갭 B(12칸, 앵커 4개 체인, 나방) → 테라스 C(cp2, 크롤러·나방) → 구덩이 D → 타워 D(12타일 상승, 앵커 D1→D2→D3) → 마지막 갭 → 고지 발판 E(골, cp3는 타워 위).
- 체크포인트: start (56,405), cp1 (376,373), cp2 (968,373), cp3 (1176,181). 적 5마리(크롤러 2·포탑 1·나방 2), 모든 체크포인트에서 110px 이상 떨어짐.
- 앵커 9개(행 우선): (83,2),(78,6),(71,7),(69,12),(48,13),(45,10),(42,12),(67,17),(39,15).
- 검증: `findGrappleTarget`로 주요 후크 경로 확인, 임시 봇으로 적 없이 12.82초 / 실제 적 포함 14.85초 클리어(체크포인트 3곳, 리스폰 0회, 피격 2회는 cp2에서 회복). `tests/swingLevel.test.ts` 35개 통과.
- 참고: 고지 발판 E 아래(82~86열)는 낙하 리스폰 구간(위험 타일 아님). 테라스 B의 포탑/크롤러는 정면 돌파 시 1~2대 맞을 수 있음.

## 결정 사항 / 메모

- 세이브 스키마 v1 유지: `stageId`, `checkpointId`, `clearedStages`를 그대로 활용. 최고 기록/수집품은 v0.1 범위에서 보류.
- 보스 스테이지 골은 보스 격파 전까지 비활성(Goal 판정 무시). 보스 사망 연출 후 골 비콘 활성화.
- 챕터 1 완료 후 "챕터 클리어" 오버레이 → 스테이지 선택/타이틀. 다중 챕터는 v0.1 이후.
- 오디오는 외부 파일 없이 WebAudio 합성. Node 테스트에서는 컨텍스트 미주입 시 no-op.
