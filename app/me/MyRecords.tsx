"use client";

/**
 * 내 기록 (/me) — 가입은 선택.
 *   비회원: 이 폰의 최고 기록 + 엄지 쪽에 카카오·네이버·구글 로그인 버튼.
 *   회원:   서버에 쌓인 최고 기록·최근 기록 + 프리킥 재기 · 로그아웃 · 탈퇴.
 * 로그인하면 폰에 있던 최고 기록을 서버로 한 번 올린다 (lib/my-records.ts).
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import Image from "next/image";
import { ChevronRight, ImageIcon, Loader2, LogOut, Trash2 } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { deleteMyRecord, forgetMember, readLocalBest, setMemberMark, syncMyRecords, type MyRecord, type RecordSummary } from "@/lib/my-records";
import { ProgressCard } from "./ProgressCard";
import { ShareRecord } from "./ShareRecord";
import { ThumbScreen, btnPrimary, btnSecondary } from "@/components/thumb/ThumbScreen";
import type { ProviderId } from "@/lib/auth";

const PROVIDER: Record<ProviderId, { label: string; cls: string; icon: React.ReactNode }> = {
  kakao: { label: "카카오로 시작하기", cls: "bg-[#FEE500] text-black/85", icon: <KakaoIcon /> },
  naver: { label: "네이버로 시작하기", cls: "bg-[#03C75A] text-white", icon: <NaverIcon /> },
  google: { label: "Google로 시작하기", cls: "bg-white text-[#1f1f1f]", icon: <GoogleIcon /> },
};

const noop = () => () => {};

export function MyRecords({ providers }: { providers: ProviderId[] }) {
  const { data: session, isPending } = authClient.useSession();
  const user = session?.user ?? null;
  const localBest = useSyncExternalStore(noop, () => readLocalBest(null)?.kmh ?? 0, () => 0);
  const loginError = useSyncExternalStore(noop, () => new URLSearchParams(window.location.search).has("error"), () => false);

  const [summary, setData] = useState<RecordSummary | null>(null);
  const data = summary?.memberId === user?.id ? summary : null;
  const [failedUser, setFailedUser] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [askDelete, setAskDelete] = useState(false);
  /** 목록에서 고른 기록과, 그 기록으로 하는 일 */
  const [picked, setPicked] = useState<{ rec: MyRecord; mode: "menu" | "delete" | "share" } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // 로그인 상태를 이 기기에 표시해 두고(측정 화면이 서버 저장 여부를 안다), 기록을 맞춘다
  useEffect(() => {
    if (isPending) return;
    setMemberMark(user?.id ?? null);
    if (!user) return;
    let alive = true;
    void syncMyRecords().then((d) => {
      if (!alive) return;
      setData(d);
      setFailedUser(d ? null : user.id);
    });
    return () => {
      alive = false;
    };
  }, [isPending, user]);

  const signIn = async (provider: ProviderId) => {
    setBusy(provider);
    setErr(null);
    const r = await authClient.signIn.social({ provider, callbackURL: "/me", errorCallbackURL: "/me?error=1" });
    if (r?.error) {
      setErr("로그인 화면을 열지 못했어요. 잠시 뒤 다시 눌러 주세요.");
      setBusy(null);
    }
  };

  const signOut = async () => {
    setBusy("out");
    await authClient.signOut();
    setMemberMark(null);
    setData(null);
    setBusy(null);
  };

  const removeRecord = async (rec: MyRecord) => {
    if (!user) return;
    setBusy("record");
    setErr(null);
    const d = await deleteMyRecord(user.id, rec);
    setBusy(null);
    setPicked(null);
    if (d) setData(d);
    else setErr("기록을 지웠는지 확인하지 못했어요. 화면을 다시 열어 확인해 주세요.");
  };

  const remove = async () => {
    if (!user) return;
    setBusy("delete");
    const r = await authClient.deleteUser();
    setBusy(null);
    setAskDelete(false);
    if (r?.error) return setErr("탈퇴하지 못했어요. 다시 로그인한 뒤 해 주세요.");
    forgetMember(user.id);
    setData(null);
    await authClient.getSession(); // 화면을 비회원 상태로
  };

  const back = { label: "홈", href: "/" } as const;

  if (isPending)
    return (
      <ThumbScreen back={back} top={<h1 className="text-[26px] font-bold leading-tight">내 기록</h1>}>
        <div className="flex flex-1 items-center justify-center text-gray-400">
          <Loader2 className="animate-spin" />
        </div>
      </ThumbScreen>
    );

  /* ── 비회원 ── */
  if (!user)
    return (
      <ThumbScreen
        back={back}
        top={
          <>
            <h1 className="text-[26px] font-bold leading-tight">내 기록</h1>
            <p className="mt-1 break-keep text-sm text-gray-400">
              가입하지 않아도 다 쓸 수 있어요.
              <br />
              로그인하면 기록이 저장돼 폰을 바꿔도 남아요.
            </p>
          </>
        }
        dock={
          providers.length ? (
            <>
              {providers.map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={!!busy}
                  onClick={() => signIn(p)}
                  className={`flex min-h-12 items-center justify-center gap-2.5 rounded-xl px-4 py-3 text-[15px] font-bold transition-transform active:scale-[0.97] disabled:opacity-60 ${PROVIDER[p].cls}`}
                >
                  {busy === p ? <Loader2 size={18} className="animate-spin" /> : PROVIDER[p].icon}
                  {PROVIDER[p].label}
                </button>
              ))}
              {providers.includes("naver") && process.env.NEXT_PUBLIC_NAVER_REVIEW === "1" && (
                <p className="text-center text-xs text-gray-300">네이버는 검수 전이라 등록자와 테스트 멤버만 이용할 수 있어요.</p>
              )}
              <p className="break-keep px-1 text-center text-xs leading-snug text-gray-400">
                별명과 프로필 사진만 받아요. 이메일·전화번호는 받지 않아요. ·{" "}
                <Link href="/privacy" className="underline">
                  개인정보 처리방침
                </Link>
              </p>
            </>
          ) : (
            <p className="rounded-2xl panel px-4 py-3 text-center text-sm text-gray-400">로그인은 준비 중이에요.</p>
          )
        }
      >
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-3">
          {(loginError || err) && (
            <p className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">{err ?? "로그인하지 못했어요. 다시 눌러 주세요."}</p>
          )}
          <BestCard label="이 폰의 최고 기록" kmh={localBest || null} empty="아직 잰 프리킥이 없어요." />
        </div>
      </ThumbScreen>
    );

  /* ── 회원 ── */
  if (picked?.mode === "share") return <ShareRecord rec={picked.rec} onClose={() => setPicked(null)} />;

  return (
    <ThumbScreen
      back={back}
      top={
        <>
          <h1 className="text-[26px] font-bold leading-tight">내 기록</h1>
          <div className="mt-1 flex items-center gap-2 text-sm text-gray-300">
            {user.image?.startsWith("https://") && (
              <Image src={user.image} alt="" width={32} height={32} unoptimized referrerPolicy="no-referrer"
                className="size-8 shrink-0 rounded-full object-cover" onError={(e) => { e.currentTarget.hidden = true; }} />
            )}
            <p className="min-w-0 break-words">{user.name}님</p>
          </div>
        </>
      }
      below={
        data && data.records.length > 0 && (
          <div className="relative min-h-24 flex-1">
          <ul aria-label="최근 기록 최대 50개" className="absolute inset-x-0 top-0 max-h-full divide-y divide-white/10 overflow-y-auto overscroll-contain panel rounded-2xl px-4">
            {data.records.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  aria-pressed={picked?.rec.id === r.id}
                  onClick={() => {
                    setAskDelete(false);
                    setPicked({ rec: r, mode: "menu" });
                  }}
                  className={`-mx-4 flex min-h-12 w-[calc(100%+2rem)] items-center gap-3 px-4 text-left text-sm ${picked?.rec.id === r.id ? "bg-white/10" : ""}`}
                >
                <span className="min-w-0 flex-1 text-gray-300">
                  {fmtDate(r.measuredAt)}
                  {r.source === "device-best" && <span className="ml-1.5 text-xs text-gray-500">가입 전 기록</span>}
                </span>
                <span className="text-[17px] font-bold tabular-nums">
                  {Math.round(r.speedKmh)} <span className="text-xs font-normal text-gray-400">km/h</span>
                </span>
                <ChevronRight size={16} className="shrink-0 text-ball" />
                </button>
              </li>
            ))}
          </ul>
          </div>
        )
      }
      dock={
        askDelete ? (
          <>
            <p className="break-keep px-1 text-sm text-gray-300">탈퇴하면 서버에 저장된 기록과 이 폰에 있는 이 계정의 최고 기록이 모두 지워지고 되돌릴 수 없어요.</p>
            <button type="button" disabled={!!busy} onClick={remove} className={`${btnSecondary} border-red-400/40 text-red-200`}>
              {busy === "delete" ? <Loader2 size={18} className="animate-spin" /> : <Trash2 size={18} />}
              네, 탈퇴할게요
            </button>
            <button type="button" onClick={() => setAskDelete(false)} className={btnPrimary}>
              취소
            </button>
          </>
        ) : picked ? (
          <>
            <p className="break-keep px-1 text-sm text-gray-300">
              {fmtDate(picked.rec.measuredAt)} · {Math.round(picked.rec.speedKmh)} km/h
              {picked.mode === "delete" && " 기록을 지울까요? 되돌릴 수 없어요."}
            </p>
            {picked.mode === "delete" ? (
              <button type="button" disabled={!!busy} onClick={() => void removeRecord(picked.rec)} className={`${btnSecondary} border-red-400/40 text-red-200`}>
                {busy === "record" ? <Loader2 size={18} className="animate-spin" /> : <Trash2 size={18} />}
                네, 지울게요
              </button>
            ) : (
              <>
                <button type="button" onClick={() => setPicked({ rec: picked.rec, mode: "share" })} className={btnPrimary}>
                  <ImageIcon size={18} /> 공유 카드 만들기
                </button>
                <button type="button" onClick={() => setPicked({ rec: picked.rec, mode: "delete" })} className={btnSecondary}>
                  <Trash2 size={18} /> 이 기록 지우기
                </button>
              </>
            )}
            <button type="button" disabled={!!busy} onClick={() => setPicked(null)} className={picked.mode === "delete" ? btnPrimary : btnSecondary}>
              취소
            </button>
          </>
        ) : (
          <>
            <Link href="/analyze/freekick" className={btnPrimary}>
              {data && !data.stats.count ? "첫 프리킥 재기" : "프리킥 재기"}
              <ChevronRight size={20} />
            </Link>
            <div className="flex gap-2 lefty:flex-row-reverse">
              <button type="button" onClick={() => setAskDelete(true)} className={`${btnSecondary} flex-1 text-xs font-medium text-gray-400`}>
                탈퇴
              </button>
              <button type="button" disabled={!!busy} onClick={signOut} className={`${btnSecondary} flex-[2]`}>
                {busy === "out" ? <Loader2 size={18} className="animate-spin" /> : <LogOut size={18} />}
                로그아웃
              </button>
            </div>
          </>
        )
      }
    >
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pb-2">
        {err && <p className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">{err}</p>}
        {data ? <ProgressCard data={data} /> : failedUser === user.id ? (
          <p role="alert" className="text-sm text-orange-200">기록을 불러오지 못했어요. 연결을 확인한 뒤 <button className="underline" onClick={() => window.location.reload()}>다시 시도</button></p>
        ) : <Loader2 aria-label="기록 불러오는 중" className="animate-spin" />}
      </div>
    </ThumbScreen>
  );
}

