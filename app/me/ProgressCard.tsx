import type { RecordSummary } from "@/lib/my-records";

export function ProgressCard({ data }: { data: RecordSummary }) {
  const { best, stats, records } = data;
  const recent = records.filter(r => r.source === "measure").slice(0, 10).reverse();
  const speeds = recent.map(r => r.speedKmh);
  const avg = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length;
  const delta = speeds.length === 10 ? Number((avg(speeds.slice(5)) - avg(speeds.slice(0,5))).toFixed(1)) : null;
  const high = Math.ceil(Math.max(...speeds, 0) / 5) * 5;
  const low = Math.max(0, Math.min(high - 10, Math.floor(Math.min(...speeds) / 5) * 5));
  const points = speeds.map((speed,i) => ({
    x: 32 + i * 256 / Math.max(1, speeds.length - 1),
    y: 8 + 64 * (high - speed) / (high - low),
  }));
  const path = points.map(p => p.x + "," + p.y).join(" ");
  const date = (s: string) => new Date(s).toLocaleDateString("ko-KR",{month:"numeric",day:"numeric"});
  return (
    <section aria-label="나의 프리킥 통계" className="space-y-3">
      <div className="panel rounded-2xl px-4 py-3.5">
      <dl className="grid grid-cols-3 divide-x divide-white/10 text-xs text-gray-300 [&>div:not(:first-child)]:pl-3">
        <div><dt>최고</dt><dd className="mt-1 font-num text-[32px] leading-tight"><span className="gold-text">{best ? Math.round(best.speedKmh) : "—"}</span><Unit>km/h</Unit></dd></div>
        <div><dt>평균</dt><dd className="mt-1 font-num text-[32px] leading-tight"><span className="gold-text">{stats.average?.toFixed(1) ?? "—"}</span><Unit>km/h</Unit></dd></div>
        <div><dt>측정 횟수</dt><dd className="mt-1 font-num text-[32px] leading-tight"><span className="gold-text">{stats.count.toLocaleString("ko-KR")}</span><Unit>회</Unit></dd></div>
      </dl>
      {stats.hasImported && <p className="mt-1 text-xs text-gray-400">가입 전 기록은 최고 속도에만 포함돼요.</p>}
      </div>
      <div className="panel rounded-2xl px-4 py-3.5">
        {speeds.length < 2 ? (
          <p className="text-sm text-gray-300">{speeds.length ? "한 번 더 재면 속도 변화가 보여요." : "가입 후 두 번 측정하면 성장 그래프가 생겨요."}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-1">
              <h2 className="text-sm font-semibold">최근 {speeds.length}회 속도</h2>
              {delta !== null && <span className="text-xs text-gray-300">최근 5회 평균 · 직전 5회 대비 <b className={delta>0?"text-ok":delta<0?"text-orange-300":"text-chalk"}>{delta>0?"+":""}{delta.toFixed(1)} km/h</b></span>}
            </div>
            <svg className="mt-2 block w-full" viewBox="0 0 300 96" role="img" aria-label={"측정 순서별 속도(km/h) " + speeds.map(v=>v.toFixed(1)).join(", ")}>
              <defs><linearGradient id="speed-fill" x2="0" y2="1"><stop stopColor="var(--color-ball)" stopOpacity=".3"/><stop offset="1" stopColor="var(--color-ball)" stopOpacity="0"/></linearGradient></defs>
              {[high,(low+high)/2,low].map((v,i)=><g key={i}>
                <text x="25" y={12+i*32} textAnchor="end" fill="#a5b0a8" fontSize="10">{v}</text>
                <path d={"M32 "+(8+i*32)+"H288"} stroke="white" strokeOpacity=".16" strokeDasharray="2 3"/>
              </g>)}
              <polygon points={"32,72 "+path+" 288,72"} fill="url(#speed-fill)"/>
              <polyline points={path} fill="none" stroke="var(--color-ball)" strokeWidth="2" strokeLinejoin="round"/>
              {points.map((p,i)=><circle key={recent[i].id} cx={p.x} cy={p.y} r={i===points.length-1?4:2.8} fill="var(--color-ball)" stroke="#0c2a1e"><title>{date(recent[i].measuredAt) + " · " + speeds[i].toFixed(1) + " km/h"}</title></circle>)}
              <text x="32" y="91" fill="#a5b0a8" fontSize="10">{date(recent[0].measuredAt)}</text>
              <text x="288" y="91" textAnchor="end" fill="#e0e4dd" fontSize="10">최근 {speeds[speeds.length-1].toFixed(1)} km/h</text>
            </svg>
            {delta === null && <p className="mt-1 break-keep text-xs text-gray-300">{10 - speeds.length}번 더 재면 최근 5회와 직전 5회를 비교해요.</p>}
          </>
        )}
      </div>
    </section>
  );
}

function Unit({ children }: { children: string }) {
  return <span className="ml-1 font-sans text-xs text-gray-300">{children}</span>;
}
