# WebGame2 — 이끼에 잠식된 폐허 (가제)

문명이 무너진 뒤 오랜 시간이 흐른 세계를 누비는 **횡스크롤 스윙 액션 플랫포머**입니다.
자유 부착 후크로 폐허 사이를 swinging하며, 운동량을 실어 근접 전투로 이어 가는 싱글 플레이 웹게임을 목표로 합니다.

- **플레이 링크**: <https://caffeinesongsari.github.io/WebGame2/>
- **현재 버전**: `v0.0.1-m0` (M0 개발 프리뷰 — 프로젝트 기반 + 배포 파이프라인)
- **기술 스택**: TypeScript · Vite · Phaser 3 · Vitest · GitHub Pages (GitHub Actions 자동 배포)

> [!NOTE]
> 현재는 M0 단계입니다. 타이틀·설정·크레딧·임시 무대 화면과 세이브/입력 기반이 동작하며,
> 실제 스윙 무대와 전투는 M1~M2에서 구현합니다. 게임 이름은 아직 가제입니다.

![M0 타이틀 화면](docs/images/m0-title.png)

## 현재 구현된 것 (M0)

- 480×270 내부 해상도, 창 크기에 맞춘 정수 배율 스케일링(픽셀 아트)
- Phaser 장면 흐름: 타이틀 → 임시 무대 → 설정 / 크레딧
- **입력 추상화**: 키보드·마우스·게임패드를 논리 액션으로 통합, 프레임 단위 press/release 에지, 빠른 탭 래치
- **세이브 시스템**: `localStorage` 버전 관리 스키마, 슬롯(서비스는 3슬롯 지원, UI는 현재 슬롯 1 사용),
  3초 자동 저장, 플레이 시간 누적, 이어하기, 덮어쓰기 확인, JSON 내보내기/가져오기, 저장 실패 시 메모리 폴백
- **설정**: 마스터/음악/효과음 볼륨, 화면 흔들림, 전체 화면. 별도 키에 즉시 저장
- 절차적으로 그린 픽셀 아트 폐허 배경(외부 이미지 에셋 없음), Galmuri11 한글 픽셀 폰트 번들
- GitHub `main` 푸시 시 타입 검사 → 단위 테스트 → 빌드 → GitHub Pages 배포

## 조작 (M0 프리뷰)

| 동작 | 키보드 / 마우스 | 게임패드 (표준 매핑) |
| --- | --- | --- |
| 메뉴 이동 | `↑` `↓` 또는 `W` `S`, 마우스 호버 | 왼쪽 스틱 / D-pad |
| 확인 · 활성화 | `Enter` `Space`, 마우스 왼쪽 클릭 | `A` |
| 값 조절 (설정) | `←` `→` | D-pad 좌우 |
| 뒤로 | `Esc` | `B` |

게임플레이 조작 초안(공격 `J`/좌클릭, 후크 `K`/우클릭, 대시 `Shift`/`LB` 등)은
[`docs/design.md`](docs/design.md)에 정리해 두었고 M1에서 확정합니다.

## 개발 방법

Node.js 22 이상을 권장합니다.

```bash
npm install
npm run dev        # 로컬 개발 서버
npm run test       # 단위 테스트 (Vitest)
npm run typecheck  # TypeScript 검사
npm run build      # 타입 검사 + 프로덕션 빌드 (dist/)
npm run preview    # 빌드 결과 미리보기
```

> Windows PowerShell에서 `npm.ps1` 실행 정책 오류가 나면 `npm.cmd run dev`처럼 `npm.cmd`를 사용하세요.

### 프로젝트 구조

```text
.github/workflows/deploy.yml   GitHub Pages 자동 배포
public/                        favicon, 폰트 라이선스 사본
src/
  main.ts                      게임 부트, 캔버스 정수 배율, 입력 프레임 연결
  config.ts                    해상도·타일 크기·버전 상수
  assets/fonts/                Galmuri11 (OFL 1.1)
  core/
    input/                     액션 정의, 기본 바인딩, InputService
    save/                      스키마·마이그레이션·저장소·SaveService
    services.ts                게임 레지스트리 서비스 접근자
  scenes/                      Title, Stage(임시), Settings, Credits
  ui/                          팔레트, 텍스트 스타일, 패널, 절차적 배경, Menu
tests/                         세이브·입력 단위 테스트
docs/                          설계 노트, 이미지
```

### 세이브 저장 키

GitHub Pages 프로젝트 사이트는 `username.github.io` 오리진을 여러 저장소가 공유하므로 모든 키에 `webgame2:` 접두사를 붙입니다.

| 키 | 내용 |
| --- | --- |
| `webgame2:save:slot:1` ~ `3` | 슬롯별 진행 데이터 (스키마 `version: 1`) |
| `webgame2:settings` | 볼륨·화면 흔들림 설정 (스키마 `version: 1`) |

세이브는 브라우저/기기에 저장되며 서버 동기화는 없습니다. 자세한 스펙은 [`docs/design.md`](docs/design.md)를 참고하세요.

## 배포

`main` 브랜치에 푸시하면 GitHub Actions가 자동으로 검사·테스트·빌드를 거쳐 GitHub Pages에 배포합니다.
Vite의 `base: './'` 설정 덕분에 저장소 하위 경로(`/WebGame2/`)에서도 에셋이 상대 경로로 로드됩니다.

## 문서

- [설계 노트](docs/design.md) — 세계관, 후크/전투 규칙, 조작, 세이브 스펙, 마일스톤
- [크레딧 및 라이선스](CREDITS.md)
