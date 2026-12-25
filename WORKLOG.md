# WORKLOG — Claude · Codex 협업 로그

> 코덱스와 함께 작업하는 프로젝트입니다. **작업을 마칠 때마다 이 문서 맨 위에 새 항목을 추가**해 양쪽이 최신 변경을 공유합니다.
> 형식: 날짜 / 작업자 / 변경 요약 / 영향 파일 / 후속 필요사항.

---

## 2026-12-24 · Claude — 손떨림·어두운 영상·공 바로 뒤에서 못 재던 것 고침

- 사용자 요청: 실험실의 '고칠 조건' 으로 측정 개선. 프로그램 오류를 고친 뒤 다시 잰 결과에서 진짜로 약한 것만 원인을 찾아 고침. 가상 영상 숫자에 맞춘 보정값은 없음.
- **손떨림** (`lib/rearview/stabilize.ts` 새, `analyze.ts`): 전에는 화면을 통째로 옮기기만 해서, 폰이 돌아가면 가장자리(골대 쪽)가 10px 넘게 어긋났다. 이제 화면이 3px 넘게 움직이면 폰의 회전 3축을 골대와 그 뒤 무늬로 맞춰, 모든 장면을 기준 장면에서 본 그림으로 돌려놓고(`SteadySource`) 나머지 계산을 그대로 한다. 삼각대 영상은 이 길로 가지 않는다. '카메라가 많이 움직였습니다' 실패는 무늬를 맞추지 못한 장면이 20% 넘을 때만.
- **공 크기** (`track.ts fitTappedBall`): 탭한 자리가 몇 px 만 달라도 옆의 다리·그림자까지 묶은 25~45% 큰 원이 잡혔다(09 영상이 22% 낮게 나온 원인). 테두리가 온전히 이어지지 않으면 탭한 곳 둘레 여러 자리에서 다시 맞춰 가장 온전한 원을 쓴다. 어두운 영상은 잡음을 펴고 밝기에 맞춰 테두리를 본다.
- **공 바로 뒤 10°** (`track.ts avoid`, `analyze.ts`): 차는 사람의 흰 양말을 공으로 따라갔다. 금세 놓치면 그 자취를 빼고 다시 찾는다.
- **첫 점** (`physics.ts fitFlight`): 발이 막 떠난 장면의 번진 공 위치가 첫 속도를 틀어 놓던 것. 그 점을 빼고 맞춘 궤적에서 크게(12px 넘게) 벗어나 있으면 뺀다. 정상 영상에서는 1px 아래라 걸리지 않는다.
- 결과 (속도 오차, 전 → 후)
  - 강한 손떨림: 측정 0/9 → 12/12, 최대 8.0%. 약한 손떨림(가상): 최대 6.9% → 5.4%.
  - 아주 어둡게 한 실제 영상 6개: 가운데값 10.3% → 2.3%. 09 원본: −22% → −2.6%.
  - 10° 어른 골대: 1개 실패 → 3개 모두 측정(최대 3.2%). 다른 가상 조건 27개는 모두 측정되고 대부분 2% 안(저녁 110km/h 6.1%, 고치기 전 8.1%).
  - 실제 영상 회귀 14개 모두 측정. 삼각대 12개는 값이 그대로. 손에 든 2개: near-los-01 101.7 → 100.7(정답 범위 96~101), kakao720-lob-01 69.5 → 65.9(실제 속도 모름, 예전 확인 범위 61~68).
- near-los-01 의 손으로 찍은 정답 좌표는 옛 평행이동 보정을 거친 값이라 몇 px 어긋나 있다. 공을 다시 찍어 회전까지 되돌리면 102~110 km/h. 정답 범위는 아직 바꾸지 않음.
- 남은 것: 강한 손떨림에서 공을 골대까지 못 따라가는 경우가 있음(그때 오차 4~6%). 유소년 골대는 실험실이 다시 잰 뒤 확인. 흔들린 영상은 장면을 한 번 더 훑어 크롬(소프트웨어 디코딩)에서 34초 → 67초였고 회전 맞춤 자체는 3.6초뿐이다. 실제 폰에서의 시간은 재지 않음. `scripts/refauto` 의 파이썬 계산은 그대로.
- 사용자가 배포를 정해(12-25) main 에 반영. kakao720-lob-01 기준값(baseline)을 65.9 로 바꿈. Mac `git pull` 뒤 실험실이 새 코드로 다시 잰다.

## 2026-12-24 · Claude — 가상 영상 실험이 모두 '측정 실패' 로 나온 것 고침

- 사용자가 붙여 준 '앱에서 고칠 것' 29개 조건이 전부 100% 실패였음. **측정식 문제가 아니라 Mac 에서 측정 프로그램이 켜지지 못한 것** (522건 모두 같은 오류). launchd PATH 에서 `/usr/local/bin/node` v14 가 먼저 잡혀 `npx` 가 `Cannot find module 'node:path'` 로 죽음. 오류의 마지막 줄 `}` 만 남겨 원인도 안 보였음. 같은 영상을 nvm node 18·20·22 로 재면 70.9 km/h(정답 70).
- `scripts/virtual-lab/lab.py`: Mac 에 있는 node 를 모아 이 컴퓨터용(arm64)·새 버전부터 **실제로 측정 프로그램을 켜 보고** 되는 것을 쓴다(18 미만, node 없는 nvm 폴더, x64 는 걸러짐). 오류는 `Error:` 줄을 남긴다. 처음부터 잇달아 3개가 프로그램 멈춤이면 실험을 멈추고 이유를 올린다.
- 서버: 하나도 못 잰 실험은 '완료' 가 아니라 '실패' (`isBroken`). 이미 저장된 14개도 실패로 읽어 '고칠 것' 과 자동 진행의 '다 쟀음' 에서 빠진다. 자동 진행은 Mac 의 커밋(version)이 바뀌면 스스로 다시 시작.
- `lib/rearview` 는 안 바뀜. 배포 + Mac `git pull` 뒤 처음부터 다시 재고, 진짜 고칠 조건은 그 결과로 정한다.

## 2026-12-24 · Claude — 폰 화각 재기 · 내 폰 확인 (/phone-check)

- 사용자 질문·요청: 가상 프리킥 측정을 폰으로 확인할 수 있나, 방향을 정해 시스템을 고쳐 달라. → 남은 가장 큰 오차(폰 화각)를 고치고, 새 킥 촬영 없이 폰에서 확인하는 화면을 만듦.
- **화각 재기** (`lib/lens`): `paper.ts` 가 장면에서 A4 네 모서리를 찾고, `solve.ts` 가 여러 방향의 모서리로 초점거리/영상 긴 변을 푼다. 36장면, 모두 폰 안에서. 1σ 가 2% 를 넘으면 저장하지 않고 다시 찍어 달라고 한다.
- **자동 적용** (`profile.ts`): localStorage `fk-lens-profiles` 에 기종·35mm 환산·해상도·fps 와 함께 기억. 같은 기종·렌즈 영상이면 `focalPrior` 로 넣는다(등급 '측정' 가능). 해상도나 fps 가 다르면 σ 0.04 로 넓게. 기종을 모르는 영상(카톡 전송 등)은 자동으로 쓰지 않고 결과 '참고' 에 "내 폰으로 찍었어요" 버튼.
- 화각을 안 쟀어도 파일에 0.5배·망원 렌즈가 적혀 있으면(최근 iPhone) 그 값으로 어림한다. 1배(20~35mm)는 폰마다 보정으로 잘리는 정도를 확인하지 못해 기본값 0.74 그대로.
- **내 폰 확인** 화면: A4 재기가 끝나면 샘플 킥 2개(정답 70·110km/h, `public/phone-check`, 2.5MB)를 앱 계산 그대로 재서 정답과 견준다. 샘플은 그 화면에서만 받게 서비스 워커 미리 받기에서 뺌(`next.config.ts`).
- `lib/virtual-lab/measure-clip.ts` (새): Mac `measure.mts` 의 측정 순서를 옮겨 폰 화면과 같이 쓴다. `measure.mts --lens-known` 은 화각을 1% 로 아는 폰처럼 잰다.
- 결과: 가상 킥 lens 0.66·0.74·0.84 각 3개, 속도 오차 최대 11.7% → 2.3% (기본 0.74 포함 전부 '측정' 등급). A4 검사(`npx tsx scripts/lens/check.mts`) 8가지 정상 조건 0.2% 안, 거의 위에서만 찍으면 2.8%. 0.5배(0.42) 킥은 약 60% → 3.5% 안(가상 화각이 어림식과 비슷한 값이라 참고용). 크롬에서 A4 → 샘플 → 프리킥까지 확인(정답 90: 82 → 90).
- `lib/rearview` 는 안 바뀜 → 화각을 재지 않은 1배 영상의 결과는 전과 같고, 실제 영상 회귀는 다시 돌리지 않음.
- **아직 확인 못 한 것**: 실제 폰으로 찍은 A4 영상(검사는 그린 장면). OpenCV 공개 체스판 사진 13장으로는 +2.6%(그 카메라는 화면 가운데가 3.5% 어긋남). 폰이 가까운 종이에 초점을 맞출 때 화각이 1% 안팎 달라지는 것은 오차 범위에만 넣음. 배포는 사용자 확인 뒤.

## 2026-12-24 · Claude — 가상 영상 실험실 자동 진행 · 앱에서 고칠 것 · 프리킥 측정 고침

- 사용자 요청: 조건을 자동으로 골라 이어서 진행, 결과를 정리해 실제 앱에 적용.
- **자동 진행** (`lib/virtual-lab/auto.ts` `nextAuto`): `/admin/lab` 스위치를 켜 두면 Mac 이 할 일이 없을 때 서버가 다음 실험을 만든다. ① 모든 조건 한 번씩(4묶음, 204개) ② 기준을 벗어난 단계만 다른 킥으로 9번까지 ③ 끝. `lib/rearview` 코드가 바뀌면(git tree hash) 처음부터 다시 재서 전후를 견준다. Mac 에서 실패하면 멈추고 이유를 보여 준다(껐다 켜면 다시). 상태는 `RefautoState` 의 `vlab-auto`.
- API: `op auto {on}`, `op next {code}`; `finish` 응답에 다음 실험이 붙어 와 이어서 한다. 옛 `GET ?open=1` 은 아직 pull 안 한 Mac 용으로 남김. **Mac 에서 `git pull` 해야 동작.**
- **앱에서 고칠 것** (`/admin/lab/fixes`): 끝난 실험을 모아 오차가 큰 조건부터, 막힌 단계와 볼 파일까지. "작업 내용 복사하기" 로 Claude·Codex 에 그대로 붙여 넣는다. 고쳐진 것은 전후 숫자.
- 새 조건 `lens`(폰 화각 0.66·0.74·0.84), 킥 4번부터는 씨앗 난수로 만든 다른 킥.
- **측정 고침** (가상 영상에서 찾고 실제 영상에서 확인):
  - `calibrate.ts predictedBallPx`: 화면 가운데에서 벗어난 공이 타원으로 커 보이는 것을 넣음.
  - `track.ts outerRim` (새): 멈춘 공 테두리를 바탕(잔디) 색과의 차이로 찾는다. 전에는 밝기 경계만 봐서 공의 어두운 무늬가 테두리에 걸리면 4~9% 작게 잡았다. 위의 식 오류와 서로 가려져 보통 구도에서는 티가 안 났다. `fitTappedBall`(화면·검사 도구 공용)이 쓰고, `analyze.ts` 의 차기 직전 장면 다시 맞춤은 중심만 옮기고 크기는 고른 장면 값을 지킨다(전에는 사람이 고친 크기도 덮어씀).
  - `track.ts bigBall`: 공이 폰에서 3m 안팎이라 골대 높이의 0.6배보다 클 때.
  - `track.ts ballCenter`: 날아가는 공의 밝은 쪽이 아니라 윤곽 가운데.
  - `analyze.ts`·`goal-detect.ts`: 저녁처럼 어두우면 밝기 기준을 낮추고, 골대는 밝혀서 한 번 더 찾는다(이때는 사람에게 확인받음).
- 결과: 가상 영상 12개(30°·60°·3m·6m·저녁·90km/h) 속도 오차 가운데값 4.1% → 0.6%, 최대 74% → 2.0%, 측정 실패 1 → 0. 실제 영상 회귀 14개는 모두 측정되고, 정답이 있는 13개의 평균 차이 5.0% → 4.0%. 기준값과 3% 넘게 달라진 것: rf-04 +3.6, rf-05 −3.1, IMG_0024 +4.5(30fps +9.9), IMG_0026 −5.4, near-los-01 +9.6(101.7, 손으로 잰 범위 96~101). 이 '정답'은 레이더가 아니라 예전 식으로 사람이 확정한 값이라 참고용. 사용자가 배포를 정해(12-24) 기준값(baseline)을 새 값으로 바꿈.
- `cases.json` 의 rf-* 공 위치·크기를 새 맞춤 값으로 바꿈(앱이 이제 그렇게 잡으므로).
- 자동 진행을 임시 서버에서 돌려 첫 묶음 36개 완료 → 다음 묶음으로 넘어가는 것까지 확인. 새로 찾은 것: **폰 화각이 기본값(0.74)과 다르면** 0.66 에서 +8~12%, 0.84 에서 −7~−10%. 다음에 고칠 1순위.
- 아직 안 됨: 폰 화각, 강한 손떨림, angle-10-2(공 놓침). **`scripts/refauto`(Mac 레퍼런스 계산, Python)는 안 고침** (따로 만든 식이라 공 크기 맞춤 문제가 거기에도 있는지는 확인 필요).

## 2026-12-23 · Claude — 가상 영상 실험실 (/admin/lab)

- 직접 찍은 영상 없이 측정을 고치려고, 정답을 아는 영상으로 앱이 틀리는 조건을 찾는 관리자 화면 (사용자가 시안 확정).
- **가상 영상** (`scripts/virtual-lab/world.py`·`render.py`): 실제 규격 골대·공으로 킥 장면을 OpenCV 로 그림. 물리(속도에 따라 변하는 공기저항)·카메라를 앱 코드와 따로 만들어, 앱 식이 틀리면 오차로 드러난다. 기본 장면 + 조건 9개를 하나씩. 초점거리는 앱 기본값(0.74)과 같게 둠 — **폰마다 다른 화각은 아직 실험 조건이 아님.**
- **기존 영상 변형** (`degrade.py`): cases.json 의 삼각대 영상 6개에 손떨림·저화질·30fps·어둡게·카톡 압축. 원본도 같이 재서 비교.
- **측정** (`measure.mts`): 앱과 같은 순서(골대 자동 찾기 → 공 원 맞춤 → `analyzeRearview`). 자동 찾기가 '확실'하면 틀려도 그대로 쓴다.
- **Mac 작업** (`lab.py`): `refauto.py --cloud` 뒤에 이어서 한 번에 최대 4분(`VLAB_BUDGET_SEC`)씩. 서버 연락은 30분 확인 때와 실험이 끝났을 때만. 영상은 `<영상 폴더>/_lab/`, 같은 조건은 다시 만들지 않음. node(npx tsx) 필요. **Mac 에서 `git pull` 해야 동작.**
- 저장: 새 테이블 없이 `RefautoState` 의 `vlab:<id>`·`vlab-items:<id>`. 그림은 `RefautoImage`(`sync` 의 안 쓰는 이미지 지우기에서 제외). 조건 목록은 `lib/virtual-lab/conditions.json` 하나를 화면과 Mac 이 같이 읽음.
- `scripts/refauto/cloud.py`: 이미지를 한 번에 20장 넘게 보내면 서버가 나머지를 말없이 버리던 것 고침 (레퍼런스 올리기에도 해당).
- 첫 시험에서 찾은 앱 문제 후보 (**아직 안 고침**): ① 공이 폰에서 3m 안팎이면 공 지름이 골대 높이의 0.6배를 넘어 자동 원 맞춤(`fitRestBall` 상한 `0.3*gh`)이 공을 작게 잡음(−22~−41%) → 속도 +13~+74%. 상한만 올리면 크기는 맞지만 그 뒤 측정이 실패해 추가 확인 필요. ② 옆 60° 에서 속도 −9~−15%: `predictedBallPx` 가 화면 가장자리에서 공이 커 보이는 것을 안 넣음 (식을 고친 임시 시험에서 −8~−15% → +2~+3%, 3개. 회귀 검사는 아직). ③ 강한 손떨림은 전부 측정 실패. ④ 저녁(어두운 영상)은 골대도 공도 못 찾고 전부 실패 — 만든 밝기가 실제 저녁과 맞는지도 확인 필요.
- `scripts/rearview-app/node-source.ts`: 장면 시각이 한 장씩 밀리던 것 고침 (검증 도구만, 앱은 해당 없음). 회귀 검사 14개 중 3개가 기준값과 3% 넘게 달라짐: near-los-01 92.8→89.4, rf-05 73.9→69.9(정답 68.4), rf-IMG_0024-30 71.7→68.4. 기준값(baseline)은 아직 안 고침.

## 2026-12-20 · Claude — DB(Neon) 비용 줄이기 + 관리자 화면에 이번 달 비용

- 배경: 12-20 Neon 무료 플랜 계산 시간(월 100 CU-시간)을 다 써 DB 전체가 멈춤(53000 quota). Mac 워커가 5분마다 서버를 불러 DB 가 한 번도 잠들지 못한 것이 원인으로 보임. 사용자가 Launch 플랜(쓴 만큼, CU-시간 $0.106)으로 올림.
- `scripts/refauto/cloud.py`: Mac 은 계속 5분마다(+폴더 변경 시) USB 를 보지만, 서버 연락은 '올릴 결과·처리한 수정이 있을 때'와 30분마다(`REFAUTO_CONTACT_MIN`, 기본 30)만. 수정 요청 확인·heartbeat 도 30분마다. 마지막 연락 시각은 `~/.refauto/last_contact`. 화면에서 고친 내용은 최대 30분 뒤 반영. **Mac 에서 `git pull` 해야 적용.**
- 상태 판단 20분 → 45분: `app/admin/StatusNow.tsx`, `app/api/status/refauto/route.ts`. 안내 문구도 30분 기준으로.
- 관리자 대시보드에 '이번 달 비용 (DB)' 카드: `/api/admin/cost` → `lib/neon-cost.ts` 가 Neon API(GET /projects/{id}) 의 이번 사용 기간 숫자로 지금까지·한 달 예상 비용(달러·원) 계산. DB 에는 접속 안 함, 서버 메모리 10분 캐시. **필요: Vercel 환경변수 `NEON_API_KEY`** (없으면 카드가 설정 안내만 보임). 프로젝트 id 기본 flat-cherry-47959908 (`NEON_PROJECT_ID` 로 바꿀 수 있음).

## 2026-12-18 · Claude — 야구 정답 비행 시간 식 바로잡음 (plateTime = 릴리스→홈)

- ChatGPT 실험(사용자 공유)이 짚은 것을 51개 투구로 확인: Statcast `plateTime` 은 **릴리스 → 홈 앞** 시간. 예전 식(50ft 부터로 보고 (60.5−ext−50)/v0 를 더함)은 정답 비행 시간을 길게 잡아 속도가 약 −7.5% 어긋났음 (새 식: 평균 구속과 차이 중앙값 −1%).
- 고친 곳: `lib/experiments/baseball/detector.py`·`GPT_PROMPT.md`·`truth.json` 설명·`baseline_summary.csv`(true_tof·tof 오차 다시 계산), `docs/SPORTS_DATA.md` 에 정의 한 줄. 저장소 밖: ~/sports-data 카탈로그(flight_time_def), results README·exp2 표, ~/baseball-exp/exp2.py. SD카드 baseball-kit.zip 다시 만듦.
- ChatGPT 실험 요약: 반자동(투구 시작·끝 프레임과 첫 위치를 GPT 가 직접 넣음) 3개 클립에서 진짜 공 추적, DoG 다중 크기 후보 + 밝아지는 배경 차이 + 궤적 전체 곡선(원근+이차) RANSAC. 결과 zip 은 사용자가 받아 SD `sports-data/baseball/gpt-run-1/` 에 넣으면 20개로 다시 확인 예정.

## 2026-12-18 · Claude — Neon 용량 줄이기(SD카드 보관) · 06번 원래대로 확정 · 야구 실험 패키지 페이지

- **Neon**: 351MB → 93MB. 대부분이 `RefautoImage`(확인용 사진·짧은 영상)였고, 그중 자동 제외·측정 불가 킥의 짧은 영상(clip)·후보 장면 451개(248MB)와 어떤 킥도 안 쓰는 이미지를 SD카드 `/Volumes/KICKDOSA/db-archive/2026-12-18-refauto-images/`(파일 + manifest.json + kicks.ndjson, sha1 확인)로 옮기고 DB 에서 지운 뒤 `vacuum full`. 해당 킥은 `data.archived=true`, `data.clip=null`, `candidateFrames=[]`. 카드용 첫 장면·궤적 그림은 남김.
  - 도구: `node --env-file=.env.local scripts/refauto/db_archive.mjs size|export|verify|prune|restore <폴더>` (restore 로 되살리기).
  - Mac 워커(`cloud.py kick_payload`): 자동 제외·측정 불가 킥은 clip·후보 장면을 안 올림 (`SLIM_STATUSES`). PAYLOAD 는 안 올려서 다시 올리기 없음. 되살리면 다시 계산되며 그때 올라감.
  - 서버: `sync` 끝에 하루 넘은 '안 쓰는 이미지' 지움, `images` check 때 이미 있는 이미지는 createdAt 을 새로(지우기에 안 걸리게). 수정 화면에 "SD카드에 보관됨" 안내.
- **06.MP4**: 사용자 요청으로 유소년·4호 설정을 되돌려(성인·5호) 다시 계산 → 61.4 km/h 수동 확정(원래 값). 카탈로그(~/sports-data)에는 "실제는 유소년 골대·4호 공, 앱 값은 정답 아님, 사람 3D 47 km/h(43~50) 참고"로 적음.
- **/admin/experiments** (새): "야구 공 검출기 실험 패키지" — 영상 폴더를 고르면 브라우저에서 zip(영상 + truth.json + detector.py + GPT_PROMPT.md + baseline_summary.csv) 을 만들어 받음, 안내문 복사, ChatGPT 열기. 480MB 넘으면 나눔. 키트 파일은 `lib/experiments/baseball/` (Statcast 정답은 내부용이라 관리자 API `/api/admin/experiments/baseball` 로만 내줌, `outputFileTracingIncludes`). zip 은 `lib/zip.ts`(저장만).
  - SD카드 `KICKDOSA/sports-data/baseball/GPT용 패키지 만들기.command` 로도 같은 zip.
  - 기준 검출기(밝은 작은 점 + 원근 움직임) 결과: 속도 오차 중앙값 33% 지만 눈으로 보면 20개 모두 공 아님(모자·글자·로고). 이것을 GPT 가 고쳐 보는 것이 실험.
  - 알게 된 것: MLB 클립 머리글 fps 120·240 은 틀림 — 실제는 모두 약 60fps (프레임 시각 사용). 이전 보고의 120·240fps 는 잘못.

