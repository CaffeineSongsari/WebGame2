# M3 계획 — 챕터 1 버티컬 슬라이스 (v0.1)

> 상태: **초안 (M2 완료 후 착수)** · 목표 버전: `v0.3.0-m3` (또는 v0.1.0 공개 빌드)
> M2 작업 로그: `docs/m2-worklog.md` · 설계 원칙: `docs/design.md`

## 목표

"M0 타이틀 → M1 스윙 → M2 전투" 위에 **실제 게임 흐름**을 얹는다.

1. **챕터 1 캠페인 (스테이지 3개 + 보스)**
   - `ch1-01` 전투 입문 무대: 현재 M2 전투 무대를 계승(이름/배경 테마 정리, 필요 시 소폭 조정).
   - `ch1-02` 스윙·퍼즐 무대: 수직 상승/넓은 갭/위험 지대/적 배치가 섞인 이동 중심 스테이지(새 맵, 체크포인트 3곳 이상, 골).
   - `ch1-03` 보스 무대: 짧은 진입 구간 + 보스 아레나. 보스 "이끼 뒤덮인 수호기계"와 전투 후 챕터 클리어.
2. **스테이지 진행 & 세이브 연동**
   - 스테이지 클리어 시 `clearedStages`에 기록, 다음 스테이지 해금, `chapterId/stageId/checkpointId` 갱신.
   - 체크포인트 활성화 시 `checkpointId` 저장 → 이어하기/재접속 시 해당 체크포인트에서 시작.
   - 3개 슬롯 UI(새 게임/이어하기/삭제/내보내기/가져오기) + 스테이지 선택 화면.
   - 스테이지 클리어 오버레이에서 "다음 스테이지 / 재도전 / 스테이지 선택".
   - 일시정지 메뉴(계속 / 체크포인트 재시작 / 스테이지 선택 / 설정) — Esc·Start.
3. **보스전**
   - 보스 전용 엔티티/AI(또는 EnemyType 확장) + 다단계 패턴 + 보스 HP 바 + 격파 연출/클리어 처리.
   - 핵심 루프(앵커 스윙 → 모멘텀 슬래시, 가드 브레이크, 대시 무적 회피)를 시험하는 패턴.
4. **임시 아트·사운드 업그레이드**
   - 스테이지별 배경 테마(폐허 실루엣/이끼/기계)와 타일 팔레트 변형(회색 박스 → 임시 픽셀 아트).
   - WebAudio 기반 절차적 효과음(점프/대시/후크/부착/해제/히트/모멘텀/가드 브레이크/피격/사망/체크포인트/골/UI) + 설정 볼륨 연동. 외부 오디오 파일 없이 코드로 생성.
5. **문서/배포**
   - README·design·worklog·CREDITS 갱신, 라이브 브라우저 검증, v0.1 버전 태그/커밋/배포.

## 게임 흐름

```text
Title
  ├─ 새 게임 → SlotSelect(new) → [빈 슬롯 선택 or 덮어쓰기 확인] → createNewGame → StageSelect(ch1-01 선택 가능)
  ├─ 이어하기 → SlotSelect(continue) → StageSelect(저장된 슬롯 불러오기)
  ├─ 설정 / 크레딧
SlotSelect: 3슬롯 요약(스테이지/클리어 수/플레이 시간/업데이트 시각), 슬롯별 내보내기/가져오기/삭제
StageSelect: 챕터 1 스테이지 카드(1-1, 1-2, 1-3 보스) — 클리어/해금 상태, 최고 기록, 현재 위치 표시, 뒤로
StageScene(slotId, stageId, startCheckpoint?):
  - 체크포인트 저장, 스테이지 클리어 시 저장(clearedStages, stageId=다음 스테이지, checkpointId=null, 최고 기록)
  - 골 오버레이: Enter/A 다음 스테이지(또는 챕터 클리어), R 재도전, Esc 스테이지 선택
  - 일시정지(Esc/Start): 계속 / 체크포인트에서 재시작 / 스테이지 선택 / 타이틀
  - 보스 스테이지: 보스 격파 시 골 오버레이/챕터 클리어 연출
```

