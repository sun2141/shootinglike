"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";
import HandheldDiagram from "@/components/admin/HandheldDiagram";
import { GROUPS, ITEMS, type ItemResult } from "@/lib/handheld-tests";

/**
 * 손촬영 테스트 체크리스트 한 장짜리 화면 + A4 인쇄 (/admin/handheld/print, 공유 주소 /share/handheld).
 * 항목마다 촬영 그림 + 찍는 법 + 손으로 쓰는 칸(회차별 체크·파일 이름·메모). 인쇄 버튼 = window.print().
 * 토큰이 있으면 지금까지 자동으로 모인 개수도 작게 찍는다 (없어도 빈 양식으로 인쇄된다).
 */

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

const PRINT_CSS = `
@page { size: A4; margin: 10mm; }
@media print {
  html, body { background: #fff !important; color: #111 !important; }
  .no-print { display: none !important; }
  .sheet { padding: 0 !important; max-width: none !important; }
}
.sheet .card { break-inside: avoid; page-break-inside: avoid; }
.sheet .group-head { break-after: avoid; page-break-after: avoid; }
`;

/**
 * admin: 관리자 인쇄 화면 (토큰으로 /api/admin/handheld) · public: 공유 주소 (토큰 없이 /api/status/handheld, 개수만)
 */
export default function HandheldSheet({ mode }: { mode: "admin" | "public" }) {
  const stored = useSyncExternalStore(subscribe, readToken, () => null);
  const [results, setResults] = useState<ItemResult[] | null>(null);

  useEffect(() => {
    if (mode === "admin" && !stored) return;
    let alive = true;
    const req =
      mode === "admin"
        ? fetch("/api/admin/handheld", { headers: { "x-admin-token": stored as string }, cache: "no-store" })
        : fetch("/api/status/handheld", { cache: "no-store" });
    void req
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => alive && j && setResults(j.results))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [stored, mode]);

  const byItem = useMemo(() => new Map((results ?? []).map((r) => [r.id, r])), [results]);
  const today = new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium" }).format(new Date());

  return (
    <div className="min-h-screen bg-white text-gray-900">
      <style>{PRINT_CSS}</style>
      <div className="no-print safe-top-bar sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-white/95 px-4 py-3">
        {mode === "admin" ? (
          <Link href="/admin/handheld" className="flex items-center gap-1.5 text-sm text-gray-600">
            <ArrowLeft size={18} /> 체크리스트
          </Link>
        ) : (
          <span className="text-sm font-semibold text-gray-700">킥도사 · 손촬영 테스트</span>
        )}
        <button
          onClick={() => window.print()}
          className="flex items-center gap-1.5 rounded-full bg-gray-900 px-4 py-2 text-sm font-semibold text-white"
        >
          <Printer size={16} /> A4로 인쇄
        </button>
      </div>

      <div className="sheet mx-auto max-w-[200mm] px-4 py-5 text-[11px] leading-snug">
        <header className="mb-3 flex items-end justify-between border-b-2 border-gray-900 pb-2">
          <div>
            <h1 className="text-lg font-bold">킥도사 · 손촬영 테스트 체크리스트</h1>
            <p className="text-gray-600">항목마다 같은 조건으로 3번. 찍을 때마다 □에 체크하고 파일 이름을 적어 두세요.</p>
          </div>
          <div className="text-right text-gray-600">
            <div>날짜 ____________</div>
            <div className="mt-1">장소 ____________</div>
          </div>
        </header>

        <section className="card mb-3 rounded border border-gray-300 p-2.5">
          <b>공통 규칙</b>
          <ol className="mt-1 list-decimal pl-4 text-gray-700">
            <li>한 번에 한 조건만 바꾸기. 나머지는 기본: 공 뒤 대각선 30~45°, 5~8m, 가슴 높이, 60fps, 가로, 1배 줌, 골대 전체.</li>
            <li>폰은 차는 사람 반대쪽 뒤에. 영상 하나에 킥 하나, 킥 2초 전부터 공이 골대에 닿을 때까지.</li>
            <li>가능하면 삼각대 폰을 옆에 세워 같은 킥을 동시에 (손촬영의 정답이 됨).</li>
            <li>맥으로는 AirDrop·케이블로 옮겨 USB 영상 폴더 맨 위에 넣기 (카톡 전송은 촬영 시각이 지워짐).</li>
          </ol>
          <p className="mt-1 text-gray-500">그림: 왼쪽 = 위에서 본 배치(파란 폰 · 주황 = 차는 사람) · 가운데 = 자세와 높이 · 오른쪽 = 폰 화면.</p>
        </section>

        {GROUPS.map((g) => (
          <section key={g.id} className="mb-2">
            <h2 className="group-head mb-1.5 mt-3 border-b border-gray-400 pb-0.5 text-[13px] font-bold">
              {g.title} <span className="text-[11px] font-normal text-gray-500">{g.desc}</span>
            </h2>
            <div className="grid grid-cols-2 gap-2">
              {ITEMS.filter((i) => i.group === g.id).map((it) => {
                const r = byItem.get(it.id);
                const boxes = Math.max(it.target, 3);
                return (
                  <div key={it.id} className="card rounded border border-gray-300 p-2">
                    <div className="flex items-start justify-between gap-2">
                      <b className="text-[12px]">□ {it.title}</b>
                      <span className="shrink-0 text-[10px] text-gray-500">
                        {it.rule ? `목표 ${it.target}개` : "손으로 체크"}
                        {r && it.rule ? ` · 지금 ${r.count}개` : ""}
                        {r && !it.rule && r.manualDone ? " · 완료" : ""}
                      </span>
                    </div>
                    <HandheldDiagram d={it.diagram} theme="light" className="my-1 w-full" />
                    <p className="text-gray-800">{it.how}</p>
                    <p className="mt-0.5 text-gray-500">{it.why}</p>
                    <table className="mt-1.5 w-full border-collapse text-[10px]">
                      <tbody>
                        {Array.from({ length: boxes }, (_, n) => (
                          <tr key={n} className="border-t border-gray-200">
                            <td className="w-5 py-1 align-bottom">□</td>
                            <td className="w-5 py-1 align-bottom text-gray-500">{n + 1}</td>
                            <td className="py-1 align-bottom text-gray-400">파일 ______________ 메모 ____________________</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
        <p suppressHydrationWarning className="mt-3 text-right text-[10px] text-gray-400">인쇄 {today}</p>
      </div>
    </div>
  );
}
