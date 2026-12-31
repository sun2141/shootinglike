# 페이지 주소

배포 주소: https://shooting-like.vercel.app — 모든 화면은 휴대폰(가로 390px 기준)에서 쓰도록 맞춰 둠.
관리자 대시보드(`app/admin/more/AdminMore.tsx`)의 바로가기와 같이 고친다.

## 사용자
| 주소 | 화면 | 비고 |
|---|---|---|
| `/` | 홈 | 비회원: '측정 시작' → `/start` · 찍는 방법(`/start#guide`) · 리더보드. 회원: 내 최고 기록 + 두 측정으로 바로 |
| `/start` | 측정 고르기 | "어디서 찍은 영상인가요?" 옆에서 → 구속 측정 / 공 뒤 대각선 → 프리킥 측정. 아직 안 찍었으면 구도별 요령. 회원은 홈에서 건너뛴다 |
| `/analyze` | 구속 측정 (옆에서 찍은 영상) | 서버 분석 `/api/analyze` |
| `/analyze/freekick` | 프리킥 측정 (대각선 뒤, 베타) | 분석은 전부 휴대폰 안에서 (서버 비용 없음). 장면 → 골대 → 공 → 확인 4단계 |
| `/phone-check` | 내 폰 확인 | A4 종이 영상으로 폰 화각을 재서 이 기기에 기억(그 폰으로 찍은 프리킥에 자동 적용) · 속도를 아는 샘플 킥 2개로 계산 확인. 프리킥 측정 첫 화면 아래와 결과 '참고'에서 들어감 |
| `/leaderboard` | 구속 순위 | 60초 캐시 |

## 관리자 (홈 '관리자' 버튼은 토큰이 저장된 기기에서만 보임 · 저장·삭제는 `ADMIN_REFERENCE_TOKEN` 필요)
| 주소 | 화면 | 비고 |
|---|---|---|
| `/admin` | 관리자 홈 | 측정 정확도(실제 킥 vs 스피드건 · 가상 영상 vs 정답 · 고칠 조건) → 내가 할 일(폰/Mac 표시, 바로 실행) → 자동으로 하는 일. 판단은 `lib/admin-status.ts` |
| `/admin/field` | 스피드건 현장 기록 | 현장마다 스피드건 숫자 넣기, 앱과 비교. `/[현장]` 숫자 넣기 · 영상과 견주기(찍은 시각으로 짝짓기, 다른 AI 교차 검증). 폰에 먼저 저장하고 서버와 합친다 (`lib/field.ts`, `lib/field-client.ts`) |
| `/admin/field/practice` | 스피드건 연습 | 현장 기록과 같은 화면. 연습 기록은 실제 기록 목록·전체 정확도·할 일에 넣지 않는다 (`Session.practice`). 설정에서 실제 ↔ 연습으로 옮길 수 있다 |
| `/admin/more` | 도구와 설정 | 나머지 관리 화면 바로가기 · DB 비용과 현황 · 자동화 자세히 (예전 대시보드) |
| `/admin/refauto` | 자동 분석 결과 | Mac 워커(`scripts/refauto`) 결과 확인·확정·제외·수정. `?tab=review` 처럼 탭 지정 가능 |
| `/admin/handheld` | 손촬영 테스트 | 손으로 들고 찍을 구도·방법 할 일 목록. 올라온 영상을 흔들림·각도·거리·높이·fps·화각·골대로 자동 분류 (`lib/handheld-tests.ts`) |
| `/admin/handheld/print` | 손촬영 테스트 A4 인쇄 | 항목별 그림 + 손으로 쓰는 칸 |
| `/share/handheld` | 손촬영 테스트 공유 (토큰 없음) | 체크리스트·그림·항목별 개수만. 파일 이름·영상은 안 보임. 검색 제외 |
| `/admin/lab` | 가상 영상 실험실 | 정답을 아는 가상 프리킥 영상·변형한 삼각대 영상으로 측정이 틀리는 조건 찾기. 자동 진행(조건을 스스로 골라 이어 감) · `/fixes` 앱에서 고칠 것(작업 내용 복사) · `/new` 새 실험 · `/[실험]` 조건별 결과 · `/[실험]/[영상]` 영상 하나. 만들기·측정은 Mac (`scripts/virtual-lab`) |
| `/admin/references` | 레퍼런스 정답표 | 속도를 아는 클립 일괄 업로드·비교 (PC 권장: 브라우저 ffmpeg) |
| `/admin/records` | 기록 관리 | 리더보드 기록 삭제 |

## Mac 에서만 (로컬)
| 주소 / 명령 | 내용 |
|---|---|
| `npm run ref:auto -- <영상 폴더> --review` → http://localhost:8765 | refauto 로컬 확인 페이지 |
| `npm run ref:eject` / `scripts/refauto/USB 안전하게 빼기.command` | 분석을 멈추고 영상 USB 꺼내기 |

## API (참고)
`/api/analyze` · `/api/leaderboard` · `/api/reference-calibration` · `/api/dataset/upload`(기본 꺼짐) ·
`/api/admin/overview`(대시보드 현황) · `/api/admin/handheld`(손촬영 테스트) · `/api/admin/lab`(가상 영상 실험) · `/api/admin/field`(스피드건 현장 기록 받기·합치기) · `/api/status/refauto`(공개, 숫자·상태만 — 매일 요약용) · `/api/status/handheld`(공개, 손촬영 항목별 개수만) · `/api/admin/references[/id]` · `/api/admin/records` · `/api/admin/refauto` (`/sync` `/images` `/image/[id]` `/edits` `/register`)
