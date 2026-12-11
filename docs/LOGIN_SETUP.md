# 로그인(선택형 회원가입) 켜는 방법

킥도사 로그인은 **키를 넣은 것만 켜집니다.** 하나도 안 넣으면 '내 기록' 화면에 "로그인은 준비 중이에요"가 뜨고 앱은 그대로 동작해요.
아래에서 받은 값은 **Vercel → shooting-like 프로젝트 → Settings → Environment Variables** 에 Production 으로 넣습니다. (값은 채팅에 붙여 넣지 마세요.)

서비스 주소: `https://shooting-like.vercel.app`
개인정보 처리방침 주소: `https://shooting-like.vercel.app/privacy`

## 0. 공통 (한 번만)

| 이름 | 값 |
|---|---|
| `BETTER_AUTH_SECRET` | 아무도 모르는 긴 무작위 문자열. 맥 터미널에서 `openssl rand -base64 32` 결과 (Claude가 대신 넣어 드릴 수 있어요) |
| `BETTER_AUTH_URL` | `https://shooting-like.vercel.app` |
| `NEXT_PUBLIC_CONTACT_EMAIL` | (선택) 개인정보 처리방침에 보일 문의 메일 |

## 1. 카카오 (developers.kakao.com)

1. 카카오 계정으로 로그인 → 상단 **내 애플리케이션** → **애플리케이션 추가하기** (앱 이름 `킥도사`, 회사명은 개인이면 본인 이름).
2. 왼쪽 **앱 → 플랫폼 키 → REST API 키** 를 엽니다.
   - **리다이렉트 URI** 에 `https://shooting-like.vercel.app/api/auth/callback/kakao` 추가
   - **클라이언트 시크릿**: 코드 생성 → 사용함(활성화)
3. 왼쪽 **카카오 로그인** → 사용 설정 **ON**.
4. **카카오 로그인 → 동의항목**: `닉네임`, `프로필 사진` 을 '선택 동의'(또는 필수)로. 이메일은 켜지 않아도 됩니다 (비즈 앱 심사가 필요해서 받지 않게 만들었어요).
5. Vercel 에 넣기: `KAKAO_CLIENT_ID` = REST API 키, `KAKAO_CLIENT_SECRET` = 클라이언트 시크릿 코드.

## 2. 네이버 (developers.naver.com)

1. 네이버 로그인 → **Application → 애플리케이션 등록**.
2. 사용 API: **네이버 로그인**. 제공 정보: `별명`, `프로필 사진` 만 체크 (이메일·이름은 안 받아도 돼요).
3. 로그인 오픈 API 서비스 환경: **PC 웹** 과 **모바일 웹** 둘 다 추가
   - 서비스 URL: `https://shooting-like.vercel.app`
   - Callback URL: `https://shooting-like.vercel.app/api/auth/callback/naver`
4. 등록 후 나오는 **Client ID / Client Secret** → Vercel 에 `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET`.
5. 처음엔 '개발 중' 상태라 **멤버로 등록한 네이버 아이디만** 로그인돼요. 모두가 쓰려면 **검수 요청**(로고·화면 캡처·개인정보 처리방침 주소 제출)을 해야 합니다.

## 3. 구글 (console.cloud.google.com)

1. 새 프로젝트 만들기 (`kickguru`).
2. **Google 인증 플랫폼(OAuth 동의 화면)** → 시작하기: 앱 이름 `킥도사`, 사용자 유형 **외부**, 지원 메일 입력.
   - 브랜딩: 홈페이지 `https://shooting-like.vercel.app`, 개인정보처리방침 `https://shooting-like.vercel.app/privacy`
   - 대상(Audience): **프로덕션으로 게시** (테스트 상태면 등록한 테스트 사용자만 로그인 가능). 이름·프로필만 쓰므로 별도 심사는 보통 필요 없어요.
3. **클라이언트 → 클라이언트 만들기** → 유형 **웹 애플리케이션**
   - 승인된 JavaScript 원본: `https://shooting-like.vercel.app`
   - 승인된 리디렉션 URI: `https://shooting-like.vercel.app/api/auth/callback/google`
4. 나온 클라이언트 ID / 보안 비밀번호 → Vercel 에 `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.

## 4. 넣은 뒤

환경 변수는 **다시 배포해야** 적용돼요. 키를 넣었다고 알려 주시면 배포(사용자 승인 후)하고 실제 폰으로 로그인을 확인합니다.

## 인스타그램은?

인스타그램에는 일반 사용자용 '인스타그램으로 로그인' API가 없습니다. 개인 계정용 Basic Display API 는 2024-12-04 에 종료됐고, 남은 'Instagram API with Instagram Login' 은 비즈니스·크리에이터 계정이 자기 게시물·DM 을 관리하는 용도라 일반 회원가입에 쓸 수 없어요. 메타 쪽 로그인이 꼭 필요하면 **Facebook 로그인**은 붙일 수 있습니다 (Meta 개발자 등록·앱 검수 필요).