## 2026-12-18 · Claude — 관리자 레퍼런스: 제외한 킥이 다시 '확인 필요'로 뜨던 것 + 보기 편하게

- 원인 1 (Mac): `pipeline.process` 가 카메라 보정·공 추적·골대 없이 재기 실패로 일찍 끝난 킥은 사람 결정(sidecar `rejected`)을 보지 않고 `review` 로 남김 → 다시 계산되면 제외한 영상이 '확인 필요'로 돌아옴(예: yt_3MM_recW13k 등 6개, 12-16 에 제외했는데 원장은 review). 이제 루프 끝에서 모든 킥에 사람 결정을 적용(제외는 항상, 확정은 궤적이 있을 때).
- 원인 2 (서버): Mac 이 계산하는 동안 누른 확정·제외는 Mac 이 옛 판정을 올리면 덮어써짐. `sync` 가 그 킥에 대기 중(pending/working) accept/reject 요청이 있으면 화면 판정을 유지.
- 새 동작 `restore` (제외·확정 취소): 서버는 대기 중 accept/reject 를 취소, Mac 은 sidecar 의 rejected/accepted 를 지우고 keep 표시 후 다시 계산 (`review.sidecar_update`, `cloud.py`).
- 화면(`/admin/refauto`): 큰 탭 6개(확인 필요 · 확정[자동+수동] · 추정 · 측정 불가 · 제외[직접+자동+프리킥 아님] · 전체) + '세부 보기'로 기존 세부 탭. 파일 이름 찾기(모든 탭에서). 확인 필요가 비면 '확정' 탭부터. 카드에 사람 3D 보정값(수동 분석) 표시, 제외한 카드에 '제외 취소'·직접 확정 카드에 '확정 취소'. 설치 안내 경로를 `/Volumes/KICKDOSA/freekick` + `REFCOLLECT=0` 으로.
- 06.MP4: SD `freekick/1_확정/06.MP4`, DB 에는 '수동 확정'(자동 61.4 km/h, 사람 추정 47 km/h 43~50) — 기본 탭(측정 불가)과 가로로 긴 탭 줄 끝에 있어 안 보였음.
- 이미 원장에 review 로 남은 것은 `cloud.apply_human_flags` 가 매 실행마다 sidecar 결정에 맞춰 고침(다시 계산 없이). 첫 실행에서 2.mp4#3·4.mp4#1·yt_3MM_recW13k·yt_6v3OPqB1aJs·yt_EkAA58mpGpQ·yt_t8ocyGEYWcY 6개 review → rejected.
- 후속: Mac 은 저장소의 py 를 바로 쓰므로 git pull 만 하면 됨(이 Mac 은 이미 최신).

## 2026-12-18 · Claude — 영상 폴더를 128GB SD카드(KICKDOSA)로 옮김 (Mac 설정만, 코드 변경 없음)

- 사용자: SD카드를 킥도사 전용으로. 128GB SD 를 exFAT `KICKDOSA` 로 포맷, USB `64B/freekick` 전체(1335개, 11.4GB)를 `/Volumes/KICKDOSA/freekick` 으로 복사·검증(개수·바이트 일치, 42개 md5).
- Mac launchd `com.shootinglike.refauto` plist 경로를 `/Volumes/KICKDOSA/freekick` 으로 바꿈(원본 `~/.refauto/plist-backup-20261218/`). 첫 실행 정상, 공개 현황 running·usb true.
- `~/sports-data/soccer/freekick` → SD, 야구 videos 폴더도 SD 로 링크. npm 캐시 비움(17GB → 1.4GB).
- 앞으로 설치 명령은 `bash scripts/refauto/install_launchd.sh /Volumes/KICKDOSA/freekick` (REFCOLLECT=0 권장 — 유튜브 수집 중단).

## 2026-12-18 · Claude — 종목별 데이터·측정 방법 정리 원칙 (`docs/SPORTS_DATA.md`)

- 사용자: 앱은 축구용, 다른 종목 데이터는 명확히 구분해 모으고, 공통 방법과 종목별 값을 나눠 정리하면서 개발.
- 세 층: 공통 방법(검출·추적·보정·거리÷시간) / 종목 값(공 지름·항력·회전·구도) / 앱 적용(축구 정답으로 검증된 것만). 다른 종목 데이터로 공식 숫자를 맞추지 않음.
- 데이터는 저장소 밖 Mac `~/sports-data/` (catalog.jsonl 한 줄 = 클립 하나, 종목·출처·사용조건·정답·구도·용도). 축구는 USB `freekick` 을 링크만.
- 야구: MLB Savant 경기 717942 투구 40개 정답 확보, 영상은 서버 403 으로 못 받음. 앱 코드 변경 없음.
- catalog 필드: camera(tripod|handheld|broadcast)·view(side|rear_diag|toward_camera)·ball.mass_kg·truth.source/accuracy·scene.known_lengths·tests(방법 번호 1~9, 문서 5절).
- 유튜브 레이더 수집 중단 (사용자 결정): Mac 에서 `launchctl disable` + `bootout` 으로 `com.shootinglike.refcollect` 만 끔. 분석 워커 `com.shootinglike.refauto` 는 그대로. 코드·plist 그대로. 다시 켜기: `launchctl enable gui/$(id -u)/com.shootinglike.refcollect && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.shootinglike.refcollect.plist`.
## 2026-12-16 · Claude — 프리킥 측정: 갤럭시가 아이폰보다 15% 낮게 나오던 것

- 같은 영상(IMG_0025, 소니 1080p60)이 아이폰 86 km/h, 갤럭시 S25·S22(카톡 인앱) 73 km/h. 프레임을 정확히 푼 계산(Node `NodeSource`, 데스크톱 크롬 두 방식)은 85.7 km/h·20.7 m → 안드로이드의 '재생하며 읽기'(rVFC + 프레임마다 멈춤)가 그림을 시각보다 늦게 붙임.
- `lib/rearview/browser.ts`: 폰(아이폰·안드로이드)은 공 추적(full·slow)을 한 장씩 탐색해 읽음. `seekFrame()` 은 탐색 뒤 requestVideoFrameCallback 으로 새 그림이 올라올 때까지 기다리고 그 프레임의 mediaTime 을 씀 (콜백이 두 번 안 오면 그 영상에선 안 기다림). 강제: localStorage `fk-seek` = 1/0.
- `app/analyze/freekick/page.tsx`: 장면 고르기·결과 그림도 새 그림이 올라온 뒤 다시 뜸. 결과 '참고'에 '진단 정보 복사'(입력·읽기 방식·원래 점 JSON).
- 후속: 갤럭시 실제 기기에서 같은 영상 재확인. 갤럭시 S20 은 이 영상이 아예 안 뜸 — 소니 파일의 PCM(twos) 소리·rtmd 트랙 의심, 미확인.

## 2026-12-16 · Claude — 관리자 화면 홈 화면 앱에서 위 버튼이 상태바에 가리던 것

- '킥도사 관리'(admin manifest, black-translucent)로 열면 화면이 상태바 밑까지 올라가 새로고침·공유·A4 인쇄 버튼이 가려짐. `globals.css` 에 `.safe-top`·`.safe-top-bar`·`.safe-sticky` (safe-area-inset-top, standalone 에서는 최소 3.5rem — iOS 가 inset 0 을 주는 경우 대비) → 관리자 5개 화면 맨 위, HandheldSheet 위 띠, refauto 붙는 띠에 적용.

## 2026-12-16 · Claude — 손촬영 체크리스트 공유 주소 `/share/handheld`

- 사용자: 손촬영 체크리스트만 공유할 주소. 토큰 없이 열리는 `/share/handheld` (검색 제외) — 인쇄 화면과 같은 `components/admin/HandheldSheet.tsx`(mode public) 를 쓰고, 개수는 공개 API `/api/status/handheld` (항목별 개수·판정만, 영상 id·파일 이름·속도 없음).
- 관리자 체크리스트 위 '공유' 버튼(폰 공유 시트 또는 주소 복사). HandAsk(손 묻기)는 /share 에서도 안 뜸.

## 2026-12-16 · Claude — 관리자 손촬영 테스트 체크리스트 (/admin/handheld) + 촬영 그림 + A4 인쇄

- 사용자: 손으로 들고 찍을 때 측정 신뢰도를 높이려고 테스트할 구도·방법을 관리자 페이지 todo 로, 영상을 올리면 자동으로 항목에 분류. 이어서 항목별 촬영 그림과 A4 인쇄.
- `lib/handheld-tests.ts`: 22개 항목(기준·흔들림·자리·골대·폰 설정·환경), 규칙·찍는 법·이유·그림 값(diagram). 분류는 열 때마다 계산(RefautoKick.data.camera_motion_px, data.view, info.fps/rotate/shot_at). 사람 수정은 RefautoState `handheld_tests`. API `/api/admin/handheld`.
- Mac(`scripts/refauto/cloud.py`): `view_of` (폰 각도·거리·높이·화각·골대 보임) · `shot_at` (ffprobe 촬영 시각, 삼각대 짝 찾기). PAYLOAD p3 → 전 영상 한 번 다시 올림.
- `components/admin/HandheldDiagram.tsx`: SVG 3칸(위에서 본 배치 · 자세/높이 · 폰 화면), dark/light. `/admin/handheld/print`: A4 인쇄용(그림 + 회차별 □ · 파일 · 메모 칸).
- 후속: 맥에 ffprobe 가 없으면 삼각대 짝 자동 연결이 안 됨.

## 2026-12-15 · Claude — 레퍼런스 수정 요청 진행 상태 보이기

- 사용자: 골대·공을 찍고 저장한 뒤 반영되는지 알 수 없음. 수정 요청 상태에 `working` 추가: Mac(cloud.py)이 다시 계산 요청을 가져가면 working('Mac 다시 계산 중'), 끝나면 요청마다 전후 결과 한 줄(`edit_result`, 예 '확인 필요 → 확정 · 78.4 km/h', '그대로 확인 필요 — 멈춘 공을 찾지 못함')을 result 로 남김. PATCH 는 `{items:[{id,status,result}]}` 도 받음. 워커는 `?status=open`(pending+working)으로 가져가 계산 도중 꺼져도 다시 함.
- 화면: 킥 카드에 대기 중 → Mac 계산 중 → 반영됨/실패 표시(최근 24시간), '최근 수정' 탭, 대기·계산 중이면 1분마다 새로고침. 대기 건수 집계(overview·status)에 working 포함.

## 2026-12-15 · Claude — 레퍼런스 수정 화면: 영상 장면에서 공 찍기 + 자동 제외

- 앞서(d0dfc34) 수정 화면 점 찍기를 앱(프리킥 측정)과 같게: 길게 눌러도 선택 메뉴 안 뜸, 느린 끌기·둥근 확대경, 두 손가락·버튼 확대/이동, 골대 4점 → 공 차례.
- Mac(`scripts/refauto/clip.py`): 킥마다 킥 5초 전~1초 뒤를 가로 640 H.264(avc1, 1.1MB 이하) `_refauto/clips/` 로 만들어 이미지 표(RefautoImage, mime video/mp4)로 올림 → `data.clip {imageId,start,step,count,fps}`, `data.ref_frame`. 예전 킥은 `refauto.backfill_clips` 가 실행마다 영상 12개씩 채움. 이 컨테이너(리눅스 opencv)는 x264 가 없어 None 으로 넘어감 — Mac 휠에는 libx264 있음.
- 수정 화면: '영상 장면' 슬라이더로 공이 보이는 장면에서 찍기. clicks.frames {도구: 원본 프레임} 을 함께 보냄 → 손으로 든 영상은 `clip.clicks_to_ref` 가 Stabilizer 호모그래피로 기준 장면 좌표로 옮김(삼각대는 그대로). sidecar 는 도구별 frames 병합.
- 자동 제외(`scripts/refauto/exclude.py`, 사용자 결정): 사람이 손대지 않은 킥 중 속도 40 km/h 미만·160 초과, 또는 손으로 든 영상+짧은 비행+초점거리 불확실, 또는 다시 계산 2번 넘게 실패 → status `auto_excluded`(폴더 4_측정불가). 화면 '자동 제외' 탭 + '되돌리기'(edit action `keep` → 다시 계산, 다시는 자동 제외 안 함). 12-12 원장 기준 확인 필요 148 → 62, 자동 제외 86.
- 후속: Mac 에서 avc1 영상이 실제로 만들어지는지 첫 실행 로그 확인. DB(Neon) 용량 — 킥당 영상 0.3~1MB.

## 2026-12-14 · Claude — '킥도사 관리' 홈 화면 아이콘을 앱 아이콘과 다르게

- 사용자: 관리자 아이콘이 킥도사와 같아 헷갈림 → 어두운 남색 바탕 + 형광 초록 톱니바퀴 + 가운데 축구공. `node scripts/icons/make-admin-icons.mjs` → `public/icons/admin-{192,512,maskable-512,apple-180}.png`.
- `public/admin.webmanifest` 아이콘 교체. 아이폰은 manifest 가 아니라 apple-touch-icon 을 쓰고 파일 기반 아이콘이 metadata 보다 우선이라 `app/admin/apple-icon.png`·`app/admin/icon.png` 로 /admin 구간만 덮어씀(루트 앱 아이콘은 그대로).
- 이미 홈 화면에 추가한 아이콘은 바뀌지 않음 → 지우고 다시 추가.

## 2026-12-14 · Claude — 매일 요약용 공개 현황 `/api/status/refauto`

- 새 API `app/api/status/refauto/route.ts`: 토큰 없이 숫자·상태만 (파일 이름·제목·기기 이름·경로 없음). state = running · paused · usb_missing · mac_off · never (판단은 `StatusNow.buildStatus` 와 같은 기준, heartbeat 사용), 마지막 신호·마지막 처리 시각, 판정별 킥 수, 최근 24시간 새 영상·갱신 킥·처리한 수정, 할 일(확인 필요·Mac 반영 대기), 유튜브 수집 요약, 정답 대비 치우침.
- 쓰는 곳: 매일 오전 Claude 예약 작업이 이 주소를 읽어 프로젝트 스레드에 '진행 현황 · 필요한 것'을 요약.

## 2026-12-14 · Claude — 관리자 접속 편하게: 홈 화면 '킥도사 관리' 앱 + #t= 토큰 링크

