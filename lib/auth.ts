import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { getPrisma } from "@/lib/prisma";

/**
 * 선택형 회원 — 구글·네이버·카카오 로그인 (Better Auth).
 *
 * - 가입은 필수가 아니다. 키가 없으면 로그인만 꺼지고 앱은 그대로 돈다.
 * - BETTER_AUTH_SECRET 이 없으면 auth 자체를 만들지 않는다 (getAuth() → null).
 * - 각 제공자는 자기 키(…_CLIENT_ID / …_CLIENT_SECRET)가 있을 때만 켠다.
 * - 개인정보는 별명·프로필 사진만 받는다. 이메일은 받지 않고, 계정 구분용으로
 *   "<제공자>-<그 제공자의 회원 번호>@members.kickguru.invalid" 를 넣는다 (메일이 가지 않는 주소).
 *   그래서 같은 사람이라도 구글·카카오로 따로 들어오면 서로 다른 계정이다.
 * - 테이블: prisma/schema.prisma 의 Member* (리더보드용 익명 User 와는 별개).
 */

export type ProviderId = "google" | "naver" | "kakao";

const env = (k: string) => process.env[k]?.trim() || undefined;

function keys(id: ProviderId) {
  const P = id.toUpperCase();
  const clientId = env(`${P}_CLIENT_ID`);
  const clientSecret = env(`${P}_CLIENT_SECRET`);
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** 켜진 로그인 수단 (화면에 버튼을 보일지 정할 때) */
export function enabledProviders(): ProviderId[] {
  if (!env("BETTER_AUTH_SECRET")) return [];
  return (["kakao", "naver", "google"] as const).filter((p) => keys(p));
}

const placeholderEmail = (p: ProviderId, id: unknown) => `${p}-${String(id)}@members.kickguru.invalid`;
const nick = (...c: unknown[]) => (c.find((x) => typeof x === "string" && x.trim()) as string | undefined)?.trim().slice(0, 40) || "킥도사 회원";

function create() {
  const secret = env("BETTER_AUTH_SECRET");
  if (!secret) return null;
  const google = keys("google");
  const naver = keys("naver");
  const kakao = keys("kakao");

  return betterAuth({
    appName: "킥도사",
    secret,
    baseURL: env("BETTER_AUTH_URL") ?? (process.env.VERCEL_ENV === "production" ? "https://shooting-like.vercel.app" : undefined),
    database: prismaAdapter(getPrisma(), { provider: "postgresql" }),
    telemetry: { enabled: false },
    user: { modelName: "member", deleteUser: { enabled: true } },
    session: {
      modelName: "memberSession",
      expiresIn: 60 * 60 * 24 * 90, // 90일 — 휴대폰에서 자주 다시 로그인하지 않게
      updateAge: 60 * 60 * 24 * 7,
      cookieCache: { enabled: true, maxAge: 5 * 60 },
      // 탈퇴할 때 다시 로그인하라고 하지 않는다 (비밀번호가 없는 소셜 계정이라 — 화면에서 두 번 확인)
      freshAge: 0,
    },
    account: {
      modelName: "memberAccount",
      encryptOAuthTokens: true,
      // 이메일을 받지 않으니 이메일로 계정을 잇지 않는다
      accountLinking: { enabled: false },
    },
    verification: { modelName: "memberVerification" },
    socialProviders: {
      ...(google && {
        google: {
          ...google,
          disableDefaultScope: true,
          scope: ["openid", "profile"],
          prompt: "select_account" as const,
          mapProfileToUser: (p: { sub: string; name?: string; given_name?: string }) => ({
            email: placeholderEmail("google", p.sub),
            emailVerified: false,
            name: nick(p.name, p.given_name),
          }),
        },
      }),
      ...(naver && {
        naver: {
          ...naver,
          disableDefaultScope: true,
          mapProfileToUser: (p: { response: { id: string; nickname?: string; name?: string } }) => ({
            email: placeholderEmail("naver", p.response.id),
            emailVerified: false,
            name: nick(p.response.nickname, p.response.name),
          }),
        },
      }),
      ...(kakao && {
        kakao: {
          ...kakao,
          // 이메일(account_email)은 카카오 비즈 앱 심사가 필요해서 받지 않는다
          disableDefaultScope: true,
          // 동의항목은 카카오 콘솔의 선택 설정을 따른다. scope 지정 시 재로그인에 추가 동의가 강제된다.
          mapProfileToUser: (p: { id: number; kakao_account?: { profile?: { nickname?: string } } }) => ({
            email: placeholderEmail("kakao", p.id),
            emailVerified: false,
            name: nick(p.kakao_account?.profile?.nickname),
          }),
        },
      }),
    },
  });
}

type Auth = NonNullable<ReturnType<typeof create>>;
const g = globalThis as unknown as { __kgAuth?: Auth | null };

export function getAuth(): Auth | null {
  if (g.__kgAuth === undefined) g.__kgAuth = create();
  return g.__kgAuth;
}

/** 로그인한 회원 (없거나 로그인이 꺼져 있으면 null) */
export async function getMember(headers: Headers) {
  const auth = getAuth();
  if (!auth) return null;
  try {
    const s = await auth.api.getSession({ headers });
    return s?.user ?? null;
  } catch {
    return null;
  }
}
