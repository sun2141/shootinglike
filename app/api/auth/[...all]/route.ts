import { getAuth } from "@/lib/auth";

export const runtime = "nodejs";

// 로그인·로그아웃·콜백 (/api/auth/*). 키가 없으면 로그인만 꺼진다
async function handle(req: Request) {
  const auth = getAuth();
  if (!auth) return Response.json({ error: "login_disabled" }, { status: 503 });
  return auth.handler(req);
}

export { handle as GET, handle as POST };