### 세이브 스키마 활용 (기존 v1 그대로 사용)

- `chapterId`: `'ch1'`
- `stageId`: 현재/마지막으로 선택한 스테이지 (`'ch1-01' | 'ch1-02' | 'ch1-03'`)
- `checkpointId`: 마지막 활성화 체크포인트 id (`null`이면 스폰)
- `clearedStages`: 클리어한 스테이지 id 배열 (예: `['ch1-01']`)
- `collectibles`: 향후 수집품(이번 마일스톤에서는 선택)
- `upgrades`: `{ bestTimeMs['ch1-01']? }` 같은 기록은 별도 확장이 필요하면 `SAVE_VERSION=2` + 마이그레이션 추가. 우선은 `upgrades`를 사용하지 않거나 `bestTimes`를 별도 최상위 필드로 두지 말고, 클리어 기록은 `clearedStages`만 사용(최고 기록 표시는 선택 사항).
- 설정(`webgame2:settings`)에 오디오 볼륨은 이미 존재(master/music/sfx) → AudioService가 실제 반영.

## 스테이지 데이터/레지스트리

- `src/gameplay/campaign/stages.ts`:
  ```ts
  export interface StageDef {
    id: 'ch1-01' | 'ch1-02' | 'ch1-03';
    index: number; chapterId: 'ch1';
    name: string; subtitle: string; kind: 'combat' | 'swing' | 'boss';
    createLevel(): LevelData;        // 기존 createCombatLevel / createSwingLevel / createBossLevel
    theme: 'ruins' | 'canopy' | 'core'; // 렌더러 배경 테마
  }
  export const STAGES: readonly StageDef[];
  export function getStageDef(id: string): StageDef | undefined;
  export function getNextStageId(id: string): string | null;
  export function isStageUnlocked(stageId: string, clearedStages: readonly string[]): boolean;
  ```
- 새 무대 2개는 기존처럼 ASCII + `docs/m3-worklog.md`에 계약 고정 후 서브에이전트가 제작·테스트.
- 보스 무대는 짧은 진입 구간 + 넓은 아레나(앵커/천장 표면 포함).

## 보스 설계 초안 — "이끼 수호기계 모스 가디언" (가제)

- 외형: 거대한 4족/2족 고철 수호기계(약 64×56px), 몸통에 이끼/덩굴, 약점 코어(머리/가슴) 발광.
- HP: 24 (페이즈 2개: HP 50% 이하에서 격노).
- 아레나: 좌우 대칭에 가까운 넓은 방(약 40×20타일), 천장 앵커 2~3개, 좌우 발판 2개, 바닥은 위험 타일 없는 안전 지대(또는 낙사 없음).
- 패턴(페이즈 1):
  1. **포자 산탄**: 3방향(또는 5방향) 포자 발사(85px/s) → 대시 무적으로 회피/유도.
  2. **돌진**: 예고(0.6s, 몸 전체 발광) 후 플레이어 방향으로 220px/s 돌진(벽 충돌 시 경직 1.2s → 코어 노출 = 약점 피해 2배).
  3. **지면 충격파**: 점프 후 착지하며 좌우로 느린 충격파 2개(땅을 타고 이동, 점프로 회피).
- 패턴(페이즈 2, HP ≤ 50%):
  - 공격 속도/탄 수 증가, 돌진 2회 연속, 천장 앵커를 이용한 모멘텀 슬래시를 유도.
- 플레이어 딜: 일반 공격 1/1/2, 모멘텀 슬래시 +1~4, 코어 노출 시 피해 ×2(또는 가드 브레이크 필수). 보스 몸통은 `guarded`(가드 브레이크/모멘텀 필요)로 설정해 핵심 루프를 강제.
- 구현: `src/gameplay/combat/boss.ts` (또는 enemies 확장) + Simulation 통합(보스 이벤트/HP 스냅샷) + Renderer HP 바/연출. 보스도 결정론적 순수 AI로 구현하고 단위 테스트.
- 격파 시: 폭발 연출, `stageCleared` 이벤트 → 골 오버레이/챕터 클리어 화면.

## 사운드 (임시, 코드 생성)

