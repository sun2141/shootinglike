"use client";

import { useState } from "react";
import { CloudOff } from "lucide-react";
import { METHOD_KO, METHOD_N, OK_ERR, TARGET_N, verdict, type FieldStats, type MethodStats } from "@/lib/field";
import { useFieldSync } from "@/lib/field-client";

/** 현장 스피드건 기록 화면들이 같이 쓰는 것 */

export const signed = (x: number | null) => (x === null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}%`);
export const errColor = (e: number) => (Math.abs(e) <= OK_ERR ? "text-[#39FF14]" : Math.abs(e) <= 0.12 ? "text-[#ffc53d]" : "text-red-300");

export function SyncNote() {
  const s = useFieldSync();
  if (s !== "offline") return null;
  return (
    <p className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-[13px] text-gray-300">
      <CloudOff size={15} className="shrink-0" /> 지금은 이 폰에만 저장돼 있어요. 인터넷이 되면 알아서 올려요.
    </p>
  );
}

/** 결론 한 줄 + 숫자 셋 */
export function FieldSummary({ s, target = false }: { s: FieldStats; target?: boolean }) {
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
    <div className="flex flex-col gap-3">
      <p className="font-semibold">{verdict(s)}</p>
      {s.n > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {cell((s.median! * 100).toFixed(1), "%", "보통 오차")}
          {cell(String(s.within), `/${s.n}`, "오차 7% 안")}
          {target ? cell(String(s.n), `/${TARGET_N}`, "모은 킥") : cell(String(s.failed), "개", "앱이 못 잼")}
        </div>
      )}
    </div>
  );
}

/** 같은 킥을 여러 방법으로 계산한 값 가운데 어느 것이 스피드건에 가까운지 */
export function MethodCompare({ m }: { m: MethodStats }) {
  if (!m.n) return null;
  return (
    <div className="flex flex-col gap-2 border-t border-white/10 pt-3">
      <h3 className="text-sm font-semibold">어느 계산 방법이 맞을까</h3>
      <p className="text-[13px] text-gray-300">{m.best ? `‘${METHOD_KO[m.best]}’ 쓰는 방법이 스피드건에 더 가까워요.` : m.n < METHOD_N ? `아직 ${m.n}개예요. ${METHOD_N}개는 모여야 가릴 수 있어요.` : "아직 어느 쪽이 낫다고 하기 어려워요."}</p>
      <table className="w-full text-sm">
        <thead className="text-[13px] text-gray-400">
          <tr>
            <th className="py-1 text-left font-normal">방법</th>
            <th className="py-1 text-right font-normal">평균 오차</th>
            <th className="py-1 text-right font-normal">치우침</th>
            <th className="py-1 text-right font-normal">7% 안</th>
          </tr>
        </thead>
        <tbody>
          {m.rows.map((r) => (
            <tr key={r.id} className="border-t border-white/10">
              <td className="py-1.5">{METHOD_KO[r.id]}</td>
              <td className="py-1.5 text-right font-mono">{(r.mean * 100).toFixed(1)}%</td>
              <td className="py-1.5 text-right font-mono">{signed(r.bias)}</td>
              <td className="py-1.5 text-right font-mono">
                {r.within}/{m.n}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 킥마다의 오차: 가로 = 스피드건 속도, 세로 = 앱이 얼마나 빠르게(위)·느리게(아래) 나왔나. 회색 띠 = 7% 안. 점을 누르면 그 킥 */
export function ErrorPlot({ s, label }: { s: FieldStats; label: (id: string) => string }) {
  const [sel, setSel] = useState<string | null>(null);
  if (s.n < 2) return null;
  const W = 340, H = 170, L = 38, R = 10, T = 10, B = 24;
  const gs = s.pairs.map((p) => p.gun);
  const x0 = Math.floor((Math.min(...gs) - 3) / 10) * 10, x1 = Math.ceil((Math.max(...gs) + 3) / 10) * 10;
  const m = Math.max(0.15, Math.ceil(Math.max(...s.pairs.map((p) => Math.abs(p.err))) * 10) / 10);
  const X = (v: number) => L + ((v - x0) / (x1 - x0)) * (W - L - R);
  const Y = (e: number) => T + ((m - e) / (2 * m)) * (H - T - B);
  const step = x1 - x0 > 60 ? 20 : 10;
  const p = s.pairs.find((q) => q.id === sel);
  return (
    <figure className="flex flex-col gap-1">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`킥 ${s.n}개의 오차. ${verdict(s)} 자세한 값은 아래 킥 목록에 있어요.`}>
        <rect x={L} y={Y(OK_ERR)} width={W - L - R} height={Y(-OK_ERR) - Y(OK_ERR)} fill="#fff" fillOpacity="0.07" />
        <line x1={L} x2={W - R} y1={Y(0)} y2={Y(0)} stroke="#9ca3af" strokeWidth="1" />
        {[m, 0, -m].map((e) => (
          <text key={e} x={L - 5} y={Y(e) + (e === m ? 8 : e ? 0 : 4)} textAnchor="end" fontSize="11" fill="#9ca3af">
            {e ? `${e > 0 ? "+" : "−"}${Math.round(Math.abs(e) * 100)}%` : "0"}
          </text>
        ))}
        {Array.from({ length: Math.floor((x1 - x0) / step) + 1 }, (_, i) => x0 + i * step).map((v) => (
          <text key={v} x={X(v)} y={H - 7} textAnchor={v === x1 ? "end" : "middle"} fontSize="11" fill="#9ca3af">
            {v}
            {v === x1 ? " km/h" : ""}
          </text>
        ))}
        {s.pairs.map((q) => (
          <g key={q.id} onClick={() => setSel(q.id === sel ? null : q.id)} onPointerEnter={(e) => e.pointerType === "mouse" && setSel(q.id)} className="cursor-pointer">
            <circle cx={X(q.gun)} cy={Y(q.err)} r="16" fill="transparent" />
            <circle cx={X(q.gun)} cy={Y(q.err)} r={q.id === sel ? 6.5 : 4.5} fill={q.rough ? "#0a0a0a" : "#04d9ff"} stroke={q.rough ? "#04d9ff" : "#0a0a0a"} strokeWidth="2" />
          </g>
        ))}
      </svg>
      <figcaption className="min-h-5 text-[13px] text-gray-400">
        {p ? (
          <span className="text-white">
            {label(p.id)}: 스피드건 {Math.round(p.gun)}, 앱 {Math.round(p.app)} km/h ({signed(p.err)})
          </span>
        ) : (
          `위쪽 점은 앱이 빠르게, 아래쪽은 느리게 나온 킥이에요. 띠 안이면 7% 안이에요.${s.pairs.some((q) => q.rough) ? " 빈 점은 ‘대략’이에요." : ""}`
        )}
      </figcaption>
    </figure>
  );
}