- `public/admin.webmanifest`(start_url·scope `/admin`) + `app/admin/page.tsx` metadata(manifest, appleWebApp.title '킥도사 관리', noindex) → /admin 에서 '홈 화면에 추가'하면 관리자 화면이 바로 열리는 아이콘이 생김. 일반 사용자 앱(manifest.ts)은 그대로.
- `/admin#t=<토큰>` 으로 열면 토큰을 localStorage 에 저장하고 주소에서 지움(# 뒤는 서버로 안 감). 아이폰 홈 화면 앱처럼 저장소가 따로인 곳에서 편함. 아이디어: 레퍼런스 매일 요약 스레드.

## 2026-12-14 · Claude — 관리자 대시보드: '지금 상태 · 해 주실 일' + 홈 관리자 버튼

- `/admin` 맨 위에 `StatusNow`(새 `app/admin/StatusNow.tsx`): 한 줄 결론(잘 돌아감 / 해 주실 일 N가지) → 번호 매긴 할 일(USB 꽂기·Mac 켜기·설치 명령 복사·확인할 킥 등) → 작업 흐름 4단계(유튜브 수집 6시간마다 · 영상 분석 5분마다 · 사람 확인 · 정답 모으기 n/20)와 각 단계 다음 실행 시각. 예전 '지금 할 일' 링크를 대신함.
- Mac 꺼짐 vs USB 빠짐 구별: `scripts/refauto/cloud.py` 가 매 실행 시작·USB 없음·일시정지 때 `state.heartbeat {at, host, folder, usb, paused}` 를 보냄(실패해도 무시). sync API 가 heartbeat 키를 받고 overview 가 `refauto.heartbeat` 로 돌려줌. heartbeat 가 없으면(옛 워커) 수집기 시각과 비교해 추정.
- '사용자 화면 바로가기'·'아직 없는 기능'은 접어 둠, '자동화' 카드는 '자동화 자세히'.
- 홈(`app/page.tsx`) 아래 줄에 '관리자' 버튼(`components/admin/AdminChip.tsx`) — 이 기기에 관리자 토큰이 저장돼 있을 때만 보임. 일반 사용자에겐 안 보임.
- 후속: Mac 에서 `git pull` 해야 heartbeat 가 켜짐(launchd 는 저장소의 cloud.py 를 바로 씀, 재설치 불필요). 아이폰은 사파리와 홈 화면 앱의 저장소가 달라 토큰을 각각 한 번 넣어야 함.

## 2026-12-12 · Claude — refauto 확정 킥을 회귀 검사 케이스로 자동 추가

- 새 스크립트: `npx tsx scripts/rearview-app/cases-from-ledger.mts <refauto 폴더> <케이스 하위경로>`. `<폴더>/_refauto/ledger.json` + `references.csv` 를 읽어 A(자동 확정)·manual(사람 확정) 킥마다 케이스를 만들어 `cases.json` 에 합침(기존 기준값 유지). 골대 = 장부의 4모서리, 멈춘 공 = 장부 카메라로 투영 후 킥 직전 프레임에서 맞춤, 정답 = 사람이 확정한 속도(없으면 refauto 값). 60fps 영상은 30fps 변형도 자동 추가. 골대 일부만 보임·1920px 초과·영상 없음은 건너뜀. id `rf-<파일명>[-kN][-30]`.
- `cases.json`: 예전 수동 ref04·05·09·11 케이스를 장부 기반 rf-* 로 교체 → 확정 킥 7개 중 6개(06 은 골대 일부만 보여 제외)에서 12개 + near-los-01 + 가상 8개 = 21개, 모두 통과, 기준값 기록.
- 정답 대비 오차 큰 것: rf-05 +20%(예전부터), rf-IMG_0024 −15.6%, rf-09-30 +14.5%. 다음 개선 후보.
- 사용: USB 의 새 확정 영상 + `_refauto/` 를 케이스 폴더로 복사 → 위 스크립트 → `npm run rv:suite -- <루트> --update-baseline --only=rf-새id` 로 기준값 → 평소엔 `npm run rv:suite -- <루트>`. (클라우드 기준 루트 /mnt/project-files, 하위경로 cases/refauto)

## 2026-12-12 · Claude — 프리킥 회귀 검사(rv:suite) + 30fps 회귀 수정

- 새 검사: `npm run rv:suite -- <케이스 폴더>` (`scripts/rearview-app/suite.mts`). `cases.json` 의 케이스를 앱 코드(analyzeRearview)로 모두 돌려 유형별 통과/바뀜/실패/회귀 표. 기준값(baseline)과 3% 넘게 다르면 '바뀜', 측정되던 게 실패면 '회귀'(종료 코드 1). 정답(확정 속도·직접 확인한 궤적 범위) 대비 오차도 표시. `--update-baseline` 으로 기준값 갱신, `--only=` 로 일부만. 가상 영상(`sim.ts`, 공 1.5/2.5/5/9 m × 30/60fps)은 추적기만 검사.
- 케이스 9개: 레퍼런스 04·05·09·11 (60fps + 30fps 변형), 오늘 제보 near-los-01. 영상은 클라우드 프로젝트 파일 기준 경로 (`knowledge/shooting-like/ref-rear/*.mp4`, `cases/videos/`). Mac 에서 돌리려면 같은 상대 경로로 폴더를 맞추면 됨. 2268px 같은 큰 영상·fps 변형은 임시 폴더에 다시 인코딩.
- 이 검사가 바로 회귀를 잡음: 직전 배포(f3af604)의 '공다운 덩어리' 걸러내기가 평소 거리 공에도 적용돼 04·05 의 30fps 가 측정 실패로 바뀜 → 그 걸러내기(킥 찾기 가는 조각 제외, 추적·사슬 공다운 우선, 최소 크기 완화)를 '폰 바로 앞 공(깊이 < 4 m)'일 때만 쓰게 함. 이제 17개 모두 통과, 평소 거리 값은 수정 전과 같음 (04 85.5, 05 82.1, 09 84.5, 11 80.2 km/h).
- 후속: 실패 케이스가 생기면 cases.json 에 추가(영상·탭 장면·골대 점·공 원·정답·유형). 05 는 정답 대비 +20% (예전부터).

## 2026-12-12 · Claude — 프리킥: 폰 바로 앞 공 / 시선 방향으로 날아가는 공 추적

- 제보 영상(카톡 2268×1080 30fps, 공이 폰에서 약 3.3 m, 수비벽 위로 폰 시선 방향 그대로 날아감): '공이 날아가기 시작하는 장면을 찾지 못함'.
- 원인: (1) 추적기가 '차인 직후 공 크기·화면 속도가 크게 안 변한다'고 가정. (2) 꼭대기 근처에서 공이 화면상 거의 멈추고 작아지기만 함. (3) 손떨림으로 펜스·나무가 작은 움직임 조각 수십 개를 만들어 그걸 따라감.
- `analyze.ts`: `BallTracker` 에 `restDepthM`(카메라→멈춘 공 깊이) 전달. `track.ts`: 깊이 < 4 m 면 '가까운 공' 모드 — 크기 아래 문턱을 깊이로 줄임, 공다운(넓이 ≥ 지름²의 20%, 직전 크기의 0.45~1.8배) 덩어리만, 화면상 최소 이동 조건 없앰, 놓침 3프레임까지, 첫 점은 공 지름 0.4배 이상, 2D despike 생략(3D 맞춤이 걸러냄), 속도 고르기는 이웃 구간 비율로. 모든 모드: 킥 찾을 때 가는 조각(넓이 < 지름²의 20%) 제외, 추적 중 공다운 후보 우선.
- 결과: 제보 영상 탭 장면 4개(0.1/0.3/0.6/0.8초) 모두 90~93 km/h(범위 약 83~102), 발사각 18°. 프레임별로 직접 확인한 궤적으로 맞추면 96~101 km/h. 가상 영상(공 1.5/2.5/5/9 m, 30/60fps) 모두 3px 안. 레퍼런스 04·05·09(60·30fps) 추적점은 수정 전과 같음.
- 후속: USB 확정 6개 회귀(05·04·09·11·IMG_0024·IMG_0026, check.mts)는 USB가 없어 못 돌림 — 다음에 꼭 확인. 배포는 사용자 승인 대기. 검증 스크립트·정답: 프로젝트 파일 near-ball/ (run.mts, fit-truth.mts, truth.json, reg.mts, near-ball-sim.mts).

## 2026-12-12 · Claude — 프리킥 구도 그림에 오른발/왼발 예시

- 질문: 폰 위치 그대로(공 오른쪽 뒤)에서 오른발잡이가 반대쪽(공 왼쪽 뒤)에서 달려와 차도 잴 수 있나? → 됨. `lib/rearview` 는 방향을 가정하지 않음
  (골대 자동 찾기는 왼·오른 기둥 모두, 찬 순간 찾기는 멈춘 공 둘레 변화, 공 추적은 공→골대 방향 부채꼴). 오히려 차는 사람이 폰 반대쪽이면 달려오며 공을 가리지 않아 유리.
- `components/ShootingGuide.tsx`: `ShotDiagram` 에 `foot`(right 기본/left) + 차는 사람(주황 머리·어깨, 달려오는 점선). 왼발은 그림 전체를 좌우로 뒤집음(폰도 공 왼쪽 뒤로).
- `components/RearGuideDiagram.tsx`(새): 그림 위 '오른발 | 왼발' 전환 + "차는 사람 반대쪽 뒤에 폰을 두세요". localStorage `fk-foot`. 화면 아래 '오른엄지'(손 설정)와는 별개.
- 사용: `/analyze/freekick` 시작 화면, `/start` 찍는 방법(대각선). 고르기 화면 작은 그림은 오른발 기본.
- 2차(사용자 요청: 처음 보는 사람도 알게): 공에 축구공 무늬(`SoccerBall`, 옆에서 그림에도), 폰 화각을 골대·공·차는 사람까지 담는 옅은 부채꼴(약 58°)로, 사람은 어깨·머리 + 두 발(디딤발 주황, 차는 발 노랑 + 공 쪽 화살표), 글자 '골대·폰·오른발로 킥·왼발'. 대각선 그림 viewBox 200×140.
- 3차(사용자): 디딤발과 그 글자는 빼고 차는 발('오른발로 킥'/'왼발로 킥')만 남김.

## 2026-12-12 · Claude — 프리킥: 찬 순간 찾기가 공 옆에 선 사람에 속지 않게, 실패 결과엔 곡선 안 그림

- 제보 영상 IMG_0023(720×376, 30fps, 사용자가 보냄 — USB·프로젝트 파일엔 없음): 측정 실패 + 화면 밖으로 휘는 곡선.
- 원인 1: 한 장씩 찾는 찬 순간 탐색이 공 옆에 선 사람 다리에 0.6초 넘게 가려진 3.0초를 킥으로 잡음(실제 킥 ≈6.1초) → `findKickCoarse` 멈춤 기준 0.6→1.5초. 이제 5.83초를 찾음. 확정 6개 회귀(탭 0.3): 05 82.2, 04 85.5, 09 88.7, 11 79.9, IMG_0024 70.4, IMG_0026 73.4 — 전과 같음.
- 원인 2(남음): 이 영상은 저해상도·초당 30장이고 공이 차인 지 약 0.4초 만에 화면 위로 나가, 날아가는 공이 11장 남짓(골대 근처 지름 4~6px). 튀는 점 걸러내기(despike)가 발에 붙은 첫 점을 못 빼는 문제도 보였지만(끝점은 이웃 4개라 검사 제외) 바꾸면 전체 영상에 영향이 커 보류.
- `result-image.ts`: 실패한 결과엔 맞춘 궤적(주황)을 그리지 않고 잡은 점만.

---

## 2026-12-12 · Claude — 프리킥: 아이폰은 공 추적을 한 장씩 탐색으로

- 재제보(아이폰, 05): 배포 후에도 '골대 안 1.9 m · 68 km/h · 발사각 13°'. 캡처에서 공 점이 꼭대기에서 촘촘히 몰림 → 재생하며 읽은 그림이 시각보다 늦게 와 같은 위치가 여러 시각에 붙는 것으로 판단(놓치지는 않아 지난번 다시 추적 조건에 안 걸림).
- `browser.ts`: 아이폰·아이패드면 full·slow(공 추적)는 1/60초씩 탐색(seekScan, 같은 그림 건너뜀). 킥 찾기(fast)는 그대로 재생.
- 크롬에서 같은 경로 강제(fk-seek=1) vs 재생: 05 75.8/75.8(크로스바 위 3.0 m), 09 87.7/84.7, 11 80.2/80.1, IMG_0026 69.8/70.7. 시간 22~35초로 비슷.

---

## 2026-12-12 · Claude — 프리킥: 골대 앞에서 공을 놓치면 한 장씩 다시 추적, 못 닿으면 골라인 높이 '예상' 표시, '공 궤적'

- 제보(아이폰, 05 영상): 실제로는 크로스바 위로 넘어간 공이 '골대 안 1.9 m · 69 km/h'로 나옴. 맥 node·크롬에선 '크로스바 위 3.2 m · 77 km/h'. 아이폰 캡처를 보면 공을 꼭대기 근처에서 놓쳐 앞 구간만으로 골라인 높이를 내다봄.
- `analyze.ts`: 추적이 '공을 놓침'으로 끝나고 잡은 공이 골대까지 85% 못 갔으면 `exact`(1/60초씩 탐색, 같은 그림은 건너뜀)로 다시 추적해 더 긴 쪽을 씀. `crossSeen` — 잡은 공이 골라인 0.12초 앞까지 안 이어지면 결과에 '골대 안/위' 대신 '예상', 참고에 이유 추가.
- `browser.ts`: `seekScan`, quality `exact`. 시험용 localStorage `fk-seek=1` 이면 모든 읽기를 탐색으로(전부 탐색은 05·09 값이 흔들려 기본은 아님).
- 범례 '공의 길' → '공 궤적'.
- 크롬 e2e(기본 장면): 05 72.9(크로스바 위 2.7 m), 09 85.0, 11 80.2, IMG_0026 73.2.

---

## 2026-12-12 · Claude — 프리킥: 시작점 자동을 '한 장씩 탐색'으로 + 결과 '참고' 창 위로 펼치기

- 제보: 시작 장면을 직접 차기 직전으로 옮기지 않으면 (아이폰에서) 여전히 측정 실패. 맥 node·데스크톱 크롬에선 기본 장면(0.3초·0초)으로 USB 확정 6개 모두 측정됨 → 아이폰의 '2배속 재생하며 킥 찾기'가 원인으로 판단(첫 계산이 킥을 못 찾으면 다시 맞추기도 안 됐음).
- `lib/rearview/analyze.ts` analyzeRearview: 먼저 1/15초 간격으로 한 장씩 탐색(seek)해 찬 순간을 대충 찾음(findKickCoarse — 재생 방식과 무관, 장면마다 화면 밀림·멈춘 공 밀림 기록) → 0.45초 넘게 떨어져 있으면 찬 순간 0.2초 전 장면으로 골대·공 옮겨 계산. 정밀하게 찾은 순간이 그 장면에서 0.3초 넘게 뒤면 한 번 더 당김. 안 되면 사용자가 고른 장면 그대로.
- 검증(USB 확정 6개, 탭 0.3초/0초): 모두 측정. 04 1.6%·09 3.8%·11 -0.9%·IMG_0026 2.2%·05 8.6%, IMG_0024 -15%(이 영상은 장면에 따라 70~86으로 흔들림). 크롬 e2e 09·11·IMG_0026 정상.
- 결과 '참고': 아래 시트(투명·뒤 버튼 눌림) → 값 칸 위에 불투명 패널로 아래에서 위로 펼쳐 속도 칸까지 덮음, 길면 스크롤. `globals.css` note-up.

---

## 2026-12-11 · Claude — 선택형 회원가입 (카카오·네이버·구글) + 내 기록 서버 저장

- 라이브러리: Better Auth 1.7 (`lib/auth.ts`, `app/api/auth/[...all]/route.ts`, 브라우저 `lib/auth-client.ts`). `BETTER_AUTH_SECRET` 이 없으면 로그인 자체가 꺼지고(503) 앱은 그대로. 제공자는 `KAKAO_/NAVER_/GOOGLE_CLIENT_ID·SECRET` 이 있을 때만 켜짐. 설정 방법: `docs/LOGIN_SETUP.md`.
- 개인정보 최소: 별명·프로필 사진만. 이메일은 받지 않고 `<제공자>-<id>@members.kickguru.invalid` 로 계정 구분 → 제공자가 다르면 다른 계정(계정 잇기 끔). 카카오 이메일은 비즈 앱 심사가 필요해 scope 에서 뺌.
- DB: 새 테이블 Member·MemberSession·MemberAccount·MemberVerification·MemberRecord (마이그레이션 `20261211150000_add_members`, 추가만). 리더보드용 익명 `User` 와 별개. 탈퇴하면 기록까지 cascade 삭제.
- API: `/api/me/records` GET(최고+최근 50)·POST(clientKey 로 중복 방지)·DELETE.
- 화면: `/me` 내 기록(비회원=이 폰 최고 + 엄지 쪽 카카오·네이버·구글 버튼, 회원=서버 최고·최근 목록·로그아웃·탈퇴 2단계 확인), `/privacy` 개인정보 처리방침, 홈 아래 줄에 '내 기록' 버튼.
- 연동(`lib/my-records.ts`): 로그인하면 폰의 `fk-best-freekick` 을 'device-best' 로 한 번 올리고, 서버 최고가 높으면 폰 값도 올림. 로그인 표시는 localStorage `kg-member` — 비회원은 서버로 아무것도 안 보냄. 프리킥 결과가 나오면 회원만 POST.
- 검증: tsc·ESLint·next build 통과. 로컬 Postgres 로 마이그레이션 SQL 적용·스키마 일치 확인, 세 제공자 인가 URL 생성, 기록 저장·중복·검증·폰 기록 올리기·탈퇴(cascade) 확인. 실제 키로 로그인 확인은 키 발급 후.
- 인스타그램: 일반 사용자 로그인 API 없음(Basic Display 2024-12 종료) → 넣지 않음.

---

## 2026-12-11 · Claude — 화면 위 흐릿한 부분 제거

- 원인: `ThumbScreen` 배경 장식(ShotTrail)의 골대 그림(흰 사각 테두리)이 모든 화면 왼쪽 위 제목 바로 뒤에 옅게 깔려 제목이 번져 보였음 + 점선이 제목을 지나감. ShotTrail 과 `trail` prop 을 통째로 삭제(디자인 단순화).
- `diag-in` 등장 애니메이션에서 scale 을 빼고 이동·투명도만 (iOS 에서 확대 중 글자가 흐리게 래스터되는 것 방지).

---

## 2026-12-11 · Claude — 프리킥: 차기 직전 장면 자동 맞춤 + 결과 화면 새 배치·공유·내 최고 기록

- 사용자 피드백: 차기 직전 장면을 고르면 값이 잘 나옴 → 자동화. `lib/rearview/analyze.ts` analyzeRearview 가 한 번 계산해 찬 순간(tStart)을 찾고, 고른 장면이 0.45초 넘게 앞이면 tStart-0.2초 장면으로 골대(화면 밀림만큼)·공(KickFinder 가 따라간 밀림 + 그 장면에서 원 다시 맞춤)을 옮겨 다시 계산. 되면 그 결과(`anchor` 에 장면 시각·밀림), 안 되면 처음 결과. KickFinder 에 `drift` 추가.
- 검증(`check.mts` USB 확정 6개): IMG_0024 -13.5% → +3.0%, 나머지 그대로. 07 0.3초 탭 → 87 km/h.
- 결과 화면(`app/analyze/freekick/page.tsx`): 영상 대신 결과 그림을 남는 높이 전체에(가장자리까지), 궤적·골대 둘레만 잘라 크게(`lib/rearview/result-image.ts` resultCrop/drawResult, 선 굵게·테두리). 아래 2단: 엄지 반대편 = 속도·거리·높이(발사각)·참고(눌러서 아래 시트) 세로, 엄지 쪽 = 큰 '자랑하기' + 점 고치기 + 다른 영상. 실패면 이유 목록 + 큰 '점 고치기'. SwipeDeck 은 이 페이지에서 안 씀.
- 공유: 1080×1350 이미지(결과 그림 + 속도 + 범위·거리·높이 + 킥도사) → Web Share(파일) 안 되면 png 내려받기.
- 내 최고 기록: localStorage `fk-best-freekick` (이 기기만). 새 기록이면 '최고' 표시·공유 이미지에 '내 최고 기록', 아니면 제목 아래 '내 최고 N km/h'.
- 장면 단계 안내: '차기 직전 장면은 앱이 알아서 맞춰요'.

---

## 2026-12-11 · Claude — 프리킥 '공을 충분히 따라가지 못했습니다 (0점)' 원인 수정 + 결과 화면 정리

- 제보: 레퍼런스 4개 중 1개만 측정(03·07 이 '0점, 공이 날아가기 시작하는 장면을 찾지 못함'). 데스크톱 크롬·맥 node 에서도 재현 → 아이폰 문제 아님.
- 원인 1 (`lib/rearview/analyze.ts` estimateShiftSub): 흔들림 보정이 관심 영역 바깥 '가장 큰 한쪽'만 봤는데, 차는 사람이 그쪽으로 들어오면 사람을 따라가 이동량이 커지고 → 화면 밖 픽셀(undefined)을 읽어 NaN → 이후 모든 추적 영역이 비어 0점. 관심 영역만 빼고 화면 전체로 비교, 이동 ±14(저해상도 px) 제한, NaN/범위 밖 방지.
- 원인 2 (`lib/rearview/track.ts` KickFinder): 손에 든 폰이 천천히 움직이면 멈춘 공 자리 차이가 서서히 커져 '탭 직후 바로 찼다'로 잘못 판정. 멈춘 공을 공 지름 범위까지 따라가며 비교(평균 뺀 차이 — 노출 변화에도 강함). 03 킥 시각 0.33→1.00초(실제와 일치).
- 결과: 07 → 추정 88 km/h(80~97, 탭 0.2초), 05 → 75 km/h 그대로. USB 확정 6개(`check.mts`) 수치 변화 없음(IMG_0024 73.3→72.3).
- 03·01(학성초, 거의 정면 + 왼쪽 기둥이 더미에 가림)은 이제 0점 대신 '궤적/속도 비현실적'으로 실패 — refauto 도 같은 이유로 불안정(176 km/h 로 튐) 판정했던 영상이라 구도 한계.
- `lib/rearview/goal-detect.ts`: 골대 높이가 화면의 7% 미만이면 '확실'로 보지 않고 한 번 묻기(03 에서 벤치 지붕을 확실로 잡던 경우). 표본 492장 중 확실 55장 → 작은 것만 물음으로.
- 결과 화면: 배경 점선·골대 그림(ShotTrail)이 제목과 결과 카드를 가로질러 지저분 → `ThumbScreen` 에 `trail` prop, 프리킥 페이지는 영상 고르기 화면에서만 표시.
- 후속: 탭 장면 기본값 0.3초 — 07처럼 0.35초에 차는 영상은 장면을 조금 앞으로 옮겨야 정확. 안내 문구 검토.

---

## 2026-12-11 · Claude — 프리킥 '공이 차이는 장면을 찾지 못했습니다' (아이폰) 대응

- 제보: 레퍼런스 05.MP4 가 아이폰에서 위 문구로 실패. 같은 영상·같은 장면(0.5초)·자동 골대로 맥 node(`check.mts` 방식)와 데스크톱 크롬에서는 둘 다 측정됨 → 계산·자동 골대 문제가 아니라 아이폰에서 영상을 재생하며 프레임을 읽는 부분으로 좁힘(킥 찾기는 재생 2배속 + VideoFrame, 한 장면 읽기는 탐색이라 골대·공 단계는 정상).
- `lib/rearview/browser.ts`: VideoFrame 시각이 콜백 시각(mediaTime)과 0.25초 넘게 다르면 버리고 mediaTime 사용(사파리가 0·다른 기준을 주면 모든 프레임이 '시작 전'으로 걸러지던 경우). 재생으로 한 장도 못 받으면 한 장씩 탐색으로 다시 읽기.
- `lib/rearview/analyze.ts`: 킥 찾기에서 읽은 장면이 5장 미만이면 다른 문구('이 폰에서 영상을 재생하며 읽지 못했어요 (N장)')로 구분 — 다음 제보 때 원인 구분용.
- 참고: 05.MP4 는 공 두 개 중 오른쪽(키커 발 옆)이 차는 공. 왼쪽 공을 찍으면 '공을 충분히 따라가지 못했습니다 (0점)'.
- 검증: tsc·ESLint, 데스크톱 크롬(헤드리스)으로 05.MP4 전체 흐름 측정 확인. 아이폰 확인 필요.

---

## 2026-12-11 · Claude — 프리킥 점 찍기: 길게 누를 때 아이폰 메뉴·물체 선택 막기

- 사용자 제보: 오래 누르면 폰 선택 기능이 떠서 다음 점을 못 찍음, 모서리에 장애물이 걸치면 장애물이 선택됨(아이폰 '사진 속 물체 들어올리기').
- `app/analyze/freekick/page.tsx`: 점 찍는 영상 상자에 passive:false touchstart/touchmove preventDefault, contextmenu·selectstart 막기, video 는 pointer-events-none·PiP 끔. 화면 전체에 `.no-callout`(globals.css: -webkit-touch-callout·user-select none).
- 검증: tsc·ESLint 통과. 실폰 확인 필요.

---

## 2026-12-11 · Claude — 프리킥 골대 단계: 자동 인식 · 느린 점 옮기기 · 확대

- 골대 자동 인식: `lib/rearview/goal-detect.ts` 새로 추가. `scripts/refauto/detect.py` 의 `goal()`·`goal_partial()` 을 OpenCV 없이 TS 로 옮김(HSV 는 OpenCV 처럼 정수 반올림). refauto 장면 492장 중 488장이 파이썬과 같은 답(나머지 4장은 그물 앞 동점 갈림), 1920×1080 한 장 ~150–200ms. 숫자를 바꿀 땐 두 파일을 같이 고칠 것. 비교: `npx tsx scripts/rearview-app/goal-check.mts <jpg 폴더>`.
- 흐름(`app/analyze/freekick/page.tsx`): 1단계 버튼 '이 장면으로 다음' → 골대 찾기. 엄격 검사로 두 기둥+크로스바를 다 찾으면 묻지 않고 바로 3.공 단계('골대 고치기'로 수정 가능). 일부만/가려진 골대는 2.골대 단계에서 '맞아요 / 아니요, 직접' 한 번 물음. 못 찾으면 예전처럼 직접 찍기.
- 점 찍기: 누른 곳에 점, 누른 채 움직이면 점이 손가락의 0.35배로 움직임(`FINE`). 찍은 점은 34px 안을 누르면 잡힘. 단계별로 잡을 수 있는 점만(골대 단계=골대, 공 단계=공).
- 확대경: 영상 요소에서 바로 그림(장면 캔버스를 못 만든 영상에서도 보이게), 점을 옮기는 동안 + 찍은 뒤 1.2~1.5초, 원형 128px, 골대 선도 같이.
- 영상 크기: 점 찍는 동안 화면 가로 끝까지(-mx-4). 두 손가락 확대(최대 4배)·확대 버튼(1·2·3·4배, 엄지 쪽). 확대 중엔 톡=점, 끌기=화면 이동. 단계가 바뀌면 확대는 1배로.
- 검증: tsc·ESLint 통과. 390×844·375×667 에서 자동 인식·묻기·직접 찍기·느린 이동·확대경·두 손가락 확대 확인. 실제 아이폰 확인은 배포 후.
- 후속: 실폰 피드백 보고 FINE(0.35) 조정. 뒤 울타리를 골대로 잘못 잡는 장면이 있음(ref-rear/01) — 그래서 덜 확실한 경우는 묻게 둠.

---

## 2026-12-11 · Claude — 사진첩 영상 안 보임 · 맨 위 단계 표시 가려짐 수정

- 맨 위 가려짐: 홈 화면 앱의 상태바를 `black-translucent` → `black` 으로(`app/layout.tsx`). 화면이 상태바 아래부터 그려져 '1.장면 2.골대 3.공 4.확인'이 시계·배터리 밑으로 들어가 흐려지지 않음. (iOS 26 은 safe-area-inset-top 이 0 으로 오는 경우가 있어 여백으로 비켜 가기를 못 믿음.)
- 영상 안 보임: `lib/ios-video.ts` 추가. 첫 장면이 1.2초 넘게 안 오면 load() 다시 → 소리 없이 잠깐 재생·정지로 깨움(최대 3번). 영상 오류면 파일을 video/mp4 로 다시 감싸 한 번 더, 그래도 안 되면 안내 문구. 프리킥(`app/analyze/freekick/page.tsx`)·구속(`app/analyze/page.tsx`) 둘 다 적용.
- 검증: tsc·ESLint 통과, 390×844 에서 정상 영상 표시·깨진 파일은 재시도 후 안내 확인. 실제 아이폰 확인은 배포 후 필요.
- 후속: 홈 화면 앱은 상태바 설정을 처음 추가할 때 읽으므로 아이콘을 지우고 다시 추가해야 반영.

---

## 2026-12-11 · Claude — 앱 이름 변경: 킥도사 / Kick Guru

- 사용자가 정한 이름: 한국어 **킥도사**, 영어 **Kick Guru**. 스토어용 제목 예: "킥도사 Kick Guru - 프리킥·구속 측정".
- `app/manifest.ts`: name "킥도사 Kick Guru", short_name "킥도사"(홈 화면 표시), 설명 한국어, lang ko.
- `app/layout.tsx`: 페이지 제목 "킥도사 Kick Guru - 프리킥·구속 측정", applicationName, iOS 홈 화면 이름 "킥도사".
- 공유 카드 머리글 `FREEKICK MASTER` → `KICK GURU · 킥도사`, 공유 제목도 변경. 홈 화면 큰 글씨("HOW FAST YOUR FREEKICK")는 이름이 아니라 그대로 둠.
- 검증: tsc·ESLint 통과.

---

## 2026-12-11 · Claude — 홈 화면 앱 아이콘 · PWA 설정

- 아이콘 디자인: 노을 그라디언트(핑크→주황→노랑) 바탕, 위쪽 테두리에 골대(⊓, 그물 포함), 아래 수비벽 실루엣 3명, 공이 벽을 감아 넘어 골문 오른쪽 위 구석으로. 마스커블은 그림을 80%로 줄여 안전 영역 안에 둠. `scripts/icons/make-icons.mjs`(sharp)로 `public/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `app/apple-icon.png`(180), `app/icon.svg` 생성. 디자인 바꾸면 이 스크립트만 고쳐 다시 실행.
- `app/manifest.ts`: 이름 Freekick Master / Freekick, standalone, portrait, 배경·테마색 #0a0a0a, 아이콘 3종(any·maskable).
- `app/layout.tsx`: `appleWebApp`(capable, title, black-translucent 상태바) + 구형 iOS 용 `apple-mobile-web-app-capable`.
- 검증: tsc·ESLint 통과, 개발 서버에서 manifest·apple-touch-icon·아이콘 파일 200 확인.
- 후속: 배포 후 폰에서 기존 홈 화면 바로가기를 지우고 다시 추가해야 새 아이콘이 보임.

---

## 2026-12-10 · Claude — 찍는 방법 화면 2단 배치 · 영상 fps 표시

- `/start#guide`(찍는 방법)를 측정 첫 화면과 같은 틀로: 위 구도 그림, 아래 2단(요령 세로 + 긴 버튼 '찍었으면 ○○ 측정'), 옆에서/대각선 전환은 긴 버튼 아래. 위쪽 설명이 잘리던 문제 해결.
- `components/FpsBadge.tsx`: 고른 영상의 fps 를 파일 머리(`readCaptureInfo().container.fps`)에서 읽어 표시. 50fps 이상이면 '권장 사양', 아니면 노란 경고 + 아이폰/갤럭시 설정 위치. 구속 측정은 '이 영상으로 잴까요?' 아래, 프리킥은 1단계(장면) 안내 아래.
- 폰 기본 카메라는 웹에서 fps 를 정할 수 없어서 찍은 뒤 확인하는 방식. 긴 버튼 보조 문구와 요령 3번을 60fps 안내로 바꿈.
- 검증: tsc·ESLint 통과, 375×667·390×844 스크롤 없음, 30fps·60fps 시험 영상으로 표시 확인.

---

## 2026-12-10 · Claude — 실행 버튼 높이 상향 · 측정 첫 화면 2단 배치 (미커밋)

- 실행 버튼을 화면 아래에서 40~45% 높이로 올림. `ThumbScreen` 아래 영역이 `min-h-[45dvh]`이고 dock 이 그 위쪽에 붙음(아래는 엄지 받침 빈자리). 홈은 공 버튼 아래 받침 칸, 손 선택 창은 `mb-[30dvh]`.
- `ThumbScreen` 에 `side` prop 추가: 주면 아래 52dvh 를 세로 2단으로 나눔(엄지 반대편 = side, 엄지 쪽 = dock). 세로로 긴 주 버튼은 `btnTall`.
- 구속 측정·프리킥 측정 첫 화면: 위에 구도 그림, 아래 2단에 촬영 요령 4블럭 세로 배열(`ShotTips`, 줄인 문구) + 긴 버튼.
- 구속 측정의 '앨범에서 / 바로 촬영' 두 버튼을 프리킥처럼 '영상 고르기 / 촬영하기' 한 버튼(파일 선택 → 폰이 앨범·카메라 선택)으로 통일. 그래서 `/analyze` 에서 앱 안 촬영 화면(`KickRecorder`)은 더 이상 열리지 않음 — 파일은 남겨 둠.
- 검증: 변경 파일 tsc·ESLint 통과. 375×667·390×844, 왼/오른엄지에서 스크롤 없음, 긴 버튼 가운데 높이 41%.
- 후속: 실폰에서 확인 후 커밋·배포.

---

## 2026-11-09 · Codex — 모바일 테스트용 한손 UI 릴리스

- 사용자 화면 5개와 촬영 모드의 한손 UI, 손 선택 저장, 카드 전환을 한 커밋으로 묶음. `main` 푸시가 Vercel `shooting-like` 운영 배포를 시작함.
- 검증: 분석 테스트 60개 어서션, 변경 파일 ESLint, Prisma Client 재생성 후 전체 TypeScript 검사 통과.
- 영향 파일: `app/` 사용자 화면과 레이아웃, `components/thumb/`, `components/KickRecorder.tsx`, `components/ShootingGuide.tsx`, `lib/hand.ts`, `lib/chunk.ts`, `WORKLOG.md`. USB 분리 스크립트의 로컬 실행 권한 변경은 별개로 유지.
- 후속: iPhone Safari·Android Chrome에서 실영상 결과 카드와 양손 조작 확인. 대각선 뒤 구도의 비교 영상은 USB `05.MP4`.

---

## 2026-11-09 · Codex — 한손 UI 인수인계 및 다음 검증 순서

- `main`과 로컬 `origin/main` 추적 브랜치는 `3be603b`. 11-09 한손 UI는 작업 트리에 미커밋 상태로 있음. `scripts/refauto/usb_eject.sh`의 실행 권한 변경도 별도로 남아 있음.
- 우선 실영상으로 `/analyze`와 `/analyze/freekick`의 성공·실패 결과 화면을 휴대폰에서 확인. 왼손·오른손의 버튼 접근, 카드 넘김, 영상·궤적 잘림을 확인한 뒤 한손 UI를 커밋·배포할 수 있음. 대각선 검증용 `05.MP4`의 Mac 원장 값은 72.2 km/h.
- USB 원장 기준 영상 48개, 킥 판정 자동 확정 5·수동 확정 2·확인 필요 18·측정 불가 28·제외 2. Mac의 `refauto`·`refcollect` 작업은 둘 다 등록되어 있음.
- `06.MP4`는 골대 일부, 성인 골대 기본값으로 61.4 km/h가 나왔으며 기존 `accepted`로 수동 확정 상태. 실제 골대 규격을 확인하고 재계산한 뒤 확정값으로 사용할 것. 관리자 골대 일부 수정의 저장 → Mac 재계산 → 동기화도 확인할 것.
- 이번 작업에서는 로그·작업 트리·Mac 등록 상태·USB 원장을 대조함. 앱 실영상 테스트와 배포 상태 확인은 후속으로 남김. 변경 파일 `WORKLOG.md`.

---

## 2026-11-09 · Claude — 사용자 화면 5개: 스크롤 없는 한 화면 + 한손(왼엄지/오른엄지) 조작

사용자 결정: 대각선 = 배치 + 전환 애니메이션 / 손 = 첫 실행에 묻고 모든 화면 구석 ⇄ / 넘치는 내용 = 좌우로 넘기는 카드 / 범위 = 사용자 화면 5개(관리자 제외).
- 개념: 엄지 쪽 아래 구석 = 누르는 것, 반대편 위 구석 = 보기만 하는 것(제목·안내·결과). 프리킥처럼 엄지 구석(공) → 반대편 위(골대) 대각선.
- 손 저장: `lib/hand.ts` (localStorage `fk-hand`, `<html data-hand>`). `app/layout.tsx` 의 첫 `<script>` 가 그리기 전에 붙여 새로고침 깜박임 없음.
  CSS 변형 `lefty:` (`app/globals.css` `@custom-variant`) 로 좌우를 뒤집는다 — 서버 컴포넌트에서도 됨. 기본은 오른엄지
- 공용 부품 `components/thumb/`: `ThumbScreen`(100dvh 틀: top / 가운데 / dock + 맨 아래 줄 뒤로·⇄), `DockRow`(주 버튼이 엄지 쪽), `btnPrimary/Secondary/Light`,
  `HandToggle`, `HandAsk`(첫 실행 질문, 관리자 경로 제외), `SwipeDeck`·`DeckCard`(좌우 넘김 + 이름표), `FitBox`(비율 지키며 남는 칸에 맞춤 — 영상+캔버스), `useHand`.
  `lib/chunk.ts` (목록 나누기 — 서버 컴포넌트에서도 쓰므로 'use client' 파일에 두면 안 됨)
- 전환: `app/template.tsx` — 화면이 엄지 구석에서 대각선으로 들어오고 공 하나가 반대편 위로 날아감(CSS 애니메이션, reduced-motion 이면 끔). /admin 은 그대로
- 화면별: 홈(공=측정 시작 버튼이 엄지 구석, 공→골대 점선. 공통 촬영 요령 목록은 홈에서 빼고 /start#guide 로) · /start(구도 그림 2개 + 고르기 버튼은 독, 안내는 넘기는 카드) ·
  /leaderboard(7명씩 카드 3장) · /analyze(요령↔추가 설정 전환, 영상은 결과 때 높이만 줄이고 결과는 구속/검증/자세/피드백 카드) ·
  `KickRecorder`(자체 한손 화면) · /analyze/freekick(단계 안내는 위, 조작은 독. 영상 요소는 단계 내내 같은 요소 유지 — 좌표 계산 그대로)
- `ShootingGuide` 에 `fit` 옵션(그림이 남는 높이 채움 + 요령 2×2)
- 확인: tsc(변경 파일 오류 없음)·eslint 통과. 클라우드에서 next dev + 헤드리스 Chromium, 375×667·390×844 × 오른/왼엄지 44가지 상태에서
  세로·가로 스크롤 0, 화면 밖 버튼 0. 프리킥 점 찍기 화면은 실제 영상(01, webm 변환)으로 확인. **결과 화면(측정 끝난 뒤 카드)은 실제 분석을 못 돌려 브라우저로 아직 못 봄**
- 주의(Codex): 새 사용자 화면은 `ThumbScreen` 으로 감싸고, 누르는 요소는 `dock` 에. 좌우 뒤집기는 JS 대신 `lefty:` 클래스로

---

## 2026-11-08 (4) · Claude — 사용자 화면 사용법 정리 (디자인 유지, 흐름·문구만)

사용자 결정: 전체 흐름 한 번에, 홈에서 "어디서 찍었나요?" 를 묻는다.
- `/start` (새): "어디서 찍은 영상인가요?" — 옆에서(→ 구속 측정) / 공 뒤 대각선(→ 프리킥 측정) 그림 카드. '아직 안 찍었어요' 에서 구도별 장단점·요령
- `components/ShootingGuide.tsx` (새): 위에서 본 촬영 배치 그림(SVG) + 구도별 요령 4가지. /start · 구속 측정 · 프리킥 측정 첫 화면이 같이 씀
- 홈: 가운데 버튼 '구속 측정' → **'측정 시작'**(/start), 보조 버튼 '프리킥 측정' → '찍는 방법'(/start#guide). 아래 요령을 두 구도 공통으로
- 구속 측정(/analyze): 첫 화면 제목 '구속 측정 · 옆에서 찍은 영상' + 그림 요령. 키·공 규격은 접힌 '추가 설정 (선택)'.
  영어·전문 용어를 쉬운 말로 (MODEL ERROR/LOADING → '준비 중…', ANALYZING → '분석 중', IMPACT DETECTED → '킥 순간을 찾았어요',
  FIT nPT·환산 x → '중력 검산 통과', DIST → '날아간 거리', pts → 점, AI Feedback → 자세 피드백, 연직가속도 → '잰 중력 (9.8 이 정상)')
- 프리킥 측정(/analyze/freekick): 점 찍기를 **장면 → 골대 → 공 → 확인** 4단계로 (위에 단계 표시)
  - 장면: '공이 멈춰 있고 차기 전' 안내 + 슬라이더 + 한 장면씩 넘기기
  - 골대: `components/GoalMap.tsx` 골대 그림에 지금 찍을 모서리가 깜박임. '이 모서리가 안 보여요' → '보이는 끝 찍기' / '건너뛰기' 를 고르게.
    네 차례가 끝나고 계산할 만큼이면 자동으로 공 단계. 장면 다시 고르기는 점을 지움
  - 공: 공 한가운데 → 파란 원 크기 맞추기 → 다음
  - 확인: 골대 크기(가로 길이로 설명)·공 크기(나이대로 설명). 골대 일부면 '범위가 넓게 나올 수 있어요'
  - 결과: '실제는 a~b km/h 사이일 가능성이 커요', '추정' 뜻 설명, 실패 시 다음 행동 안내, '점 고치기'는 확인 단계로
- 관리자 대시보드 사용자 화면 목록·`docs/PAGES.md` 에 /start
- 확인: tsc·eslint 통과, VM 에서 next dev 로 /, /start, /analyze, /analyze/freekick 200 (서버 렌더). **브라우저 화면은 아직 못 봄**

---

## 2026-11-08 (3) · Claude — 관리자 '수정' 골대 도구도 골대 일부 지원

- `lib/rearview/goal-taps.ts` (새, 앱·관리자 공용): 골대 차례마다 모서리 / '보이는 끝'(가려짐·화면 밖) / 안 보임,
  `goalInput`(→ 보정 입력), `goalTapsOk`(받는 조건 = 기둥 하나 땅~꼭대기 + 다른 모서리 또는 크로스바 끝), `goalSides`(이을 변), `goalHeightPx`.
  `app/analyze/freekick/page.tsx` 는 이 모듈을 쓰도록 정리(동작 같음)
- `/admin/refauto` 수정 화면: 골대 도구에 '가려짐·화면 밖 — 보이는 끝 찍기'(주황 점) / '아예 안 보임'. 모서리 4개면 예전처럼 `clicks.goal`,
  일부면 `clicks.goal_partial = {corners: [BL,BR,TR,TL — 안 보이면 null], lines: {postL|postR|bar: 점들}}`. 너무 조금이면 저장 막고 안내
- `api/admin/refauto/edits`: `goal_partial` 검사(점 정리, 선당 10점, 같은 받는 조건) 후 저장. `goal` 이 있으면 `goal` 우선
- Mac: `review.sidecar_update` — 새로 찍은 쪽만 남김(goal ↔ goal_partial 서로 지움).
  `pipeline` — 사람이 찍은 `goal_partial` 이 있으면 자동 골대 검출을 건너뛰고 그대로 '골대 일부' 보정(`manual_partial`, 기록에 `manual: true`). 장면 재사용도 건너뜀
- 검증: tsc(변경 파일 오류 없음 — edits route 의 Prisma 클라이언트 오류는 원래 있던 것) · eslint 통과.
  05 영상에 '왼 기둥 안 보임 + 크로스바 끝' 을 메모리로만 넣어 pipeline 실행 → 74.2 km/h · 20.7 m · 추정(B) (확정값 72.2 · 20.8 m).
  sidecar 합치기 시험. **수정 화면은 브라우저에서 아직 안 눌러 봄**
- 로컬 확인 페이지(`review.py --review`, localhost:8765)의 골대 도구는 그대로 4점

---

## 2026-11-08 (2) · Claude — 앱 프리킥 측정: 골대 일부만 보여도 측정

- `lib/rearview/calibrate.ts`: `goal` 이 모서리별 null 허용 + `goalLines`(기둥·크로스바가 '보이는 끝' 점).
  모서리 4개면 예전과 같은 경로·숫자. 일부만이면: 보이는 모서리는 점, 보이는 끝은 '그 3D 선 위' 조건,
  카메라 높이 1.5±1.5 m·골라인에서 6 m 이상을 약한 사전값(z·(1+|z|)), 보이는 골대 쪽을 보는 시작 자세 21개(4칸마다)
  - 받는 조건(`goalInfoOk`): 모서리 4개, 또는 **기둥 하나 땅~꼭대기 + (다른 모서리 하나 또는 크로스바 끝)**.
    크로스바 양 끝만 보이는 경우는 경기장 선 없는 앱에선 거리가 30% 넘게 틀려(합성 시험) 받지 않음
  - 범위: 골대 일부면 카메라 위치가 공 크기 하나에 기대어 흐릿 → 공 크기 −20%/+25% 로 다시 맞춘 카메라까지 넣어 범위 양 끝
  - 진단: `goalPx` 모르는 모서리 null, `goalLinePx`, `partialGoal`
- `lib/rearview/analyze.ts`: 골대 정보 부족하면 바로 실패 안내. 관심 영역·추적 방향은 계산한 네 모서리(화면 밖 가능)로.
  골대 일부면 '측정' 등급 없음(최대 '추정') + 안내 문구, 범위가 1.6배 넘게 벌어지면 숫자 안 냄
- `app/analyze/freekick/page.tsx`: 골대 차례마다 **'가려짐·화면 밖 — 보이는 끝 찍기'**(노란 점, 기둥 아래 → 기둥이 보이는 가장 아래,
  위 모서리 → 크로스바가 보이는 끝) / **'아예 안 보임'**(건너뛰기). 같은 선 위 점끼리만 선을 그림. 골대가 너무 조금이면 측정 버튼 잠금 + 안내.
  공 크기 어림은 찍힌 기둥 높이로. 촬영 요령 문구에 '적어도 기둥 하나(땅~꼭대기)와 크로스바 일부'
- `scripts/rearview-app/check.mts`: `goal_partial` 킥은 비교에서 뺌 (네 모서리가 계산값)
- 검증: tsc(변경 파일 오류 없음, 기존 Prisma 클라이언트 오류만) · eslint 통과.
  합성 시험(4개 카메라×4 노이즈): 기둥+크로스바 끝이면 대부분 범위가 정답을 포함. 실제 영상(USB 1_확정)에서 한쪽 기둥을 지우고 앱 분석기 실행:
  05 82.2→87.3/82.9 · 09 88.1→85.4/85.5 · 11 80.0→80.5/80.5 · 04 85.5→85.9/85.9 km/h (전체 골대 → 오른 기둥만/왼 기둥만), 범위 ±15~20%.
  **화면 자체는 브라우저에서 아직 안 눌러 봄** (VM 에 Next 빌드 도구 없음) — 폰에서 확인 필요
- refauto-4 실행 결과(Mac 워커가 이미 반영): 측정 불가 30→28, 골대 일부로 계산된 킥 6개 중 5개 확인 필요, 06 은 예전 accepted 때문에 수동 확정 61.4 km/h(성인 골대 가정) — 확인 필요
- 남은 일: 관리자 '수정'의 골대 도구 → (3) 에서 반영

---

## 2026-11-08 · Claude — refauto-4: 골대 일부만 보여도 보정 (측정 불가 줄이기)

배경: 측정 불가 30개 거의 전부가 '골대를 찾지 못함'. 사용자 지시 — 골대가 잘리거나 가려져도 일부·높이만으로 유추.
- `detect.goal_partial(img)` (새): 엄격·넓힌 검색이 다 실패할 때만 실행. 받는 경우 = 모서리 2개 이상
  ① 기둥 하나의 위·아래 + 그 꼭대기에서 뻗는 크로스바(화면 끝까지 가도 됨) — '골대 높이'
  ② 두 기둥 꼭대기 + 크로스바 (아래는 더미·사람에 가림) — '골대 너비'
  거르기: 기둥 위로 이어지는 흰 선(울타리), 기둥 바깥쪽으로 같은 굵기로 이어지는 가로대, 그물 줄처럼 가는 선,
  휘어지는 선(지붕선으로 옮겨 탐 → 곧은 앞부분만), 반대 기둥 너머로 길게 이어지는 크로스바(현수막 테두리), 글씨·창틀처럼 굵고 짧은 것
  측정 불가 기준 장면 30개 중 실제로 골대 일부가 보이는 06·VID_626…·talkv_wmpRYf… 를 잡고, 그물 너머·광고판 오검출 일부는 남음(보정·판정에서 걸러짐)
- `calib.solve(obs["goal_partial"])`: 보이는 모서리는 점으로, 보이는 기둥·크로스바는 '이 3D 선 위에 있다'로 맞춤.
  기준이 적으므로 약한 사전값(폰 화각 0.74×긴 변 ±25%, 카메라 높이 1.5±1.5 m, 골라인에서 6 m 이상) — soft_l1 에 눌리지 않게 z·(1+|z|).
  시작점은 보이는 골대 쪽을 바라보는 카메라 105개(방향 7×거리 3×초점 5) → 경기장 선까지 넣은 짧은 맞춤 → 서로 다른 6개만 끝까지
  - 합성 시험(실제 scipy, 노이즈 1px, 4개 카메라): 경기장 선이 보이면 '오른 기둥+크로스바'·'두 꼭대기'가 골대 전체와 같은 결과(킥 거리 20.0 m/20).
    틀린 경우는 모두 f_stiffness < 8 로 드러남. 경기장 선이 없으면 거리 축척이 사전값에 기대 30% 넘게 틀리기도 함
- `pipeline` (VERSION refauto-4 → 다음 실행 때 전체 재계산): 판정
  - 경기장 선(f_ok)·키커 키·확정 장면 중 하나가 있으면 소프트 이유 '골대 일부만 보임 —…' → 최대 '추정(B)'
  - 없으면 '골대 일부만 보이고 경기장 선·사람 키 기준도 부족해 거리 축척을 정할 수 없음' → 확인 필요 (숫자를 확정으로 내지 않음)
  - 보이는 기둥·크로스바가 모델과 3px 넘게 어긋나면 이유 추가. 킥 `goal` 은 계산한 네 모서리(화면 밖일 수 있음), 찾은 조각은 `goal_partial`
  - 측정 불가 이유 문구: '골대를 찾지 못함 (기둥 하나와 그 위 크로스바 일부는 보여야 함)'
- 전체 골대가 잡히는 영상은 코드 경로·숫자 그대로 (엄격·넓힌 검색 먼저, 보정도 4점일 땐 기존 PnP 시작점)
- 확인: Mac VM 에서 06.MP4·VID_483… 을 pipeline.process 로 끝까지 실행(오류 없음). VM 에 scipy 가 없어 숫자 검증은 컨테이너 합성 시험으로만 함
- 주의/후속
  - **골대 규격**: 일부만 보이면 성인/유소년을 구별할 수 없음. 06 은 예전 수동 분석에서 유소년(5×2) 추정 → 영상 옆 `.json` 에 `"goal": "youth"` 를 넣어야 맞음
  - 06.json 에 예전 `accepted: true` 가 있어, 재계산되면 '수동 확정'으로 바로 올라감 — 관리자 화면에서 숫자 한 번 확인 필요
  - 측정 불가 중 상당수(중계 화면·레이더 클로즈업·드론·대화 장면)는 골대가 아예 없음 → 유튜브 수집 Jev 기준(`full_goal`) 강화가 별도 과제
  - 앱(`lib/rearview/calibrate.ts` + `/analyze/freekick` 탭 화면)은 아직 4모서리 필수 — 같은 방식(보이는 모서리 + 기둥·크로스바 위 점)으로 옮기는 작업 남음
  - 관리자 화면 '수정'의 골대 도구도 아직 4점 필수

---

## 2026-11-07 · Claude — 유튜브 레퍼런스 자동 수집 + 정답 입력 + 측정 정확도

목표: 속도를 아는 영상으로 지금 시스템의 오차를 확인 (사용자 결정: 속도 우선, 정답 데이터로 검증).
- 사전 조사(검색어 10개 → 영상 81개): 화면에 속도가 뜨는 킥 10여 개, 그중 상당수가 **스마트볼·앱 숫자**(아디다스 앱 표시)였고,
  대부분 골대 없이 작은 네트·부스에 참 → refauto 로 잴 수 있고 정답도 믿을 만한 것은 80개 중 1~2개. 그래서 자동 수집 + 엄격한 정답 기준
- `scripts/refauto/collect.py` (`refauto.py <폴더> --collect`): 검색어 회전(관련도/최신순) → yt-dlp 검색 → Jev 5문항
  (영상 종류·실제 촬영·측정 장비·페널티킥·골대) → 레이더 또는 페널티킥만 받기(하루 12개) → Mac 대기 폴더 → USB 맨 위로(숨김 이름 복사 후 바꾸기)
  → refauto 가 분석. 현황은 RefautoState `collector` 로 업로드. 가짜 yt-dlp·Jev·API 로 시험(중복·실패 재시도·USB 없음→대기→옮김·dry-run)
- `install_launchd.sh`: 6시간마다 수집 작업 추가(`com.shootinglike.refcollect`), `yt-dlp[default]` 최신으로 설치. `usb_eject.sh` 는 수집 중엔 기다리지 않고 USB 로 옮기는 중일 때만 기다림
- 정답: 관리자 화면 킥 카드에 '정답 입력'(속도·단위·장비·페널티킥) → edits `action: truth` 로 DB 에 바로 반영(kick.data.truth / penalty),
  Mac 은 `_refauto/truth.json` 에 백업, sync 는 정답을 지우지 않고 유지. 다시 계산해 킥 번호가 바뀌어도 t_kick 0.4초 안이면 이어 붙임
- cloud.py 올리기 모양 p2: 영상 `info.source`(유튜브 주소·Jev 판단), 킥 `data.p0`(킥 지점 좌표, 페널티 지점 확인용), 정답 — 다음 실행에서 전 영상 한 번 다시 올림(이미지는 중복 제거라 가벼움)
- `/admin`: 유튜브 수집 카드(실행 상태·받은 영상), '측정 정확도'(레이더 대비 평균 치우침·오차 중앙값, 확정만 따로, 페널티킥 거리 오차, 목표 20개)
- `/admin/refauto`: '정답 있음'·'유튜브 수집' 탭, 킥 거리 10~12 m 면 '페널티킥이면 표시' 안내
- 후속: Mac 에서 `install_launchd.sh` 다시 실행(수집 작업 설치) · Jev 기준은 실데이터로 조정 필요 · 옆 구도 영상(ballspeed)은 아직 연결 안 함

---

## 2026-11-06 (8) · Claude — 홈 설명 문구 · 사이트 글꼴 Pretendard

- 홈 설명을 네 줄 가운데 정렬로: 영상을 찍으면 공 속도를 측정합니다 / 장비는 필요 없습니다 / 검산을 통과한 값만 보여주고, / 측정 안 된 경우엔 이유를 알려드립니다
- 사이트 전체 본문 글꼴 Inter → Pretendard (jsDelivr 동적 서브셋 CSS, v1.3.9 고정). `--font-sans` 를 Pretendard 로, layout 에서 Inter 제거, `lang="ko"`
  (숫자·코드는 JetBrains Mono, 홈 영문 제목은 Anton 그대로)

---

## 2026-11-06 (7) · Claude — 홈을 '위에서 본 경기장' 배치로 다시

- 피드백(색이 촌스러움) 반영: 빛 번짐·무지개 그라데이션·노이즈 제거, 배경은 밝은 잔디 두 톤 줄무늬(#5CBB66/#53B05D)로 통일
- 화면 자체가 경기장: 터치라인·코너 아크·골대, 위 페널티 박스(골 에어리어에 '중력으로 측정하는 프리킥', 박스 안에 제목) →
  페널티 아크 → 설명 → 하프라인의 센터서클 안 원형 '구속 측정' 버튼 → 보조 버튼 둘 → 아래 페널티 박스에 촬영 요령 4가지
- 버튼: 흰색·햇살 노랑·하늘색(밝기가 비슷한 색) + 같은 진한 잔디색 테두리·글자·그림자로 통일감. 제목은 Anton(경기장 전광판 느낌)
- 한글 줄바꿈 단어 단위(break-keep). 휴대폰·PC 스크린샷 확인

---

## 2026-11-06 (6) · Claude — 홈 문구·축구장 디자인

- 문구: '중력으로 측정하는 공속도' · 'HOW FAST YOUR FREEKICK' · '…공 속도를 측정합니다 … 측정 안 된 경우엔 이유를 알려드립니다'
- 배경을 그림 파일 없이 CSS·SVG 로 그린 축구장으로: 잔디 줄무늬 + 잔디 결(노이즈) + 흰 경기장 선 + 조명 빛, 가장자리 어둡게(글자 대비)
- 버튼: 구속 측정 = 형광 잔디색, 프리킥 측정 = 하늘색, 리더보드 = 트로피 금색. 안내 카드 아이콘도 색별로
- 휴대폰 제목 크기 조정 (HOW FAST YOUR 가 한 줄에)

---

## 2026-11-06 (5) · Claude — 관리자 대시보드 · 홈 바로가기

- `/admin` 을 대시보드로 다시 만듦 (`app/admin/AdminDashboard.tsx`, 휴대폰 우선): 지금 할 일(확인할 킥·Mac 반영 대기) →
  자동화(레퍼런스 자동 분석: 워커 실행 중/대기/꺼짐, 마지막 동기화, 판정 분포 막대·탭 바로가기 / 유튜브 수집: 지금은 Mac 명령뿐) →
  데이터베이스 현황(DB 용량·Neon 0.5GB 기준선, 기록·정답표·자동 분석·이미지 개수) → 관리 화면 → 사용자 화면 → 아직 없는 기능
- 새 API `/api/admin/overview` (토큰 필요): count 몇 번 + `pg_database_size` + 이미지 용량
- `/admin/refauto?tab=review` 처럼 탭 지정 (대시보드에서 바로 이동)
- 홈: 구속 측정(주) · 프리킥 측정(베타) · 리더보드 버튼, 휴대폰 여백·글자 크기 정리
- 확인: iPhone 13 화면 + 가짜 API 로 스크린샷, eslint 통과, 콘솔 오류 없음

---

## 2026-11-06 (4) · Claude — 폴더 정리 버그 수정 (한글 폴더 이름 정규화)

- 증상(로그): 모든 영상이 '이미 처리한 같은 영상 — 건너뜀', 이어서 `학성초 프리킥.mp4` 옮기기에서 FileNotFoundError 로 실행 전체가 멈춤 (11-06 02:17 이후 동기화 없음)
- 원인: macOS 가 한글 이름(`3_확인필요` 등)을 NFC 로 찾아도 열어 주지만 디스크의 실제 이름(NFD)과 경로 문자열이 달라
  같은 파일을 다른 경로로 비교(→ 전부 '중복')하고, NFC 경로로 이름 바꾸기를 하다 실패. 멈춘 덕분에 '8_중복' 으로 옮겨지지는 않음
- 수정 (`library.py`): `real()` 실제 디스크 이름으로 경로 맞춤, `same()` 은 samefile 로 비교, 옮기기 실패는 기록만 하고 계속,
  원장이 가리키는 파일은 절대 '중복' 으로 옮기지 않는 안전장치, `refauto.run` 은 정리 실패해도 저장·업로드 계속
- `calib.solve`: 초점거리 훑기 시작값이 경계(5W) 밖이면 least_squares 가 오류 → 경계 안으로 자름 (07 이 '오류' 로 떨어지던 것)
- NFD 이름 폴더로 시험: 중복 오판 없음, 판정 바뀌면 다시 옮김

---

## 2026-11-06 (3) · Claude — refauto-2 재계산에서 08·09 가 확정에서 빠진 원인: OpenCV 판

- 재계산 결과(17:17): 측정 불가 30→20, 확인 필요 4→6, 그런데 **확정 5→3** (08 '멈춘 공을 찾지 못함', 09 '골대를 찾지 못함')
- 원인: Mac 가상환경의 OpenCV 4.12 — 영상 디코더 차이로 프레임 픽셀이 평균 2(최대 12) 달라 검출 경계값을 넘나듦.
  옛 코드로 4.12 에서 돌려도 똑같이 실패(내 변경 탓 아님). 5.0.0.93 에서는 04·05·08·09·11 이 86.2·72.4·81.7·85.3·80.8 로 원래 원장과 같음
- 조치: `requirements.txt` 에 `opencv-python-headless==5.0.0.93` 고정, `install_launchd.sh` 가 가상환경 패키지를 맞춤,
  `pipeline.VERSION` 에 OpenCV 판을 붙여 판이 바뀌면 자동 재계산, 워커 상태에 판 기록 → 관리자 화면 경고
- 골대 2차 검색 보강: 더미 위로 짧게 보이는 기둥 조각도 후보(세로 최소 H/60), '가려짐' 기준 완화(아래 잔디 50% 미만),
  화면 가장자리·울타리(기둥 위로 끊김 없이 이어지는 흰 선) 거르기. 4.12 의 09 도 실제 골대(1386~1739)를 찾음
  (참고: 5.0 엄격 검색의 09 골대는 더미 조각을 왼쪽 기둥으로 잡지만, 08 장면 재사용으로 카메라는 맞음 — 그대로 둠)
- **Mac 에서 할 일**: `bash scripts/refauto/install_launchd.sh /Volumes/64B/freekick` 한 번 (패키지 맞춤 + 바탕화면 'USB 안전하게 빼기')

---

## 2026-11-06 (2) · Claude — 영상 폴더 자동 정리 · USB 안전 분리 · 모바일 화면

- **영상 폴더 자동 정리** (`scripts/refauto/library.py`): 새 영상은 폴더 맨 위에 넣고, 분석 후 판정별 하위 폴더
  `1_확정 2_추정 3_확인필요 4_측정불가 5_프리킥아님 6_제외 7_오류 8_중복` 로 옮김(옆 `.json` 함께). 판정이 바뀌면 다시 옮김.
  원장에 상대 경로(`path`) 기록, 없거나 틀리면 이름으로 찾음. 폴더에 `_안내.txt` 생성.
  기존 USB 원장(경로 없음)도 다음 실행 때 다시 계산 없이 정리됨 — 임시 폴더로 시험(이동·중복·확정 후 이동·일시정지)
- **USB 안전 분리**: `USB 안전하게 빼기.command`(바탕화면 바로가기는 `install_launchd.sh` 가 만듦) / `npm run ref:eject`
  → `~/.refauto/pause` 로 워커를 영상 사이에서 멈추고 업로드도 미룸 → 분석 프로세스가 끝나면 `diskutil eject` → 일시정지 해제.
  USB 이름이 바뀌어 붙어도 같은 폴더를 찾고, 그냥 빠져 남은 잠금은 pid 로 확인해 넘겨받음. 매 실행 끝에 원장·수정 `.json` 을 `~/.refauto/backup/` 에 복사
- **모바일**: `/admin/refauto` 수정 화면을 휴대폰용으로 다시 만듦 — 사진이 위에 붙어 있고, 누른 뒤 끌어서 돋보기로 맞춤,
  마지막 점 지우기, 저장 버튼 하단 고정, 세로 영상도 화면 절반 안. 목록은 12개씩(더 보기)으로 이미지 요청을 줄임, 탭 가로 스크롤.
  `/admin` 에 페이지 주소 목록, `docs/PAGES.md`. `/admin/records` 표가 잘려 삭제 버튼이 안 보이던 것, `/leaderboard` 표 줄바꿈, 여백 정리
- 확인: iPhone 13 화면으로 dev 서버 + 가짜 API 로 수정 화면을 눌러 저장 요청 좌표(1920 기준)가 맞는 것까지 확인. eslint 통과,
  tsc 는 Prisma 클라이언트 생성 없이 돌린 것이라 API 쪽 타입 오류만 남음(화면 코드는 오류 없음)

---

## 2026-11-06 · Claude — refauto 자동화 마무리: 측정 불가 줄이기 + 손으로 고치는 길 열기

운영 상태 확인: Mac 워커(launchd)가 5분마다 `/Volumes/64B/freekick` 을 돌려 `/admin/refauto` 에 동기화 중 (11-06 01:28 마지막).
36개 영상 · 킥 판정 A 5 · 확인 필요 4 · 수동 1 · 제외 2 · **측정 불가 30 (거의 다 '골대를 찾지 못함')**.

- **버그: 실패한 킥에 `coord_w` 가 없어 관리자 화면이 1920px 로 가정** → 1280·480px 영상에서 골대·공을 찍으면 좌표가 틀리게 저장됐다
  - `pipeline.py`: 기준 장면을 만든 직후 `coord_w` 기록 (측정 불가·멈춘 공 못 찾음·추적 실패 킥에도)
  - `cloud.py`: 예전 원장처럼 없으면 영상 크기에서 계산(`default_coord_w`, Reader 와 같은 1920 축소 규칙)
  - `app/admin/refauto/page.tsx`: 화면도 같은 규칙으로 대체값 계산 (배포 필요)
- **골대 검출 2차 시도** (`detect.goal`): 엄격한 검색이 실패할 때만, 한쪽 기둥이 더미·사람에 가려 짧게 보이는 골대까지 찾는다
  - 기둥 아래가 잔디인지는 field_edge 대신 '화면 아래에 닿는 잔디 덩어리'로 직접 확인 (앞사람이 화면 아래를 가려도 됨)
  - 가려진 기둥은 아래가 잔디가 아니어야(가림막) 하고, 꼭대기가 다른 기둥과 맞아야 함. 아래끝은 보이는 기둥 높이만큼 내려 잡고 큰 오차(σ20)로 보정
  - 울타리 오인 방지: 기둥이 크로스바 위로 이어지거나 크로스바가 양쪽 밖으로 길게 이어지면 버림, 화면 가장자리에 붙은 골대 버림
  - 엄격한 검색 결과는 그대로 → 04·05·08·09·11 등 기존 확정값 불변 (기준 장면 10개·_work 이미지 166장에서 기존과 비교해 확인)
  - 07: 측정 불가 → 골대 검출 성공(확인 필요로 넘어감). 03: 여전히 못 찾음(골대 대부분이 더미에 가림 — 손으로)
- `VERSION = refauto-2` → 다음 워커 실행 때 전체 재계산·재동기화 (사람이 남긴 확정·제외·클릭은 영상 옆 .json 에 있어 유지)
- 남은 일: page.tsx 배포(push), 측정 불가로 남은 킥은 관리자 화면 '수정'에서 골대 4점·멈춘 공 클릭 → Mac 재계산

---

## 2026-10-01 · Claude — 앱 프리킥 측정(대각선 뒤) `/analyze/freekick` + 서버 비용 정리

**원칙: 분석은 전부 사용자 기기(브라우저)에서.** 영상은 서버로 가지 않고, 사용자 수가 늘어도 서버 연산·트래픽이 늘지 않는다.
- `lib/rearview/` (브라우저·Node 공용, 외부 의존성 없음): refauto 파이썬 파이프라인의 앱용 이식
  - `calibrate.ts` 골대 4점 + 멈춘 공 크기 + 폰 화각 사전값(f ≈ 0.74×긴 변 ± 0.08) → 카메라, 초점거리 1σ 범위
  - `track.ts` 멈춘 공 원 맞춤, 킥 순간(공 자리 변화), 7프레임 버퍼 추적(사슬로 첫 포착 → 예측 추적), 튀는 점 제거
  - `physics.ts` 중력+항력+마그누스 궤적 맞춤(refauto 와 같은 모델, 같은 추적점으로 ±0.5% 일치), 마지막에 다중 시작값
  - `analyze.ts` 흐름·판정, `browser.ts` requestVideoFrameCallback + VideoFrame(그림·시각 일치), 처리 중 영상 일시정지
- 화면 `app/analyze/freekick/page.tsx`: 장면 고르기 → 골대 4모서리·공 탭(돋보기, 끌어서 수정, 공 원 자동 맞춤·크기 조절) → 측정
  → 속도·범위·거리·발사각·골라인 높이, 계산한 골대·궤적 겹쳐 그리기. `/analyze` 에 링크
- **판정은 '추정'** (범위 표시). 이 구도에선 골대·공·키커 키로 초점거리가 정해지지 않음을 확인(사전값 없이 ±25%) →
  키커 키 입력은 뺐다. 기기 화각을 레퍼런스로 확인해 `focalPrior` σ≤0.03 을 넘기면 '측정'
- 검증 `npm run rv:check -- /Volumes/64B/freekick` (ffmpeg 필요, refauto 원장과 비교):
  05 +1.7% · 08 −2.4% · 04 −0.5% · 11 −0.9% · IMG_0024 −12%(refauto 카메라의 골대 잔차가 7px 로 큼, 미해결) · 09 원장 골대 좌표 오류.
  브라우저(Chromium, 05) 72~75 km/h, 7초 영상 분석 약 25초
- 비용: 영상 원본 업로드(`/api/dataset/upload`) 기본 차단(410, `DATASET_UPLOAD=1`·`NEXT_PUBLIC_DATASET_UPLOAD=1` 로 켬 —
  Vercel 4.5MB 한도·서버리스 디스크 휘발로 원래도 동작 안 함), `/api/reference-calibration` CDN 5분 캐시,
  `/api/leaderboard` CDN 1분 캐시, `/leaderboard` 조회 60초 캐시(unstable_cache)
- 확인: tsc·eslint 통과, `next build --webpack` 통과(샌드박스라 폰트는 가짜 응답). 실제 폰에서는 아직 안 돌려 봄
- 후속: 폰 실기기(아이폰 Safari·안드로이드 Chrome) 속도·메모리 확인, 결과 저장/리더보드 연동(지금은 저장 안 함),
  레퍼런스로 기기 화각 사전값 좁히기

---

## 2026-09-28 · Claude — refauto 외부 확인·수정: `/admin/refauto` + Mac 자동 워커

- DB: 마이그레이션 `20260928000000_add_refauto` (RefautoVideo·Kick·Image·Edit·State). Vercel 빌드의 `prisma migrate deploy` 로 적용
- API `app/api/admin/refauto/`: GET 목록 · `sync`(워커 업로드) · `images`(누락 확인/업로드, ≤20장·장당 1.5MB) · `image/[id]`
  · `edits`(화면→수정 요청 POST, 워커 GET pending / PATCH 완료) · `register`(A·수동 확정 → ReferenceVideo isActive=false). 모두 x-admin-token
- 화면 `app/admin/refauto/page.tsx`: 판정 탭, 확정/제외/수정(후보 프레임 클릭 편집)/정답표 등록, 워커 마지막 실행 표시. `/admin` 에 링크 추가
- 워커 `scripts/refauto/cloud.py` (`refauto.py <폴더> --cloud`), 자동 실행 `install_launchd.sh` (5분 + 폴더 감시)
- pipeline: 후보 프레임 6장(`frames/<이름>_k<n>_f<i>.jpg`, 고정 카메라만), `coord_w` 기록
- 검증: tsc·eslint 통과. **실제 DB·배포 환경에서는 아직 안 돌려 봄**
- 09-30 수정: Mac conda base 의 scipy 가 liblapack 누락으로 깨짐 → 전용 venv(`scripts/refauto/.venv`) 권장, install_launchd.sh 가 venv 우선 사용. 실수로 커밋된 `__pycache__` 제거 + .gitignore
- 후속: 커밋·푸시 → Vercel 에 ADMIN_REFERENCE_TOKEN 확인 → Mac 에서 `--cloud` 1회 → `install_launchd.sh`. 이미지가 Postgres 에 쌓이므로 용량 확인

---

## 2026-09-27 · Claude — 프리킥 레퍼런스 자동 작업 `scripts/refauto/` (+ 수동 레퍼런스 저장)

영상 폴더에 넣고 `npm run ref:auto -- /Volumes/64B/freekick` → 새 영상만 판별·보정·추적·궤적 맞춤 → `<폴더>/_refauto/`.
- 판별: 축소 스캔으로 '멈춘 공이 차여 위로 날아가는' 매끄러운 궤적을 찾는다. 없으면 '프리킥 아님'
- 보정: 골대(굵은 흰 기둥+크로스바, 경기장 안쪽만) + 페널티 박스 선·아크 + 더미 160 + 멈춘 공 + (있으면) 키커 키
- 추적: 원본 해상도, 흔들리는 영상은 배경 정합. 궤적: 자유 비행 구간만 늘려 가며 맞춤
- 판정 A/B/확인 필요/측정 불가/프리킥 아님. **사람 키 없이 선만 쓰면 f 가 3~5% 작게 잡혀 속도가 낮게 나오는 경향**
  (05 크로스바 도착 시각으로 확인) → 키커 기준 없으면 B
- 확인 페이지(`--review`, localhost:8765): 키커 발·머리 / 골대 4점 / 멈춘 공 클릭, 영상 정보 입력 → 영상 옆 `<이름>.json` 저장 후 재계산
- 같은 삼각대 장면은 사람이 확정한 카메라를 자동 재사용(`scenes.json`)
- 업로드(`--upload`, `--dry-run`): /api/admin/references 에 isActive=false 로. 수동 분석값이 있는 킥은 수동값 우선
- 수동 분석 레퍼런스(04·05·08·09·11 확정, 06·07 추정)는 `manual_refs.json` → 원장·CSV·업로드에 포함
- 실행 결과(freekick 32개 짧은 영상): 확정 5(04 86.2·05 72.4·08 81.7·09 85.3·11 80.8), 확인 필요 6, 측정 불가·프리킥 아님 나머지.
  1~4.mp4(100초대)·학성초는 이 환경 시간 제한으로 미처리 — Mac 에서 같은 명령으로 돌리면 됨
- freekick 폴더에 04/05/08/09/11.json (키커 키, 05·08 은 키커 클릭 좌표) 추가
상세 `scripts/refauto/README.md`

---

## 2026-09-27 · Claude — 대각선 뒤 측정 6차: 더미 160 cm 정정 + 측정 불가 영상 추정

- 더미 175→160 (사용자 정정). 04 81 / 05 68 / 08 83 / 09 88 / 11 82 km/h. 더미·키커 불일치 해소
- 07: 85~102 km/h (크로스바 맞는 장면 + 벽 9.15 m 가정 시 ~100)
- 06: 유소년 5×2 골대 가정 43~50 km/h
- 03: 96~105 이지만 초등부라 규격 확인 전까지 보류. 01·02 미처리
상세 `scripts/rearview/README.md` 6차

---

## 2026-09-26 · Claude — 대각선 뒤 측정 5차: 06·07 측정 불가 판정

- 06: 패닝 폰·망원·라인 없음 → 초점거리 미결정. 키퍼 캐치 시각과 궤적이 어떤 보정에서도 안 맞음. 60~90 km/h 범위라 판정 불가
- 07: 정면 구도 + 공이 골대 위로 사라짐 → 보류
- 원본은 `ref-rear/06.mp4`, `07.mov` 로 복사. 상세 `scripts/rearview/README.md` 5차

---

## 2026-09-26 · Claude — 대각선 뒤 측정 4차: 08·09·11 (10=05 중복)

- 08(172 cm) 83~84 km/h 골 / 09(182 cm) 88~89 km/h 크로스바 위 / 11(172 cm) 82~83 km/h 바운드 후 골
- 08 한 장면으로 보정(골대+라인+더미+키커 3명), 키커만 써도 1% 이내로 같음
- 영상 원본: `/Volumes/64B/freekick/08~11.MP4` → `ref-rear/` 로 복사(gitignore). 스크립트 `calib.py`, `fit_clip.py`, `check_heights.py`
상세 `scripts/rearview/README.md` 4차

---

## 2026-09-26 · Claude — 대각선 뒤 측정 3차: 더미 높이 반영, 03 시도

- 04/05: 82~88 / 69~73 km/h. 더미(175)와 키커(182) 기준이 5~7% 어긋나는데 05 크로스바 도착은 키커 기준만 맞음
- 03: 26.8 m, 104~112 km/h (정면 구도라 불안정, 더미 빼면 176 으로 튐) — 참고값. 01·02 미처리
- 앱 촬영 가이드 후보: "골대와 페널티 박스 선이 보이게, 대각선 뒤에서"
상세 `scripts/rearview/README.md`

---

## 2026-09-26 · Claude — 대각선 뒤 측정 2차: 경기장 라인 보정으로 수치 수정

1차(골대만)의 초점거리가 틀려 속도가 약 20% 높게 나왔다. 페널티 박스 라인·아크(표준 규격)를
골대·키커 키(182 cm)와 함께 맞춰 카메라를 다시 보정 → f 1373, 카메라 높이 1.25 m.
- 04: 82 km/h(1차 100), 킥→골라인 20.7 m / 05: 69 km/h(1차 81), 20.6 m
- 검증: 투영한 표준 라인이 실제 선과 겹침, 키커 키 0.5% 이내, 05 크로스바 도착 시각·높이를 제약 없이 맞춤
- 01~03 은 미처리(정면에 가까운 구도·손떨림·왼쪽 포스트 가림). 페널티 라인·골에어리어 라인은 보여서 같은 방식 시도 가능
`scripts/rearview/README.md` 2차 항목 참고

---

## 2026-09-26 · Claude — 대각선 뒤 구도 측정 프로토타입 (`scripts/rearview/`)

골대를 기준으로 카메라 자세를 잡고, 멈춘 공을 시작점으로 3D 궤적(항력+회전)을 화면 궤적에 맞추는 방식.
영상: `ref-rear/01~05.mp4` (gitignore). 04·05 로 검증, 01~03 은 아직.
- 04: 킥→골라인 24.9 m, 초속 약 100 km/h, 발사각 18°, RMS 1.1 px. 크로스바 위 4.9 m 로 넘어가 뒤 펜스에 맞음 — 화면과 일치
- 05: 24.6 m, 약 81 km/h, 22°, RMS 1.4 px. 크로스바 윗면(2.66 m)에 떨어지는 시각이 관측과 1프레임 이내
- 최대 오차원 = 초점거리(±10%). 정답(레이더 등) 없이 자체 일관성만 확인한 상태
- 수작업: 골대 모서리 4점, 멈춘 공 위치, 추적 가이드 몇 점. 자동화 전 단계
자세한 내용 `scripts/rearview/README.md`

---

## 2026-09-26 · Claude — 폰 동영상 테스트 페이지 (`ballspeed-downloads/ballspeed-phone.html`)

앱 배포 없이 폰에서 실제 영상으로 측정을 확인하기 위한 단일 HTML.
- `lib/ballspeed/*` 를 esbuild 로 IIFE 번들(`BallSpeed.analyzeVideo`)해 인라인 → **앱과 같은 코어, 외부 의존성 0**
- 앨범 선택 / 카메라 촬영(파일 입력), 공 규격 선택, 진행률, 결과(속도 또는 판정 보류 + 이유),
  궤적 오버레이(추적 오류 눈으로 확인), 진단 수치(화면2D·배율·연직가속도·SNR·fps·공 px·구도), 결과 텍스트 복사
- claude.ai 아티팩트로도 게시(폰에서 링크로 열기). 로컬 파일은 Mac 에서 AirDrop 해도 열린다
- 헤드리스 크로미움 검증: 합성 측면 클립(79.2 km/h) → 81.3 km/h(+2.7%), 중력검산 통과

### 후속
- 폰에서 가이드대로 찍은 클립 10~20개로 통과율 확인 → 결과 복사 텍스트를 모아 공유
- 파일은 `public/` 이 아니라 `ballspeed-downloads/` 에 둠(Serwist precache 에 섞이지 않게)

---

## 2026-09-26 · Claude — `db:reset` 스크립트 Prisma 7 대응 수정

첫 버전이 `new PrismaClient()` 로 만들어 "needs to be constructed with a non-empty, valid
PrismaClientOptions" 로 죽었다. Prisma 7 은 드라이버 어댑터가 필수다. 두 가지를 고쳤다.
- `lib/prisma.ts` 와 같은 방식으로 `PrismaPg(new Pool({connectionString}))` 어댑터 전달,
  접속 문자열은 `.env.local` → `.env` (`prisma.config.ts` 와 같은 우선순위)
- **ESM 으로 `import { PrismaClient } from "@prisma/client"` 하면 생성된 설정이 비어 같은 오류가 난다.**
  번들러를 거치는 앱과 달리 스크립트는 node 가 직접 실행하므로 `createRequire` 로 CJS 로 불러온다.

이 환경에서는 Neon 도메인이 막혀 DNS 에서 멈추는 것까지 확인(= 클라이언트 생성은 정상).
실제 삭제는 Mac 에서 실행해야 한다.

---

## 2026-09-26 · Claude — 사용자 앱/관리자 모드 분리 + 앱 내 촬영 모드 + 기록 초기화 수단

### 사용자 화면 (3개로 정리)
- `/` 홈: Reference DB 링크 제거, 카피를 한국어로, 가이드 4칸을 실측에서 나온 기준으로 교체
  (**"후방 대각선 권장" 문구 삭제** — 후방 구도는 원리적으로 못 잰다. 실패 137건 중 56건이 이 구도였다)
- `/analyze`: 관리자 링크 제거, 라벨 한국어화
- `/leaderboard`: 속도 우선 정렬(기존엔 폼 점수 우선), 한국어화, "중력 검산을 통과한 측정만" 명시

### 앱 내 촬영 모드 (`components/KickRecorder.tsx`)
찍고 나서 보류라고 말하면 늦다. 찍기 전에 잡아준다.
- `getUserMedia` 로 후면 카메라 + **60fps 요청**(기기가 못 주면 실제 fps 를 배지로 보여주고 경고)
- 구도 가이드 오버레이(공 위치, 가로 진행 방향), **4초 자동 정지**, 촬영 전 체크리스트
- MediaRecorder 미지원/권한 거부 시 안내 후 '앨범에서 선택'으로 유도
- 녹화본은 파일 업로드와 같은 경로로 분석 (`acceptVideoFile` 로 분리)

### 자세 모델 없이도 측정 (`speedOnlyResult`)
모바일에서 MediaPipe/YOLO 를 못 받아오면 **분석 자체가 막혀 있었다**. 이제 모델 실패 시
구속만 측정하고 자세 점수만 비운다. 모델 오류 문구도 "구속 측정은 그대로 됩니다"로 수정.

### 관리자 모드 (사용자 화면에서 링크하지 않음, 주소로 직접 진입)
- `/admin` 신규: 입구 + 토큰 설정 상태 표시
- `/admin/references` 기존 유지 — **레퍼런스 정답표는 계속 필요하다**(보정·검증의 유일한 수단)
- `/admin/records` 신규 + `GET/DELETE /api/admin/records`: 기록 목록, 개별/전체 삭제 (x-admin-token 필요)

### 기록 초기화
`scripts/reset-leaderboard.mjs` — `npm run db:records`(확인) / `npm run db:reset -- --yes`(삭제).
DB 는 Neon 이라 이 환경에서 직접 지울 수 없다. **사용자가 실행해야 한다.**
User·ReferenceVideo 는 건드리지 않는다.

### 확인
`npx tsc --noEmit` 통과, eslint 오류 0(경고 3건은 복사해 온 `lib/ballspeed` 쪽 미사용 변수).
**Mac 에서 `npm run build` 와 폰 실기기 확인 필요** (촬영 모드는 https 또는 localhost 에서만 동작).

---

## 2026-09-26 · Claude — 한글 파일명 버그 수정 + 전체 재측정 보고서 + /analyze 화면 정리

### ballspeed
- `safeName` 에 NFC 정규화 추가. macOS 는 한글 파일명을 자모 분리(NFD)로 저장해서
  `학성초 프리킥.mp4` → 클립이 `__shot01.mp4` 로 생성되고 다른 한글 영상과 덮어쓰기 충돌했다.
  이제 `학성초_프리킥_shot01.mp4`. 빈 이름이면 `clip` 으로 대체
- out/ 재빌드 + 루트 사본 갱신 (`dist/` 는 tsc 필요해 그대로. 앱은 `lib/ballspeed` 사본 사용)

### 재측정 보고서
`/Volumes/64B/freekick/측정결과_2026-09-26.txt` — 클립 137개, 통과 3개.
후방·정면 구도 56 · 촬영조건 미달 43 · 추적 오류 의심 26 · 궤적 짧음 9.

추적 오류 26건을 들여다본 결과: 대부분 30fps 에 공이 4~8px, 화면 2D 속도가 100~450 km/h 로 이미 비현실적.
연직 가속도가 20~277 m/s² 로 나오는데, 이를 중력에 맞추려면 환산을 x0.03~x0.3 해야 한다.
그러려면 공 지름이 실제로는 화면의 수십 배여야 하므로 **공이 아닌 것을 따라간 것**이 맞다.
즉 현재 밴드(x0.3~x3.5) 거부가 옳은 판단이고, 숫자로 더 보정할 여지는 없다. 검출 단계 문제다.

### /analyze 화면
- 업로드 화면: 촬영 가이드를 문장 하나에서 **체크리스트 4개**(옆에서 / 60fps / 폰 고정 / 킥 앞뒤 2~3초)로
- 키 입력 설명 정정: 구속은 공 크기 + 중력 검산이 담당하고 키는 자세 분석에만 쓴다
- 속도 카드: 보류일 때 **`0 km/h` 대신 "판정 보류"** 와 안내 (기존엔 0 이 그대로 보였다)
- 통과 시 `중력검산 통과 · 환산 x1.02` 표시
- `npx tsc --noEmit`·eslint 통과. **Mac 에서 `npm run build` 확인 필요**

### 남은 일
- 리더보드 기존 DB 에 예전 방식으로 쌓인 미검증 기록(1~61 km/h)이 그대로 있다 → 정리 필요
- 검출 단계 개선(추적 오류 26건)은 별도 작업

---

## 2026-09-26 · Claude — 중력 검산 발산 버그 수정 + 깊이 성분 검증 추가 (ballspeed & 앱)

IMG_0020~0027 진단에서 시작. "촬영 조건은 측정에 적합합니다" 인데 보류되던 원인 두 가지를 찾아 고쳤다.

### 버그 1 — 항력 보정 반복이 발산 (`src/measure.ts`)
`k(다음) = (G + 항력(k)) / 측정가속도` 는 k 에 대해 2차라 그대로 반복하면 터진다.
IMG_0022 에서 expectedVerticalAccel 이 **2,896만** 까지 튀어, 측정 9.59 m/s²(거의 정확히 중력)를
"물리적 범위 밖"으로 버렸다.
→ 감쇠(0.5 혼합) + 12회 상한. expected 가 0.55G~1.75G 를 벗어나면 **한계값으로 자르지 않고
항력 보정을 포기하고 순수 중력으로 검산**한다(자르면 그 값이 그대로 배율이 되어 더 나쁜 보정이 된다 —
실측으로 확인: 자를 때 x1.79 로 200 km/h, 포기할 때 x1.02).

### 버그 2 — 깊이 성분이 커도 검증을 통과
공이 카메라 쪽/반대쪽으로 날아가면 속도의 대부분이 **공 반지름이 줄어드는 속도**에서 나온다.
반지름은 모션블러에 가장 취약한 값인데, 중력 검산은 화면 세로축만 보므로 통과해 버린다.
IMG_0021/0022 가 이 경로로 화면 2D 83~93 → 172~200 km/h 로 부풀었다.
→ `depthShare`(깊이 속도 / 전체 속도) > 0.5 또는 반지름 변화 > 0.35 면 **검증 실패** 처리하고,
촬영 조건 판정에도 "옆에서 찍어야 잴 수 있습니다" 를 넣는다. 세계기록(211) 초과·8km/h 미만도 검증 실패.

### 결과 (freekick 137개 클립 재측정)
- 검증 통과 3건: 1_shot04 94.3 (연직 10.7) / 3_shot18 92.0 (13.0) / Experiment-2_shot01 15.9 (8.9)
  — 전부 물리적으로 납득 가능한 값. 이전 "성공 7건" 중 169.9·61.6 같은 값은 사라짐(발산이 만든 우연)
- 실패 사유: 깊이 성분 과다 56 · 촬영조건 미달(공 4px 미만 등) 43 · 연직가속도 불일치(추적 오류 의심) 26 · 궤적 짧음 9
- **회귀 없음**: 합성 측면 클립 95/70 km/h → 100.8 / 70.2 (수정 전과 동일)

### 반영
- `ballspeed`: `src/measure.ts`, 재빌드한 `out/ballspeed.mjs`·`out/ballspeed.html`·루트 사본
  (이 환경에 esbuild 를 따로 깔아 빌드. `dist/` 는 tsc 가 필요해 그대로 둠 — 앱은 `lib/ballspeed` 사본을 쓰므로 무관)
- `shooting-like`: `lib/ballspeed/*` 동기화, `npx tsc --noEmit` 통과

### 남은 문제
- 이 데이터셋의 3분의 2가 후방 구도 또는 공 4px 미만 → 촬영 가이드로 막을 영역
- 연직가속도 불일치 26건은 추적 오류 의심. 다음 진단 대상
- 한글 파일명 클립이 `__shot01.mp4` 로 생성되는 버그는 아직 남아 있음

---

## 2026-09-26 · Claude — 실제 폰 클립 37개 측정 결과 판정 (출시 블로커 발견)

드라이브 freekick 폴더 37개 영상 · 킥 133개 → **측정 성공 7개(5%)**.

### 블로커: 조건이 적합한 영상도 전부 보류
IMG_0020~0027, IMG_0528 (**1920x1080 60fps, 킥 1개, 5~14초 — 앱이 노리는 딱 그 조건**) 8개가
전부 `판정 보류 — 촬영 조건은 측정에 적합합니다`. 즉 **촬영 문제가 아니라 측정·검산 단계 실패**인데
보고서에 이유가 안 나온다. 제대로 찍은 사용자도 결과를 못 받는다는 뜻 → 최우선 진단 대상.
(보고서가 quality verdict 만 찍고 gravityCheck/curvatureSnr 실패 사유를 안 보여주는 것도 같이 고칠 것)

### 나머지 보류는 대체로 정당
30fps 27개, 공 지름 4px 미만 다수(480x480·400x224 포함), 후방 구도 9개. 앱 촬영 가이드로 막을 영역.

### 의심스러운 성공값
`1_shot10` 169.9 km/h (30fps, 신뢰도 0.47) — 아마추어 영상에서 나오기 어려운 값.
`Experiment-2_shot01` 15.9 (이미 궤적 오버레이가 입혀진 데모 영상). 검증 통과 문턱이 느슨할 가능성.

### 부수 버그
한글 파일명(`학성초 프리킥.mp4`)의 클립이 `__shot01.mp4` 로 생성 — 이름이 뭉개져 다른 한글 영상과 충돌한다.

### 다음
IMG_0020~0027 을 `~/shooting-videos` 로 복사받아 `--debug` 로 실패 원인 확인 (궤적 길이 / curvatureSnr / 추적 대상)

---

## 2026-09-26 · Claude — 유튜브 정답 17건 입력 결과: 쓸 수 있는 쌍 0건

원장 81클립 중 검증 통과 3건, 정답 39건(화면 표시 17 + 이전 제목 주장 22).
**겹치는 게 하나도 없다** — 정답이 붙은 클립은 전부 판정 보류, 통과한 3건에는 정답이 없다.

원인: 한 영상이 5~20 클립으로 잘리는데 정답은 킥 하나의 값이다. 같은 값이 여러 클립에 붙어
어느 것이 그 킥인지 구분되지 않는다. raw 2D 대비 정답 비율이 x0.39~x3.04 로 흩어진 것도 같은 이유.

- 보강: 정답 입력 페이지에 "그 킥의 클립 한 곳에만" 경고 추가, `apply_truth.mjs` 가 같은 값이
  여러 클립에 붙으면 경고
- 판단: **방송·하이라이트 유튜브로는 보정 데이터를 못 만든다.** 10개 영상을 돌려 수확 0.
  ballspeed 는 중력 검산으로 영상마다 스스로 스케일을 잡으므로 출시에 정답표가 필수는 아니다.
- 다음: 사용자의 실제 폰 클립(드라이브 freekick 36개)을 로컬에서 ballspeed 로 돌려 통과율·경고를 본다.
  업로드 10MB 제한이 문제였는데 로컬 실행이면 제한이 없다

---

## 2026-09-23 · Claude — 스피드건 없이 레퍼런스 만들기 + 앱 측정 경로를 ballspeed 로 교체

### 정답 수집 방식 결정
스피드건 사용 불가 → **화면에 속도가 표시된 영상**만 정답으로 쓴다.
OCR 자동 판독은 실패(레이더 LCD 는 tesseract 가 못 읽음 — 106.5 표시 프레임에서 전부 오판독).
→ **사람이 숫자만 치는 반자동 방식**으로 전환.

- `scripts/truth_frames.py` — 영상 전 구간을 2초 간격 프레임 띠로 만들고, 클립별 측정값과 나란히 놓은
  `_truth/index.html` 생성. 값 입력 후 `truth.csv` 내려받기. `--no-ocr` 로 자동 판독 생략(기본 권장),
  OCR 을 켜면 방송 자막처럼 선명한 숫자에는 ● 표시가 붙는다
- `scripts/apply_truth.mjs` — truth.csv 를 원장에 기록하고 편향·중앙오차·제안 계수 출력
- 실행: 영상 10개 → 프레임 169장, `~/shooting-videos/_truth/index.html` (2.1MB)

### 앱 (`/analyze`)
- `lib/ballspeed/` 추가 (ballspeed src 에서 node 전용 파일 제외, 상대 import 의 `.js` 제거)
- 속도는 이제 **ballspeed 가 측정**한다. 기존 포즈 파이프라인은 자세 피드백·오버레이용으로 유지
- `lib/analysis/merge-measurement.ts` — 중력 검산 통과 못 하면 `confidence: "failed"` →
  기존 `persistAnalysis` 가 저장을 막으므로 **리더보드·공유에 미검증 값이 들어가지 않는다**
- 결과 화면에 발사각·체공시간·비행거리·연직가속도 카드 추가, 보류 시 이유와 재촬영 조건 안내
- 진행률: 포즈 0~50%, ballspeed 50~100%
- 확인: `npx tsc --noEmit` 통과, eslint 통과. **이 환경에선 next build 불가(네이티브 바이너리가 macOS용) → Mac에서 빌드·실물 확인 필요**

### 영향 파일
`lib/ballspeed/*`, `lib/analysis/merge-measurement.ts`, `app/analyze/page.tsx`,
`scripts/truth_frames.py`, `scripts/apply_truth.mjs`, `package.json`

---

## 2026-09-23 · Claude — 유튜브 실영상 10개 측정 결과 + jev-collect 정답 기록 방식 수정

### 결과 (keep 상위 10개 → ballspeed)
- 클립 81개로 분할, **검증 통과 3개(4%)**. 영상 하나가 5~20 클립으로 잘림 — 리플레이·카메라 전환·줌을 킥으로 봄
- 통과한 3개도 신뢰 어려움: Ronny 영상 115.8 km/h(제목 주장 200 km/h대의 절반), "221 km/h" 영상 61.1.
  방송 영상은 공이 카메라 쪽/반대쪽으로 날아가고 줌·팬이 있어 **공 크기 스케일 + 중력 검산이 통과해도 틀릴 수 있음**
- 결론: 유튜브 방송·하이라이트 영상은 폰 측면 촬영용 앱의 정답/보정 데이터로 **부적합**. Jev 필터는 제대로 작동했고, 문제는 소스 자체

### 수정 (`scripts/jev-collect.mjs`)
- 이전 실행이 제목 구속을 영상의 **모든 클립(31개)**에 정답으로 붙였음 → 잘못. 원장 오염
- 기본값을 "원장에 넣지 않음"으로 변경, 실행 시 이전 title-claim 정답 자동 삭제
- `--truth-from-title` 로 켜도 검증 통과 클립이 정확히 1개인 영상에만 붙임
- 이번 원장은 통과 클립과 정답이 겹친 게 없어 보정 계수에는 영향 없었음

---

## 2026-09-23 · Claude — Jev 선별 → ballspeed 측정 연결 (`scripts/jev-collect.mjs`)

- `jev-filter-out*/results.json`의 keep 영상(우선순위 순, 기본 상위 10) → yt-dlp(ballspeed와 같은 60fps 우선 포맷,
  `<videos>/<id>.mp4`, 이미 받은 건 건너뜀) → `~/ballspeed/out/ballspeed.mjs`로 선별·분할·측정·원장
- 제목 구속(30~215 km/h)을 ballspeed `--truth`로 원장에 기록, `truthSource: "title-claim"` 으로 표시(미검증 주장)
- 비교 보고 `collect-report.txt`: 영상별 킥 수, 측정값, 제목 대비 오차, 중앙 절대오차
- 기본 경로: 영상 `~/shooting-videos`, ballspeed `~/ballspeed/out/ballspeed.mjs`. ballspeed 코드는 수정 안 함
- 검증: 합성 영상 2개(95/70 km/h) → 100.8(+6.1%)/70.2, 파일 없는 영상은 "다운로드 실패"로 보고. 순수 로직 테스트 추가
- 영향: `scripts/jev-collect.mjs`, `scripts/test-jev-collect.mjs`, `package.json`(jev:collect, test:jev)
- 후속: Mac에서 실제 유튜브 영상으로 실행(yt-dlp·ffmpeg 필요)

---

## 2026-09-22 · Claude — Jev 필터 2차 실측 (코드 변경 없음)

- 영문 "free kick speed km/h" 20개: 질문 수정 후 **전부 keep**. 과장 제목 영상의 real_footage 0.28→0.52, 0.41→0.63 로 회복
- 국문 "프리킥" 30개: keep 19 / review 1 / reject 10. 강의·원리 설명 8개를 0.9 이상 확률로 reject,
  경기 하이라이트 1개 reject, 20분 초과 1개 규칙 reject. 눈으로 본 오분류 없음
- 경계: 10~14분짜리 "프리킥 대결" 브이로그가 shot_compilation 으로 keep(우선순위 0.28~0.32로 하위)
- 현재 임계값 유지. 후속: keep 영상을 받아 자동 선별·측정 파이프라인에 넣어 실제 킥 검출률 확인

---

## 2026-09-22 · Claude — Jev 필터 1차 실측 반영

실측(검색 "free kick speed km/h", 20개): keep 16 / review 3 / reject 1, 2.3s, 약 $0.0007.
- 문제: `real_footage`가 **과장된 속도 주장(230·266 km/h)을 보고 실제 영상도 가짜로 의심**
  (0.41~0.53, Hami Mandirali 실제 영상이 game으로 reject). → 질문에 "매체만 판단, 속도 주장 신빙성은 판단 말 것" 명시
- 제목 구속은 코드로 파싱(`parseTitleSpeed`: km/h·kph·kp/h·/H·mph) 후 215km/h 초과 → 비현실(?!) 표시.
  그럴듯한 keep 영상만 `reference-candidates.csv`(url, km/h, 제목) 로 출력 → 정답 레퍼런스 후보
- 중복 영상 제거(`dedupe`), priority 0~1 정규화
- 영향: `scripts/jev-filter.mjs`, `scripts/test-jev-filter.mjs`
- 후속: 재실행으로 real_footage 개선 확인. 제목 구속은 업로더 주장일 뿐 → 레퍼런스 투입 전 영상 속 표시와 대조 필요

---

## 2026-09-22 · Claude — Jev 수집 전 필터 스크립트 추가 (`scripts/jev-filter.mjs`)

### 무엇
유튜브 후보 영상을 **다운로드 전에** 제목·채널·길이·설명만 보고 TypeSafe Jev로 선별. 의존성 0 (HTTP API 직접 호출).
- 입력: `--search "검색어" --limit N`(yt-dlp 필요) / `--input 파일|-`(yt-dlp -J, JSON 배열, JSONL)
- 출력(`jev-filter-out/`): `results.json`(원시 확률 보존), `keep.txt`(→ `yt-dlp -a`), `review.txt`

### 판단 구조 (요청 1회에 질문 3개)
- `content`(choice): single_shot_clip / shot_compilation / match_highlights / tutorial_or_talk / not_football_kicks
- `real_footage`(noul): 실제 촬영 vs 게임(FIFA/EA FC)·애니메이션
- `speed_shown`(noul): 구속 표시 여부 → 정답 있는 레퍼런스 후보 우선순위
- 정책은 코드(`POLICY`): 20분 초과·제목 없음은 API 호출 없이 reject / 실제촬영 <0.3 reject /
  슛확률 ≥0.6 & 실제촬영 ≥0.5 keep / 슛확률 ≥0.3 review. **임계값은 실데이터로 아직 미검증.**
- 키 없으면 규칙만 적용하고 전부 keep. 401은 전체 중단, 429/5xx 지수 백오프, 기타 오류는 review.

### 영향 파일
`scripts/jev-filter.mjs`, `scripts/test-jev-filter.mjs`, `package.json`(jev:filter, test:jev), `.gitignore`

### 후속
- 실제 API 호출 테스트 미실시(작업 환경 네트워크 차단). Mac에서 `npm run jev:filter -- --search "free kick speed" --limit 20` 로 확인 필요
- 결과 20~50개를 사람이 라벨링해 임계값 조정

---

## 2026-09-22 · Codex — TypeSafe 스킬 설치

- 변경: 요청한 `npx skills add typesafe-ai/skills --skill typesafe-ai` 실행 완료. 프로젝트 범위에 `typesafe-ai` 스킬 설치.
- 영향 파일: `.agents/skills/typesafe-ai/SKILL.md`, `.agents/skills/typesafe-ai/LICENSE`, `skills-lock.json`, `WORKLOG.md`
- 검증: 설치 명령 종료 코드 0, 스킬 파일 및 잠금 파일 생성 확인.
- 후속: 다음 대화 턴부터 스킬 사용 가능. API 키 설정은 별도 작업.

---

## 2026-09-22 · Claude — AGENTS.md에 TypeSafe(Jev) 스킬 규칙 추가

- 변경: `AGENTS.md`에 "TypeSafe / Jev" 섹션 추가 (스킬 사용, 적용 범위, `TYPESAFE_API_KEY` 규칙)
- 영향 파일: `AGENTS.md`
- 후속: Codex 쪽 `typesafe-ai` 스킬 설치, `.env.local`에 `TYPESAFE_API_KEY` 추가(사용자)

---

## 2026-08-11 · Claude — 공 지름을 고정 크기 스케일 기준으로 추가 (키 없이 구속 산출)

### 배경
전날 작업으로 '키 미상'을 정직하게 기록하게 됐지만, 여전히 **유일한 자(ruler)는 키커의
nose-to-ankle 픽셀 span**이었다. 즉 키를 모르면 스케일 자체가 추정이었다.
공은 규격으로 크기가 고정(5호 지름 22cm)돼 있고 **이미 bbox로 검출 중**이므로,
추가 모델 없이 두 번째 기준으로 쓸 수 있다.

### 신규 `lib/analysis/scale-reference.ts`
- `BALL_SPECS`: 5호 22 / 4호 20.5 / 3호 18.5 / 풋살4호 20cm. (FIFA는 둘레 규정 → 지름 환산)
- `estimateBodyScale(spanPx, heightM, provided)` → px/m + 불확실도(0.12, 키 미상이면 +0.06)
- `estimateBallScale({diameterPx, diameterCm, sampleCount, relativeSpread})` → px/m + 불확실도
  = √(박스 여유 0.08² + 양자화 (2/D)² + 산포/√n)
- `fuseScales(body, ball)` → **역분산 가중평균**. 키를 모르면 몸 쪽 가중치가 자동으로 떨어지고
  공이 추정을 이끈다. 두 기준이 25% 넘게 어긋나면 밴드를 gap/2 이상으로 넓힌다.
- `isBallSizePlausible(diameterPx, spanPx)`: **비율 게이트 0.09~0.27.**
  사람 키 120~200cm 어디든 공/span 비는 0.125~0.21이므로, 이 범위를 벗어난 공은
  오검출이거나 전혀 다른 거리에 있는 것 → 기준에서 제외.
  **가정한 키가 아니라 화면상 span으로 검증**하는 게 핵심 — 틀린 키 가정이야말로 이 게이트가
  견뎌야 할 실패 모드이기 때문.

### 트래커 (`kick-tracker.ts`)
- **임팩트 이전, 정지 상태**의 공 bbox에서만 지름 표본 수집(최대 60개).
  비행 중에는 모션블러로 박스가 늘어나고 카메라에서 멀어져 크기가 변하므로 무의미.
- 필터: 종횡비 1.35 초과 제외, 직전 프레임 대비 지름의 0.6배 넘게 움직였으면 제외,
  motion 기반 박스 제외. 컷 발생 시(임팩트 전) 표본 초기화.
- `TrackingOutcome.ballScale = {diameterPx(중앙값), sampleCount, relativeSpread(IQR/중앙값)}`

### 파이프라인 (`run-analysis.ts`, `confidence.ts`, `types.ts`)
- 속도 = `pxPerSecond / 융합 px/m`. `pixelSpeedToKmh`(몸 전용)는 더 이상 이 경로에서 안 씀.
- `confidence.ts`가 하드코딩된 scale 항 대신 **실제 `scaleUncertainty`**를 받는다.
  공 기준이 튼튼하면 "키를 입력하세요" 안내도 뜨지 않는다.
- **포즈 검출 실패해도 구속 산출 가능해짐.** 기존 `kickerHeightPx <= 0` 즉시 실패 조건 제거,
  궤적 outlier tolerance도 포즈 없으면 공 지름×8로 환산.
- `PipelineResult.scale: ScaleReport{pixelsPerMeter, relativeUncertainty, source, ballDiameterCm,
  ballSampleCount, disagreement}`, `ballDiameterPx` 추가.
- 옵션: `ballSizeId`, `useBallScale`(A/B용 킬스위치).

### 검산 (1080p, span 600px, 실제 100km/h 기준)
| 시나리오 | 몸만 | 최종 | 밴드 |
|---|---|---|---|
| 키 정확 + 공 정상 | 100.0 | 100.0 | ±7% (기존 ±12%) |
| 키 미상, 실제 190cm | 92.1 | **98.4** | ±8% |
| 키 미상, 실제 160cm | 109.4 | **101.6** | ±8% |
| 키 미상, 실제 120cm 아동 | 145.8 | **105.9** | ±23% |
| 키 정확 + 공 2배 오검출 | 100.0 | 100.0 (공 제외) | ±12% |
| 키 미상 + 공이 먼 거리(30px) | 100.0 | 100.0 (공 제외) | ±18% |

키 미상 샘플의 측정 불확실도 하한이 **±23% → ±17%**로 내려가, 어제 언급한
`MAX_SAMPLE_UNCERTAINTY=0.3` 게이트에 여유가 크게 생겼다.

### 스키마 (마이그레이션 필요)
`prisma/migrations/20260811090000_add_reference_scale_source/migration.sql`
- `ReferenceVideo`에 `scaleSource`, `scaleUncertainty`, `ballDiameterPx`, `ballDiameterCm` 추가.
- 전부 nullable. 기존 행 NULL = "스케일 미기록(신체 기준)".

### UI
- 레퍼런스 배치 페이지 / `/analyze` 양쪽에 **공 규격 선택** 추가(기본 5호).
- 배치 표와 저장된 레퍼런스 표에 `스케일` 컬럼(신체 / 공 / 신체+공, 툴팁에 밴드·표본수).

### 후속 필요사항
- **로컬에서 `npx prisma migrate deploy` + `npx prisma generate` 실행 필요.**
  샌드박스는 Prisma 엔진/SWC 바이너리를 받을 수 없어 `tsc`·`eslint`까지만 검증했다.
  `create()`에 넘기는 객체는 변수라 초과 프로퍼티 검사가 안 걸리므로, generate 전에는
  타입체크가 통과해도 런타임에 `Unknown arg` 로 실패한다.
- 유스/풋살 클립을 섞어 저장할 거면 배치 단위로 공 규격을 나눠 돌려야 한다(현재 전체 공통 1개 값).
- 골대·페널티 마크 자동 검출은 이번에도 제외. 필요하면 선 검출(Hough) 도입 검토.

---

## 2026-08-10 · Claude — 레퍼런스 DB: 키커 키를 몰라도 작업 가능하도록 변경

### 배경
레퍼런스 클립은 대부분 타인의 영상이라 **키커의 키를 알 수 없다.** 그런데 기존 페이지는
전체 공통 키 입력이 `"175"`로 하드코딩 프리필되어 있어, `playerHeightProvided: true`가
**항상** 전달됐다. 즉 모르는 키를 아는 것처럼 저장했고, 그 결과 측정 불확실도가 실제보다
6%p 낮게 기록되어 보정 게이트를 부당하게 통과할 수 있었다.

### 변경 (`app/admin/references/page.tsx` 단독 · 스키마/API 변경 없음)
1. **‘미상’이 1급 상태**가 됨. 상단 입력은 `기본 키 (cm, 모르면 비움)`으로 바뀌고 기본값은 **빈 문자열**.
2. **행별 키 입력 추가.** 배치 표에 `키 cm` 컬럼 신설. 비우면 상단 기본값을 따르고, 둘 다 비면 미상.
   - `ClipRow.playerHeightInput: string` (raw 문자열로 보관 — 입력 중 값이 지워지지 않게)
   - `resolveHeightCm(row) = parseHeightCm(row.playerHeightInput) ?? fallbackHeightCm`
   - `parseHeightCm`는 120~220cm 범위 밖/공백을 전부 `null`로 접는다.
3. **정답표의 `키cm` 컬럼이 실제로 적용된다.** 기존엔 `parseAnswerSheet`가 파싱만 하고 버렸음.
4. **분석**: `playerHeightProvided`가 이제 진짜 입력 여부를 반영. 미상이면 파이프라인 기본값
   175cm로 계산하되 `confidence.ts`의 `SCALE_HEIGHT_GUESS_UNCERTAINTY(+0.06)`가 적용된다.
5. **저장**: `playerHeightCm: null` 그대로 POST(스키마가 이미 nullable). notes에 `height unknown` 기록.
6. **표시**: 저장된 레퍼런스 표에 `키` 컬럼 추가 — null이면 `미상` 배지.

### 보정 계수에 미치는 영향
키 미상 샘플은 **제외되지 않고 불확실도만 넓어진 채 포함**된다(사용자 선택).
불확실도 하한이 ±19% → ±23%로 오르지만 `MAX_SAMPLE_UNCERTAINTY = 0.3` 게이트는 통과하므로,
키를 몰라도 레퍼런스 축적은 계속 가능하다. 다만 `REQUIRED_FACTOR_UNCERTAINTY = 0.08`에
도달하려면 키 미상 클립은 더 많이 필요하다.

### 후속 필요사항
- **기존 DB 행은 신뢰도가 과대평가되어 있다.** 8/10 이전에 저장된 행은 키를 모르면서도
  `playerHeightProvided: true`로 계산됐으므로, 정밀하게 하려면 재분석 후 덮어쓰기 권장.
- 근본 해결책은 키 대신 **공 지름(≈22cm)이나 골대/페널티 마크 같은 고정 크기 기준**으로
  스케일을 잡는 것. 파이프라인 변경이라 이번 범위에서는 제외했다.

---

## 2026-08-05 (3) · Claude — 레퍼런스 보정 신뢰도 게이트 + 배포 준비

### 배경
기존에는 레퍼런스가 **1건만 있어도** 보정 계수가 전체 사용자에게 적용됐다(`enabled: factors.length > 0`).
표본 수가 아니라 **측정 신뢰도**로 게이트를 걸도록 변경.

### 스키마 (마이그레이션 필요)
- `prisma/migrations/20260805120000_add_reference_measurement_quality/migration.sql`
- `ReferenceVideo`에 `measurementUncertainty Float?`, `measurementGrade String?`, `trajectoryPoints Int?` 추가.
- 기존 행은 NULL → **품질 미기록으로 간주해 보정에서 자동 제외**. 별도 삭제 작업 없이 옛 레코드가 무력화된다.

### 게이트 로직 (`lib/analysis/reference-calibration.ts`)
1. 개별 샘플 필터: `measurementUncertainty > 0.3`(=grade low) 또는 미기록이면 제외.
2. 통과한 샘플로 계수의 **상대 표준오차** 계산. 두 추정치 중 **큰 쪽**을 채택:
   - propagated: 각 샘플이 주장하는 정밀도의 가중 합성 `1/√Σ(1/u²)`
   - empirical: 샘플 간 실제 산포 `sd/√n / mean`
   - → 서로 값이 어긋나는 클립들이 "각자 자신 있다"고 주장하는 것만으로는 게이트를 못 연다.
3. `factorUncertainty ≤ 0.08`(8%)일 때만 `enabled: true`.
4. 거리 스케일(`metersPerPixel`)도 속도 보정이 켜진 뒤에만 제공.

예: 신뢰도 ±15% 클립이 4개 일치하면 8%/합격. 같은 4개라도 계수가 흩어지면 불합격. 1개는 아무리 좋아도 불합격.

### 수정
- `app/api/admin/references/route.ts`: 품질 필드 수신·검증·저장.
- `app/api/reference-calibration/route.ts`: 명시적 `select` 제거(스키마 변경 시 클라이언트 미재생성으로 빌드가 깨지는 것을 방지).
- `app/admin/references/page.tsx`: 저장 시 파이프라인 신뢰도 전달. 상단에 **보정 적용 여부 / 계수 불확실도 / 기준 대비 진행바 / 제외 건수** 표시, 목록에 행별 측정 신뢰도 컬럼 추가.
- `package.json`: `build`를 `prisma migrate deploy && next build --webpack`로 변경 → **배포 시 마이그레이션 자동 적용**. 원치 않으면 되돌리고 수동으로 `npx prisma migrate deploy` 실행할 것.
- `scripts/test-analysis.mjs`: 게이트 테스트 20건 추가 (총 60 assertion).

### 검증
- `npx tsc --noEmit`, `npx eslint .`, `npm test`(60 assertion) 통과.
- 이 환경에서는 Prisma 엔진 다운로드가 차단되어 `prisma generate` 실행 불가. 로컬 `npm install`(postinstall)에서 자동 생성됨.

## 2026-08-05 (2) · Claude — 분석 코어 통합 + 정확도 수정 + 레퍼런스 배치 자동화

> **Codex 주의**: `app/analyze/page.tsx`와 `app/admin/references/page.tsx`를 전면 교체했습니다.
> 추적/속도 로직은 이제 두 화면 어디에도 없고 `lib/analysis/pipeline/`에만 있습니다.

### 신규
- `lib/analysis/pipeline/` — 공용 분석 코어.
  - `frame-source.ts`: `fastSeek` 제거. `requestVideoFrameCallback`의 `mediaTime`으로 **실제 표시 프레임 시각**을 반환. 기존에는 요청 시각(`targetTime*1000`)으로 dt를 계산해 25fps 클립에서 ±10%+ 오차.
  - `kick-tracker.ts`: 프레임별 추적 상태. 임계값을 픽셀 상수 → **키커 신장 비율**로 전환(0.9 height/s, 0.65 height/s). person track ID 고정으로 골키퍼 오추적 차단. 씬 컷 시 트래커 리셋. 폼 계산 프레임을 임팩트 최근접으로 고정.
  - `trajectory.ts`: 결정적 exhaustive RANSAC + 최소자승 재적합. **2점(시작/끝) 계산 폐기**.
  - `confidence.ts`: 타이밍 양자화·피팅 잔차·스케일·카메라 이동·씬 컷·깊이 이동 의심을 제곱합으로 전파해 `± 구간`과 high/medium/low 등급 산출.
  - `vision-workers.ts`: 워커 메시지를 Promise로 감싼 공용 브리지.
  - `run-analysis.ts`: 프레임 루프 + 결과 조립. `/analyze`와 admin이 동일 경로 사용.
- `lib/analysis/reference-batch.ts` — 파일명/CSV 정답 파싱, MAE·편향·MAPE·P90·권장 계수 산출.
- `scripts/test-analysis.mjs` + `npm test` — 순수 로직 회귀 테스트 40 assertion.
- `docs/VIDEO_ANALYSIS_AUTOMATION.md` — 진단 및 로드맵(같은 날 1차 항목).

### 수정
- `lib/analysis/speed.ts`: 코–발목 span이 실제 키의 0.88배임을 반영(`NOSE_TO_ANKLE_HEIGHT_RATIO`). 기존 코드는 px/m를 약 12% 과소평가해 **속도를 상시 약 14% 과대평가**하고 있었음 → 이번 수정으로 **측정값이 약 12% 낮아짐**. `pixelSpeedToKmh` / `getPixelsPerMeter` 신규 export.
  - 이 편향은 2D 투영에 의한 과소평가와 방향이 반대라 서로 상쇄되고 있었음. 정면 촬영 클립은 이제 더 낮은 값이 나온다.
- `lib/analysis/form.ts`: `calculateFormScoreFromWorld` 추가(worldLandmarks 3D 각도 → 촬영각 무관). `FormResult.source`로 2d/world 구분.
- `lib/workers/pose.worker.ts`: `worldLandmarks` 전달.
- `lib/workers/ball.worker.ts`: 모션 분석 폭 420 → **640**(11m 거리 공이 5px로 뭉개지던 문제). 전역 변화 픽셀 비율로 **씬 컷 감지 + 카메라 이동 지표** 반환. 블롭 크기 임계값을 폭 기준으로 스케일.
- `app/analyze/page.tsx`: 1,515줄 → 749줄. 추적 ref 20여 개 제거, 코어 호출로 대체. 속도 카드에 `± 범위 · 신뢰도` 표시, 저신뢰 시 경고 배너. 촬영 안내를 "측면 촬영" 중심으로 변경.
- `app/admin/references/page.tsx`: 3,472줄 → 760줄. **클립 다중 선택 → 정답 자동 매칭 → 전체 분석 → 정확도 리포트 → DB 일괄 저장** 4단계로 재구성.
- `lib/analysis/client-video-analyzer.ts`: 709줄 → 130줄. 중복 추적 로직 제거, 코어 위임.
- `package.json`: `@ffmpeg/*` 의존성과 `setup-ffmpeg` postinstall 제거, `test` 스크립트 추가.
- `next.config.ts`, `eslint.config.mjs`: FFmpeg 관련 주석/ignore 제거.

### 삭제
- `app/api/admin/references/analyze-video-segments/route.ts`, `analyze-link/route.ts` (Gemini 기반. `GEMINI_API_KEY` 미설정 상태라 실사용 불가였음)
- `public/ffmpeg/worker.js`, `scripts/setup-ffmpeg.mjs` (브라우저 컷 기능 폐지)

### 검증
- `npx tsc --noEmit` 통과.
- `npx eslint .` 통과.
- `npm test` — 40 assertion 통과(궤적 피팅 이상치 제거, 스케일 환산, 신뢰도 등급, 정답표 파싱, 배치 지표).
- `npm run build`는 이 환경(Linux arm64 + macOS용 node_modules)에서 SWC 바이너리가 없어 실행 불가. **로컬에서 `npm install` 후 `npm run build` 확인 필요.**

### 후속 필요 (중요)
1. `npm install` 실행 — `@ffmpeg/*` 제거 반영.
2. **기존 ReferenceVideo 레코드는 폐기 후 재측정 권장.** 0.88 스케일 보정과 RANSAC 도입으로 measured 값 기준이 바뀌어 기존 `calibrationFactor`가 무효.
3. 실제 클립으로 `/admin/references` 배치를 돌려 MAE/편향 baseline을 남길 것. 이후 알고리즘 수정은 이 수치 대비로 판단.
4. 남은 구조적 오차(2D 투영, 카메라 에고모션)는 미해결 — `docs/VIDEO_ANALYSIS_AUTOMATION.md` Step 3 참조.

## 2026-08-05 · Claude — 영상분석 파이프라인 진단 및 자동화 개선 로드맵 정리

### 추가
- `docs/VIDEO_ANALYSIS_AUTOMATION.md` 신규 작성. 코드 변경 없음(분석/문서만).

### 핵심 진단
- **타임스탬프 신뢰 불가**: `app/analyze/page.tsx`의 `waitForVideoSeek()`가 `video.fastSeek()`(키프레임 스냅 허용)을 쓰면서 속도 계산 시각은 요청값 `targetTime*1000`을 사용 → 25fps 클립에서 dt 오차 ±10%+.
- **2D 투영 거리로 3D 속도 추정**(`lib/analysis/speed.ts`): 깊이 방향 비행에서 구조적 과소평가. global scalar 보정으로 교정 불가.
- **카메라 에고모션 미보정**: 패닝이 모션 차분 검출과 픽셀 변위 양쪽을 오염.
- **공 검출 해상도 손실**: 1080p → 960 → 420px. 11m 거리 공이 5~6px로 블롭 임계값 경계에 걸림.
- **속도 2점 계산**: 시작/끝 한 쌍만 사용해 단일 오검출에 취약.
- **신체 스케일 편향**: 코–발목(실제 키의 약 0.88배)을 전신 키로 나눠 속도를 상시 ~11% 과소평가.
- **절대 픽셀 임계값**(300/220 px/s)이 해상도·줌에 종속.
- **신뢰도가 사실상 이진**: `finalSpeed > 0`이면 `high` → 틀린 값에 high가 붙음.
- **검증 자동화 부재**: 회귀 지표(MAE/bias/실패율)가 없어 개선 여부를 수치로 판단 불가.
- **데이터 루프 단절**: `app/api/dataset/upload`가 `process.cwd()/.data/uploads`에 기록 → Vercel 서버리스에서 미동작.
- **로직 이원화**: `/analyze`와 `lib/analysis/client-video-analyzer.ts`가 분석 로직을 중복 보유.

### 제안 순서
1. Step 0: 분석 코어를 `lib/analysis/pipeline/`으로 추출하고 `/analyze`·admin 분석기를 통합 (모든 후속 작업의 전제).
2. Step 1: `fastSeek` 제거 + RVFC `mediaTime`, 궤적 RANSAC 피팅, 임계값 정규화, 0.88 계수 보정, 씬 컷 감지, person track 고정, 신뢰도 구간(±).
3. Step 2: fixture 클립 + headless eval + CI 회귀 게이트 (Step 1과 같은 스프린트).
4. Step 3~4: 에고모션 보정, ROI 2단계 검출, 공 지름 기반 깊이 추정, WebCodecs, 학습형 검출기, 조건별 calibration set.

### 후속 필요
- Codex와 Step 0 리팩터링 범위 합의 필요(`app/analyze/page.tsx` 1,515줄 분해 대상 확정).
- 문서 6장의 열린 질문 3건(촬영 조건 제한 여부 / 서버 정밀 분석 모드 / 레퍼런스 클립 커밋 가능 여부) 결정 필요.

## 2026-06-18 (4) · Codex — 레퍼런스DB 컷 추출 → 앱 분석 연결

### 수정
- `lib/analysis/client-video-analyzer.ts` 추가:
  - `/analyze`의 클라이언트 포즈/공 워커 기반 분석 로직을 재사용 가능한 `BrowserVideoAnalyzer`로 분리.
  - 로컬/Blob 영상 URL을 숨은 video/canvas로 샘플링해 앱 분석 속도, 공 이동 px, 키커 스케일 px, confidence, frame 수를 반환.
  - 20fps/최대 280프레임, 다중 포즈 발 추적, 발 주변 공 후보 랭킹, 임팩트 후 650ms 추적 윈도우를 적용.
- `app/admin/references/page.tsx`:
  - Manual Segments에서 `Cut + Analyze` 버튼을 추가해 FFmpeg 클립 추출 후 즉시 앱 분석을 실행.
  - 이미 잘라낸 클립도 `Analyze Existing Clips`로 재분석 가능하게 함.
  - 분석 결과를 클립별 `ACTUAL / APP / ERROR`로 표시하고, 성공한 앱 속도를 해당 배치 row의 `App km/h`에 자동 반영.
  - 단일 클립 분석 성공 시 현재 레퍼런스 폼의 실제 속도/앱 속도/구간/픽셀 측정값도 채움.
  - Segment Helper를 접힘 영역으로 바꾸고, 핵심 작업 버튼을 `Reset / Save / Cut / Cut + Analyze` 중심으로 단순화.

### 검증
- `npm run lint` 통과.
- `npm run build` 통과. 기존 MediaPipe dynamic dependency 경고만 유지.

### 후속 필요
- 브라우저에서 실제 `/admin/references` 페이지에 레퍼런스 영상을 올려 `Cut + Analyze` 런타임 결과를 확인하고, Nicky 89km/h 클립의 보정 계수 분포를 저장해야 함.

## 2026-06-18 (3) · Codex — 방송/레퍼런스 영상 자동 분석 안정화

### 수정
- `lib/workers/pose.worker.ts`: MediaPipe Pose `numPoses` 를 1→3으로 변경해 골키퍼/키커가 같이 보이는 영상에서 키커 포즈를 놓칠 가능성을 낮춤.
- `app/analyze/page.tsx`:
  - 분석 샘플링을 12fps/168프레임에서 20fps/280프레임으로 상향해 25fps 방송 클립의 짧은 임팩트 구간을 더 촘촘히 봄.
  - 임팩트 후 공 추적 윈도우를 360ms→650ms로 늘려 0.4~0.5초짜리 페널티킥 비행 구간을 놓치지 않게 함.
  - 다중 포즈 결과에서 사람 간 발 샘플이 섞이지 않도록 pose index + foot side 별로 이전 발 위치를 추적.
  - 프레임별 가장 빠른 발을 전역으로 선택하되, 이미 잡은 발에서 너무 멀리 튀는 대상 전환은 감점.
  - 공 후보 선택을 임팩트 전에는 active foot 주변 후보 중심으로 재랭킹하고, 큰 신체/그래픽 움직임 후보를 감점.
  - 기존의 너무 이른 ball-only 임팩트 확정을 제거하고, 발 주변 확인 또는 포즈가 전혀 없을 때의 강한 공 이동만 임팩트로 인정.
  - 폼 계산용 관절이 부족해도 공 궤적 + 신체 스케일이 있으면 구속은 산출하도록 완화.

### 검증
- `npm run lint` 통과.
- `npm run build` 통과. 기존 MediaPipe dynamic dependency 경고만 유지.
- 로컬 dev 서버 `http://localhost:3001/analyze` 브라우저 로드 확인, 콘솔 error/warn 없음.

### 한계
- 실제 Nicky MP4 업로드 전체 런타임 분석은 브라우저 파일 선택/모델 로딩 자동화까지 수행하지 못함. 사용자 환경에서 하드 리로드 후 재분석 필요.
- 근본적으로 정확도를 더 올리려면 학습된 공 detector 또는 ROI/크롭 기반 분석 모드가 다음 단계.

## 2026-06-18 (2) · Codex — Nicky 55mph MP4 분석 실패 원인 추가 진단

### 확인 결과
- `/Users/sun/Downloads/01_input_Nicky_55mph_89kmh.mp4` 는 정상 MP4: H.264, 1920x1080, 25fps, 12.4초, 약 7.2MB.
- 파일 형식/용량은 `/analyze` 및 어드민 비디오 입력 조건을 통과함. 이전 JPEG 문제와는 다름.
- 문제는 영상 내용/알고리즘 적합성:
  - 방송 편집본이라 인트로, 블러 전환, 그래픽 오버레이, 레이더 화면 컷이 포함됨.
  - 골키퍼와 키커가 동시에 움직여 `numPoses: 1` 포즈 분석이 키커가 아닌 골키퍼를 잡거나 중간에 대상이 바뀔 수 있음.
  - 공 추적은 학습 모델이 아니라 프레임 차분 기반이라 실제 공보다 골키퍼/키커/그래픽 움직임이 상위 후보로 잡히는 프레임이 많음.
  - 25fps이고 실제 임팩트~도착 구간이 약 0.4~0.5초로 짧아 12fps 샘플링에서 안정적인 궤적 산출이 어렵다.
  - 카메라가 대각선/원근 방향이라 바디 픽셀 스케일 기반 속도 추정은 실제 55mph(약 89km/h)를 크게 과소/오검출할 가능성이 높음.

### 후속 권장
- 이 클립은 일반 `/analyze` 자동 구속 산출용보다 어드민 레퍼런스용으로 다루는 것이 적합.
- 레퍼런스 등록 시 `knownSpeedKmh=89`, 페널티 거리 `knownDistanceMeters=11` 전후, 임팩트~골라인/키퍼 도착 타이밍을 수동으로 잡아 timing 기반 measured speed를 쓰는 쪽이 안정적.
- 자동 분석을 개선하려면 최소한 키커 ROI 지정/크롭, 편집 컷 제거, 다중 포즈 중 키커 선택, 또는 학습된 공 detector가 필요.

## 2026-06-18 · Codex — 영상 분석 실패 원인 진단

### 확인 결과
- 사용자가 공유한 파일 경로는 비디오가 아니라 `JPEG image data`, `576x323` 정지 이미지임.
- `/analyze` 및 `/admin/references` 업로드 흐름은 `video/*` 또는 영상 확장자만 허용하므로 해당 파일은 정상 분석 대상이 아님.
- 사용자 분석 파이프라인은 여러 프레임의 포즈/공 이동량을 샘플링해 임팩트와 속도를 추정한다. 정지 이미지 또는 1프레임 영상으로는 속도/궤적 산출이 불가능.
- 현재 공 추적 워커는 학습된 공 객체 모델이 아니라 프레임 간 움직임 차분 기반이라, 저해상도 방송 클립/자막/카메라 패닝/작게 보이는 공에 취약함.

### 후속 권장
- Photos/앨범에서 스크린샷·Live Photo 정지 프레임이 아니라 원본 `.mov`/`.mp4` 영상을 내보내서 테스트.
- 원본 클립은 공과 전신이 크게 보이고, 임팩트 전후 1~2초 이상이 포함되며, 가능하면 60fps 이상인 파일을 사용.
- 방송/유튜브 레퍼런스는 현 공 추적 방식으로 자동 속도 산출보다 어드민 레퍼런스의 수동 구간/거리 보정 워크플로우가 더 안정적.

## 2026-06-14 (5) · Claude — cut 워커 import: ESM 소스 인라인으로 재수정

(4)의 self-host 가 실패: 같은 `Cannot find module 'blob:...'` 재발.

### 추가 진단 (확정)
- 배포된 vendored UMD 워커(`814.ffmpeg.js`) 내부를 디스어셈블해 보니 코어 로딩이
  `self.createFFmpegCore=(await r(454)(o)).default` — 즉 **@ffmpeg 가 배포한 UMD 워커
  자체가 webpack 빌드로 동적 import 가 `__webpack_require__`(r) 로 재작성된 채 깨져 있음**
  ("Cannot find module" 문자열도 번들에 박혀 있음). 그래서 UMD 워커를 self-host 해도 동일.
- @ffmpeg 워커는 `import(/* @vite-ignore */ coreURL)` 를 쓰는데 **webpack 용 무시 주석이
  없어** 어떤 webpack(@ffmpeg 빌드든 Next 빌드든)을 거치면 깨진다.

### 수정 (`scripts/setup-ffmpeg.mjs`, `public/ffmpeg/worker.js`)
- setup 스크립트가 **ESM 워커 *소스*** (`dist/esm/worker.js`, native `import()`)를
  `const.js`/`errors.js` 까지 인라인해 단일 정적 ESM 모듈로 생성. 정적 파일은 어떤 번들러도
  거치지 않으므로 `import(coreURL)` 가 네이티브로 동작 → blob 코어 정상 로드.
- 이 파일을 classWorkerURL 로 넘김(코드는 (4)에서 이미 적용됨). `node --check` 통과.

### 요청
- 배포 후 **시크릿 창**(또는 SW unregister)에서 cut 재시도.
- 그래도 실패 시 화면의 실제 ffmpeg 문구 공유.

---

## 2026-06-14 (4) · Claude — cut 진짜 원인 해결: webpack 워커 import 깨짐

실제 에러(사용자 보고): **`클립 생성 실패: Error: Cannot find module 'blob:https://...'`**

### 진단 (확정)
- `@ffmpeg/ffmpeg` 의 워커는 코어를 `import(coreURL)`(coreURL = blob)로 로드한다(`dist/esm/worker.js`).
- 그런데 `new Worker(new URL('./worker.js', import.meta.url))` 로 워커를 만들면 **Next(webpack)가 워커를 번들하면서 내부 동적 `import()` 를 재작성**한다. 런타임에 blob 코어 모듈을 webpack 모듈맵에서 못 찾아 `Cannot find module 'blob:...'` 로 실패. (앞선 COOP/COEP 제거로 로딩 자체는 시작되어 이 단계까지 도달하게 된 것.)

### 수정 (`app/admin/references/page.tsx`, `scripts/setup-ffmpeg.mjs`, `package.json`, `eslint.config.mjs`, `public/ffmpeg/worker.js`)
- **self-contained UMD 워커 번들을 classWorkerURL 로 사용**: `@ffmpeg/ffmpeg/dist/umd/814.ffmpeg.js` 를 `public/ffmpeg/worker.js` 로 복사(vendored)하고, 동일 출처에서 blob 으로 받아 `ffmpeg.load({ classWorkerURL, coreURL, wasmURL })` 에 전달. webpack 을 거치지 않으므로 워커의 `import(coreURL)` 가 네이티브로 동작 → blob 코어 정상 로드.
- `scripts/setup-ffmpeg.mjs`: dist/umd 의 워커 번들(파일명 버전마다 다름)을 자동 탐색해 `public/ffmpeg/worker.js` 로 복사. 실패해도 빌드 안 막음(커밋된 사본 사용).
- `package.json`: `postinstall` 에 `node scripts/setup-ffmpeg.mjs` 추가(버전 업 시 자동 갱신).
- `eslint.config.mjs`: `public/ffmpeg/**`(벤더 번들) lint 제외.

### 검증/요청
- `npm run lint` 통과. 런타임은 배포 후 확인 필요 → **하드 리로드/SW unregister 후** cut 재시도.
- 코어 자체(unpkg ESM)는 그대로 두되, 워커만 self-host. 코어까지 self-host 하려면 별도 작업(앞 항목 참고).

---

## 2026-06-14 (3) · Claude — cut "클립 생성에 실패했습니다" 후속

진전: COOP/COEP 제거로 FFmpeg 로딩은 성공(초기화 타임아웃 사라짐). 이제 실제 cut/인코딩 단계에서 실패.

### 진단
- 메시지 "클립 생성에 실패했습니다"는 `getClipCutErrorMessage`의 **fallback**(비-Error throw 시). `@ffmpeg/ffmpeg` worker는 내부 에러를 `e.toString()` **문자열**로 reject(`node_modules/@ffmpeg/ffmpeg/dist/esm/worker.js`)하는데, 기존 코드가 `instanceof Error`가 아니라며 그 문자열(=진짜 ffmpeg 에러)을 버리고 있었음.
- 추정 원인: 매 클립을 `libx264`로 **강제 재인코딩**하던 변경 때문에 실제 고해상도 footage에서 wasm 메모리 초과/abort 가능성. (확정은 아래 에러 노출로 확인 예정.)

### 수정 (`app/admin/references/page.tsx`)
- **실제 에러 노출**: `getClipCutErrorMessage`가 문자열/객체 reject 값을 그대로 표면화 → 화면에 "클립 생성 실패: <실제 ffmpeg 메시지>" 표시.
- **copy 우선 + 재인코딩 fallback**(`cutClipData` 헬퍼 신설): 1) 먼저 `-c copy`로 가볍게 시도(H.264 mp4/mov는 빠르고 메모리 거의 안 씀) → 2) 실패/빈 결과면 `libx264 -preset ultrafast`로 재인코딩(webm/VP9·mkv·avi 대응). 매 클립 강제 재인코딩 제거로 OOM 회피.

### 한계/요청
- 브라우저 런타임 검증 불가(샌드박스). 배포 후 **하드 리로드/SW unregister** 뒤 재시도 필요.
- 그래도 실패하면 이제 화면에 **실제 ffmpeg 에러 문자열**이 보이므로, 그 문구를 공유해주면 정확히 특정 가능.

---

## 2026-06-14 (2) · Claude — cut clip "FFmpeg 초기화 타임아웃" 진단/수정

증상(사용자 보고): cut 시 클립이 만들어지지 않고 **"FFmpeg 초기화가 시간 안에 끝나지 않았습니다. 네트워크 상태가 좋을 때 새로고침한 뒤 다시 시도해 주세요."** 발생.

### 진단
- 이 에러는 **cut 명령**이 아니라 `ffmpeg.load()`(워커 생성 + wasm 초기화) 단계에서 발생. 따라서 1차 수정(재인코딩)은 이 증상과 무관(여전히 유효한 개선이지만 원인 아님).
- 근본 원인: `next.config.ts`가 `/admin/references/*`에 **COOP `same-origin` + COEP `credentialless`**(cross-origin isolation)를 설정. 그런데 코드는 **단일 스레드** `@ffmpeg/core`(`/dist/esm`)를 사용 → SharedArrayBuffer/isolation 불필요. 코드 전역에 `SharedArrayBuffer`/`crossOriginIsolated`/멀티스레드 사용 없음(grep 확인).
- isolation이 켜지면 unpkg(약 30MB wasm) cross-origin 코어 fetch와 **Serwist service worker가 캐시에서 서빙하는 `@ffmpeg/ffmpeg` 워커 청크** 로딩이 막혀 `load()`가 멈추고 180초 후 타임아웃 → 위 메시지. 이 헤더는 `687c935`(Gemini segment 기능 커밋)에서 추가됨.

### 수정 (`next.config.ts`, `app/admin/references/page.tsx`)
- **COOP/COEP `headers()` 블록 제거** — 단일 스레드 코어에는 불필요하며 로딩을 막는 주범. (핵심 수정)
- FFmpeg asset fetch 타임아웃 30초→60초 (`FFMPEG_ASSET_TIMEOUT_MS`) — 느린 네트워크에서 30MB wasm 수신 여유.

### 검증/한계
- `npm run lint` 통과. 단, 브라우저 런타임 검증은 이 환경에서 불가 → **사용자 macOS에서 dev/build 후 cut 재시도 필요**. service worker가 이전 헤더/청크를 캐시했을 수 있으니 **하드 리로드 또는 SW unregister 후** 테스트 권장.
- **커밋 완료**: `26df3e5 fix: resolve reference cut-clip FFmpeg load timeout` (로컬). 샌드박스에 GitHub 인증이 없어 **push는 맥에서 `git push origin main`** 필요 → push 시 Vercel 자동 배포. 배포 후 SW 캐시 때문에 하드 리로드/Service Worker unregister 후 cut 재확인 권장.
- 여전히 실패하면 다음 durable 픽스 권장(미적용, 논의 필요): **ffmpeg 코어 self-host** — `@ffmpeg/core@0.12.9`를 의존성에 추가하고 `dist/esm`의 `ffmpeg-core.js`/`.wasm`을 `public/ffmpeg/`로 복사해 동일 출처에서 로드(unpkg 의존 제거). 단, Serwist precache에서 해당 30MB 파일 제외 설정 필요.

---

## 2026-06-14 · Codex

### 이전 Codex 채팅 흡수 및 경로 호환 처리
- 이전 경로 `/Users/sun/Documents/shooting-like` 에 묶인 shooting-like 관련 Codex 스레드들을 확인하고 핵심 내용을 `.planning/IMPORTED_THREADS.md` 로 정리.
- `.planning/STATE.md`, `.planning/phases/6/PLAN.md`, `.planning/phases/6/STATE.md` 를 현재 이력에 맞게 갱신.
- `포장 완료 체크박스` 스레드는 다른 프로젝트 주제였고 변경 없음으로 확인되어 현재 프로젝트 계획에는 제외.
- 이전 스레드가 계속 실행될 때 파일 경로가 깨지지 않도록 `/Users/sun/Documents/shooting-like -> /Users/sun/shooting-like` symlink 생성.
- Phase 6 우선순위를 일반 사용자 수동 입력보다 레퍼런스 DB 운영 고도화, 세그먼트 컷 워크플로우 검증, 조건별 calibration set 쪽으로 정리.

## 2026-06-14 · Codex

### 이전 프로젝트 채팅 이관 방식 확인
- Codex 최근 스레드 목록에서 이전 경로 `/Users/sun/Documents/shooting-like` 에 묶인 shooting-like 채팅들이 확인됨.
- 예: "클로드용 상황 정리", "컷 클립 버튼 오류 수정", "레퍼런스 DB 기능", "모바일 동영상 업로드 수정", "앱 성능과 공 인식 점검" 등.
- 채팅 기록 자체는 Git 저장소 파일이 아니라 Codex 앱의 스레드 기록에 남아 있음. 현재 프로젝트로 이어받으려면 기존 스레드를 참고/요약하거나, 이전 경로를 새 경로로 연결하는 symlink 방식이 실용적임.

## 2026-06-14 · Codex

### 프로젝트 경로 이전 상태 확인
- 현재 작업 디렉터리와 Git 최상위 경로가 `/Users/sun/shooting-like` 로 정상 인식됨.
- `package.json`, `package-lock.json`, `next.config.ts`, `tsconfig.json` 확인.
- 예전 `Documents`/iCloud 계열 절대경로 참조는 소스/설정 범위에서 발견되지 않음(`node_modules`, `.next`, lockfile 제외).
- `npm run lint` 통과.
- 참고: 이전 WORKLOG 권고대로 iCloud 동기화 폴더 밖으로 이동한 상태라 `.next` 충돌 사본 문제는 줄어들 것으로 예상. 기존 `.next` 캐시는 필요 시 삭제 후 재생성 권장.

## 2026-06-14 · Claude

### 1. 레퍼런스 cut 클립 버그 수정 (핵심)
- **파일**: `app/admin/references/page.tsx` (`cutBatchClips`)
- **문제**: cut 명령이 `-ss`(input seek) + `-c copy` 로 무조건 `.mp4` 에 remux 했음.
  - 입력 허용 형식은 `mp4/m4v/mov/webm/avi/mkv` 인데, webm(VP9/Opus)·mkv·avi 코덱은 mp4 로 스트림 복사가 안 되거나 깨진 파일이 생성됨.
  - `-c copy` 는 키프레임에서만 자를 수 있어 시작 지점이 어긋나거나 클립 앞부분이 손상됨.
- **수정**: 프레임 정확 재인코딩으로 변경 — `-c:v libx264 -preset veryfast -crf 23 -pix_fmt yuv420p -c:a aac -b:a 128k -movflags +faststart`.
  - 입력 코덱과 무관하게 어디서나 재생되는 H.264/AAC mp4 를 생성, 시작 지점이 프레임 단위로 정확함.
- **트레이드오프**: 단일 스레드 wasm 재인코딩이라 copy 보다 느림(짧은 클립 기준 클립당 수 초~수십 초). 어드민용 저빈도 도구라 정확도 우선이 타당. 진행률 UI는 클립별로 표시됨.
- **확인 필요(코덱스/사용자)**: 실제 증상이 "클립이 안 만들어짐/에러"였는지, "만들어지지만 깨짐/시작 어긋남"이었는지에 따라 추가 조정 가능. 후자라면 이번 수정으로 해결됨.

### 2. `.planning` 문서 상태 정리
- `phases/1~5/STATE.md` 를 실제 완료 상태로 갱신(체크박스/설명).
- `phases/6/` 신규: `PLAN.md`(2차 MVP 후보 4종 + 우선순위), `STATE.md`.
- 참고: 수동 공 좌표 보정은 **레퍼런스 보정 전용**으로 유지하기로 결정. 일반 사용자 대상 수동 입력 기능은 편의성 저해로 도입하지 않음. (Phase 6 PLAN 의 "수동 공 좌표 보정 UI" 후보는 보류/철회.)

### 3. service worker 중복 산출물 삭제
- `public/sw 2.js` ~ `public/sw 6.js` 5개 삭제. 이 파일들이 `public/` 에 있어 Serwist precache 목록에 포함되던 문제 해소(다음 빌드 시 precache 매니페스트가 정상 재생성됨). 실사용 파일은 gitignore 된 `public/sw.js` 하나.

### 일반 권고 (미적용 — 논의/결정 필요)
- **동기화 폴더 충돌 사본 (근본 원인)**: 프로젝트가 `~/Documents`(iCloud 추정) 동기화 폴더에 있어 ` 2`/` 3` 접미사 충돌 사본이 계속 생성됨. 현재 `.next` 에만 177개, `public/` 의 sw 사본도 동일 원인. `.next` 의 충돌 사본은 `tsc`/빌드에서 `TS6053` 류 노이즈를 유발함.
  - 권장: 프로젝트(최소 `.next`, `node_modules`)를 iCloud 동기화에서 제외하거나 동기화되지 않는 경로로 이전. 단기 정리: `.next` 삭제 후 클린 빌드.
- **빌드 경고**: `@mediapipe/tasks-vision/vision_bundle.mjs` dynamic dependency 경고는 빌드를 깨지 않음(기존과 동일).
- **버전 메모**: `@ffmpeg/ffmpeg@0.12.15` + 코드의 `@ffmpeg/core@0.12.9`(최신 0.12.10) 조합은 0.12.x 호환 범위라 정상. 필요 시 core 를 0.12.10 으로 맞춰도 됨.

### 검증
- `npm run lint` 통과. 변경 파일(`references/page.tsx`) 타입 에러 없음.
- (참고) `tsc --noEmit` 의 `TS6053` 는 위 동기화 충돌 사본으로 인한 `.next` 잔여 캐시 노이즈이며 이번 변경과 무관.
- 전체 `npm run build` 는 macOS 호스트에서 실행 확인 권장(샌드박스는 플랫폼용 SWC 바이너리 미설치로 빌드 불가).
