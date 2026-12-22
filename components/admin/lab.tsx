"use client";

import { useCallback, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { Item, Level, Run, Summary } from "@/lib/virtual-lab";

/** 가상 영상 실험실 화면들이 같이 쓰는 것 (토큰·불러오기·색·머리글) */

const TOKEN_KEY = "freekickAdminReferenceToken";
function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
}
function readToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

/** 토큰을 읽기 전(서버 렌더)에는 null */
export function useLabApi() {
  const token = useSyncExternalStore(subscribe, readToken, () => null);
  const call = useCallback(
    async (path: string, body?: unknown) => {
      const res = await fetch(path, {
        method: body ? "POST" : "GET",
        headers: { "Content-Type": "application/json", ...(token ? { "x-admin-token": token } : {}) },
        cache: "no-store",
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (res.status === 401) throw new Error("토큰이 맞지 않습니다. 관리자 대시보드에서 토큰을 넣어 주세요.");
      if (path.includes("/image/")) {
        if (!res.ok) throw new Error("그림을 불러오지 못했습니다.");
        return res.blob();
      }
      const j = await res.json().catch(() => null);
      if (!res.ok) throw new Error(j?.error ?? "불러오지 못했습니다.");
      return j;
    },
    [token]
  );
  return { ready: token !== null, call };
}

/** 끝난 실험의 결과는 바뀌지 않는다 — 킥을 넘겨 볼 때 서버(DB)를 다시 부르지 않게 들고 있는다 */
const cache = new Map<string, { run: Run; items: Item[] }>();
export async function loadRun(call: (p: string) => Promise<unknown>, id: string) {
  const hit = cache.get(id);
  if (hit) return hit;
  const d = (await call(`/api/admin/lab?id=${encodeURIComponent(id)}`)) as { run: Run; items: Item[] };
  if (d.run.status === "done") cache.set(id, d);
  return d;
}

export const LEVEL_TEXT: Record<Level, string> = { good: "text-[#39FF14]", mid: "text-[#ffc53d]", bad: "text-red-300" };
export const LEVEL_BG: Record<Level, string> = { good: "bg-[#39FF14]", mid: "bg-[#ffc53d]", bad: "bg-red-300" };
export const pct = (x: number | null) => (x === null ? "–" : `${(x * 100).toFixed(1)}%`);
export const day = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
};

export function LabPage({ children }: { children: React.ReactNode }) {
  return (
    <div className="safe-top min-h-screen break-keep px-4 pb-8">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-5">{children}</div>
    </div>
  );
}

export function LabHead({ href, back, title, desc }: { href: string; back: string; title: string; desc?: string }) {
  return (
    <header className="flex flex-col gap-1">
      <Link href={href} className="flex min-h-11 items-center gap-2 self-start pr-4 text-sm text-gray-400 hover:text-white">
        <ArrowLeft size={18} /> {back}
      </Link>
      <h1 className="text-2xl font-bold">{title}</h1>
      {desc && <p className="text-sm text-gray-400">{desc}</p>}
    </header>
  );
}

export function LabError({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-red-400/30 bg-red-400/10 px-3 py-2 text-sm text-red-200">{children}</p>;
}

export function Stats({ s }: { s: Summary }) {
  const cell = (v: string, unit: string, label: string) => (
    <div>
      <div className="font-mono text-2xl font-bold">
        {v}
        <span className="text-sm text-gray-400">{unit}</span>
      </div>
      <div className="mt-0.5 text-[13px] text-gray-400">{label}</div>
    </div>
  );
  return (
    <div className="grid grid-cols-3 gap-3">
      {cell(s.med === null ? "–" : (s.med * 100).toFixed(1), s.med === null ? "" : "%", "속도 오차")}
      {cell(String(s.within), `/${s.total}`, "오차 7% 안")}
      {cell(String(s.total - s.measured), "개", "측정 실패")}
    </div>
  );
}