- `src/core/audio/AudioService.ts`: WebAudio API 기반 (외부 파일 없음).
  - 효과음: jump, dash, hookAttach, hookRelease, hit (일반/모멘텀/차단), guardBreak, playerHurt, playerDied, enemyDied, checkpoint, goal, uiMove, uiConfirm, uiBack.
  - 배경음: 아주 단순한 저음 패드/아르페지오 루프(선택) 또는 환경 앰비언트. 설정의 master/music/sfx 볼륨 반영.
  - 브라우저 자동재생 정책: 첫 사용자 입력에서 AudioContext resume.
  - AudioContext 미지원/실패 시 조용히 무시.
- `StageScene`/`Menu`/`TitleScene`에서 이벤트에 맞춰 재생. 테스트는 오디오 없는 노드 환경에서도 안전하게(서비스는 브라우저에서만 생성).

## 화면/씬 추가

- `SlotSelectScene`: 3슬롯 목록. 슬롯 요약(스테이지명, 클리어 수, 플레이 시간, 저장 시각). 메뉴: 슬롯 선택(새 게임/이어하기), 선택된 슬롯 내보내기(JSON 다운로드), 가져오기(파일 선택), 삭제(확인). 새 게임으로 점유 슬롯 선택 시 덮어쓰기 확인. 마우스/키보드/게임패드 지원.
- `StageSelectScene`: 챕터 1 스테이지 3개 카드(잠금/해금/클리어), 선택 시 StageScene 시작. 하단에 슬롯 요약/뒤로.
- `PauseScene` 또는 StageScene 내 오버레이: 계속 / 체크포인트에서 재시작 / 스테이지 선택 / 설정(사운드) / 타이틀. 시뮬레이션 정지 상태.
- 타이틀 메뉴 갱신: 새 게임 / 이어하기 / 설정 / 크레딧 (+ 필요 시 연습장). 하단 문구 v0.1.

## 테스트/검증 계획

- 기존 123+ 테스트 유지 + M2 테스트(공격/적/전투 통합/전투 봇) 통과.
- 스테이지 레지스트리/해금 로직/세이브 연동 테스트.
- 새 스테이지 데이터 테스트(행 길이/체크포인트/적 지지/앵커 도달성).
- 보스 AI 테스트 + 보스 격파 봇/시뮬레이션 테스트(보스 HP 0 → 클리어 이벤트).
- 스테이지 완주 봇 테스트(최소 ch1-01은 기존, ch1-02도 가능하면).
- 브라우저 Playwright(로컬 dev 훅 + 프로덕션 프리뷰 + 라이브): 타이틀→슬롯→스테이지 선택→전투/보스→클리어→다음 스테이지→저장/이어하기, 일시정지, 내보내기/가져오기, 사운드 오류 없음.

## 작업 분할 (예정)

| 작업 | 담당 |
| --- | --- |
| 캠페인 레지스트리/해금/세이브 연동 + StageScene 파라미터화 | 메인 |
| SlotSelectScene / StageSelectScene / 일시정지 UI / 내보내기·가져오기 | 서브에이전트 |
| ch1-02 스윙 무대 / ch1-03 보스 무대 데이터 | 서브에이전트 |
| 보스 AI·전투 통합 + 테스트 | 서브에이전트 + 메인 |
| AudioService + 씬 연동 | 서브에이전트 |
| Renderer 테마/보스 HP 바/폴리시 | 서브에이전트/메인 |
| 봇/브라우저 검증, 문서·버전·배포 | 메인 |

## 리스크/결정 메모

- 범위 통제: 수집품·업그레이드·다중 챕터는 v0.1 이후. 챕터 1(3스테이지+보스)과 저장/진행 UI가 완성되면 v0.1 공개로 본다.
- 체크포인트 저장: `checkpointId`를 저장해 이어하기 시 해당 체크포인트에서 시작. 체크포인트 위치는 스테이지 레지스트리에서 id→index 매핑.
- 보스전에서 사망 시 체크포인트(보스 아레나 시작)로 복귀, 보스 HP/페이즈 초기화.
- 오디오는 테스트/헤드리스에서 문제 없도록 lazy init + try/catch.