function BestCard({ label, kmh, empty, loading }: { label: string; kmh: number | null; empty: string; loading?: boolean }) {
  return (
    <div className="panel rounded-2xl px-5 py-5">
      <div className="text-sm text-gray-400">{label}</div>
      {loading ? (
        <Loader2 className="mt-2 animate-spin text-gray-500" />
      ) : kmh ? (
        <div className="mt-1 font-num text-7xl leading-tight">
          <span className="gold-text">{kmh}</span>
          <span className="ml-2 font-sans text-base font-normal text-gray-400">km/h</span>
        </div>
      ) : (
        <div className="mt-1 text-[17px] font-bold">{empty}</div>
      )}
    </div>
  );
}

const fmtDate = (s: string) => {
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
};

function KakaoIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      <path fill="#000" d="M12 3C6.48 3 2 6.47 2 10.75c0 2.75 1.85 5.17 4.63 6.54l-.95 3.5c-.08.3.26.54.52.37l4.17-2.76c.53.07 1.08.1 1.63.1 5.52 0 10-3.47 10-7.75S17.52 3 12 3z" />
    </svg>
  );
}

function NaverIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
      <path fill="#fff" d="M16.27 12.84 7.46 0H0v24h7.73V11.16L16.54 24H24V0h-7.73z" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
