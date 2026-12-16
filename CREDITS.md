# 크레딧 및 라이선스

## 게임

- **WebGame2** (가제) — 기획·개발: CaffeineSongsari

## 사용 중인 소프트웨어와 폰트

| 이름 | 용도 | 라이선스 | 출처 |
| --- | --- | --- | --- |
| [Phaser](https://phaser.io/) 3.90.0 | 게임 엔진 | MIT | <https://github.com/phaserjs/phaser> |
| [Vite](https://vite.dev/) 7 | 빌드 도구 (개발용) | MIT | <https://github.com/vitejs/vite> |
| [TypeScript](https://www.typescriptlang.org/) 5.9 | 언어 (개발용) | Apache-2.0 | <https://github.com/microsoft/TypeScript> |
| [Vitest](https://vitest.dev/) 3 | 테스트 러너 (개발용) | MIT | <https://github.com/vitest-dev/vitest> |
| [Galmuri11](https://github.com/quiple/galmuri) | 한글 픽셀 폰트 | SIL Open Font License 1.1 | © quiple. 라이선스 전문: [`public/licenses/galmuri-OFL.md`](public/licenses/galmuri-OFL.md) |

## 그래픽·사운드

- **M0~M6 임시 그래픽**: 타이틀 배경, 메뉴·슬롯/스테이지 선택 카드, 무대 타일, 플레이어, 적 4종(크롤러·포탑·나방·경비 드론), 보스 "이끼 수호기계"·"철골 감독기계", 로프·조준선·공격 궤적·이펙트·발사체·충격파, 쓰러진 관리 로봇 잔해·후크 부품·이끼 낀 뿌리·공사장 철판 장애물, 꺼진/켜진 앵커, 테마 배경 7종(`ruins`·`canopy`·`core`·`surface`·`steel`·`tower`·`manager` — 지상/철골 스카이라인·타워크레인·철골 골조, 푸른 유리 아트리움·서버 기둥, 새벽 파노라마 창·초록 지붕 스카이라인), 표지판·단말기 소품, 관리자 인증 문(48×50 슬라이딩 패널·락 램프)·인증 배너, 엔딩 씬의 새벽 도시·덩굴·지붕 정원·생존자 오두막/등불/경작지/신호 마스트·비콘·주인공 실루엣·새/나뭇잎/별/LED 등 모든 픽셀 아트를 외부 이미지 없이 Phaser Graphics 코드로 직접 생성했습니다.
- **M3~M6 사운드**: 외부 오디오 파일이나 샘플을 사용하지 않았습니다. 효과음 28종(후크 획득·장애물 파괴·환경 서사 `lore`·관리자 인증 `auth` 포함)과 앰비언트 루프는 모두 WebAudio API의 오실레이터·게인 엔벨로프·필터·노이즈 버퍼로 코드에서 실시간 합성합니다(`src/core/audio/AudioService.ts`).

## 무료 에셋 도입 규칙

향후 CC0 등 무료 에셋을 도입할 때는 아래 표에 **에셋명, 제작자, 출처 URL, 라이선스**를 빠짐없이 기록합니다.
라이선스 조건(저작자 표시 의무, 재배포 금지 등)이 있는 에셋은 사용 전에 프로젝트 적합 여부를 확인합니다.

| 에셋 | 제작자 | 출처 | 라이선스 | 사용 위치 |
| --- | --- | --- | --- | --- |
| _(아직 없음 — 전부 코드 생성)_ | | | | |
