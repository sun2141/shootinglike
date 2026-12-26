"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Check, Loader2, X } from "lucide-react";
import { LabError, LabHead, LabPage, loadRun, useLabApi } from "@/components/admin/lab";
import { OK_ERR, errOf, stagesOf, stepTitle, type Item, type Run } from "@/lib/virtual-lab";

/** 실험 영상 하나: 정답과 앱이 잡은 궤적 · 값 비교 · 어디서 틀렸나 */

function Shot({ item, call, truthName }: { item: Item; call: (p: string) => Promise<unknown>; truthName: string }) {
  const [img, setImg] = useState<{ id: string; url: string } | null>(null);
  const imageId = item.imageId;
  useEffect(() => {
    if (!imageId) return;
    let url: string | null = null;
    let alive = true;
    call(`/api/admin/refauto/image/${imageId}`)
      .then((b) => {
        if (!alive) return;
        url = URL.createObjectURL(b as Blob);
        setImg({ id: imageId, url });
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [imageId, call]);

  const W = item.width ?? 1920;
  const H = item.height ?? 1080;
  const u = W / 358; // 휴대폰 화면 1px 만큼
  const pts = (p?: [number, number, number][] | null) => (p ?? []).map(([, x, y]) => `${x},${y}`).join(" ");
  const end = item.appPath?.at(-1);
  const tEnd = item.truthPath?.at(-1);
  return (
    <figure className="flex flex-col gap-2.5">
      <div className="relative overflow-hidden rounded-2xl bg-white/5" style={{ aspectRatio: `${W} / ${H}` }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- 토큰으로 받은 blob 이미지 */}
        {img && img.id === imageId && <img src={img.url} alt="" className="absolute inset-0 h-full w-full" />}
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${truthName}과 앱이 잡은 궤적`} className="absolute inset-0 h-full w-full" fill="none" strokeLinejoin="round">
          <polyline points={pts(item.truthPath)} stroke="#000" strokeOpacity={0.35} strokeWidth={5 * u} />
          <polyline points={pts(item.truthPath)} stroke="#fff" strokeWidth={3 * u} />
          <polyline points={pts(item.appPath)} stroke="#ef4444" strokeWidth={2.4 * u} strokeDasharray={`${6 * u} ${4 * u}`} />
          {tEnd && <circle cx={tEnd[1]} cy={tEnd[2]} r={3.5 * u} fill="#fff" stroke="#27272a" strokeWidth={u} />}
          {end && <circle cx={end[1]} cy={end[2]} r={3.5 * u} fill="#ef4444" stroke="#fff" strokeWidth={u} />}
        </svg>
      </div>
      <figcaption className="flex gap-5 text-[13px] text-gray-300">
        {!!item.truthPath?.length && (
          <span className="flex items-center gap-2">
            <span className="h-[3px] w-[22px] bg-white" /> {truthName}
          </span>
        )}
        <span className="flex items-center gap-2">
          <span className="w-[22px] border-t-[3px] border-dashed border-red-500" /> {item.appPath?.length ? "앱이 잡은 궤적" : "앱이 궤적을 못 잡음"}
        </span>
      </figcaption>
    </figure>
  );
}

const signed = (x: number, d: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(d)}`;

function Compare({ item, virtual }: { item: Item; virtual: boolean }) {
  const { truth: t, app: a } = item;
  const failed = errOf(item) === null;
  const rows: { name: string; t: number | null; a: number | null; d: number; rel: boolean }[] = [
    { name: "속도 (km/h)", t: t.speedKmh, a: failed ? null : a.speedKmh, d: 1, rel: true },
    { name: "골대 거리 (m)", t: t.distanceM, a: a.distanceM, d: 1, rel: true },
    { name: "띄운 각도 (°)", t: t.elevDeg, a: a.elevDeg, d: 1, rel: false },
    { name: "도착 높이 (m)", t: t.crossZ, a: a.crossZ, d: 2, rel: false },
  ];
  const num = "border-b border-white/10 py-2.5 text-right font-mono text-sm";
  return (
    <section className="glass-card px-4 pb-1 pt-4">
      <table className="w-full">
        <thead>
          <tr className="text-[13px] text-gray-400 [&>th]:pb-2 [&>th]:font-medium">
            <th scope="col" className="w-[34%] text-left">항목</th>
            <th scope="col" className="w-[22%] text-right">{virtual ? "정답" : "확정값"}</th>
            <th scope="col" className="w-[22%] text-right">앱</th>
            <th scope="col" className="w-[22%] text-right">차이</th>
          </tr>
        </thead>
        <tbody className="[&>tr:last-child>*]:border-b-0">
          {rows.map((r) => {
            const diff = r.t !== null && r.a !== null ? (r.rel ? r.a / r.t - 1 : r.a - r.t) : null;
            const bad = r.rel && diff !== null && Math.abs(diff) > OK_ERR;
            return (
              <tr key={r.name}>
                <th scope="row" className="border-b border-white/10 py-2.5 text-left text-sm font-medium">{r.name}</th>
                <td className={num}>{r.t?.toFixed(r.d) ?? "–"}</td>
                <td className={num}>{r.a?.toFixed(r.d) ?? "–"}</td>
                <td className={`${num} font-bold ${bad ? "text-red-300" : ""}`}>{diff === null ? "–" : r.rel ? `${signed(diff * 100, 1)}%` : signed(diff, r.d)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

export default function LabItem() {
  const { id, item: itemId } = useParams<{ id: string; item: string }>();
  const router = useRouter();
  const { ready, call } = useLabApi();
  const [d, setD] = useState<{ run: Run; items: Item[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    loadRun(call, id)
      .then((x) => alive && setD(x))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [ready, call, id]);

  const at = d?.items.findIndex((i) => i.id === itemId) ?? -1;
  if (!d || at < 0)
    return (
      <LabPage>
        <LabHead href={`/admin/lab/${id}`} back="조건별 결과" title="영상" />
        {error || d ? <LabError>{error ?? "없는 영상입니다."}</LabError> : <Loader2 className="mx-auto my-8 animate-spin text-gray-400" aria-label="불러오는 중" />}
      </LabPage>
    );

  const { run, items } = d;
  const item = items[at];
  const virtual = run.config.mode === "virtual";
  const same = items.filter((i) => i.cond === item.cond && i.step === item.step);
  const nth = same.indexOf(item) + 1;
  // 처음 화면에서 뒤로 가기가 킥마다 쌓이지 않게 replace
  const go = (k: number) => router.replace(`/admin/lab/${run.id}/${items[k].id}`);
  const btn = "min-h-[52px] rounded-2xl text-[15px] font-semibold disabled:opacity-30";

  return (
    <LabPage>
      <LabHead
        href={`/admin/lab/${run.id}`}
        back="조건별 결과"
        title={stepTitle(run.config.mode, item.cond, item.step)}
        desc={virtual ? `${same.length}개 중 ${nth}번째 킥${item.truth.bounced ? ", 골대 앞에서 한 번 튐" : ""}${item.mix?.length ? `. 섞은 문제: ${item.mix.join(", ")}` : ""}` : `${same.length}개 중 ${nth}번째, ${String(item.kick).replace("rf-", "")}.MP4`}
      />
      <Shot item={item} call={call} truthName={virtual ? "정답 궤적" : "원본에서 잡은 궤적"} />
      <Compare item={item} virtual={virtual} />
      <section className="glass-card px-4 pb-2 pt-3.5">
        <h2 className="mb-1 font-semibold">어디서 틀렸나</h2>
        <ul>
          {stagesOf(item).map((s) => (
            <li key={s.name} className="flex gap-2.5 py-2 text-sm">
              {s.ok ? <Check size={18} className="mt-px shrink-0 text-[#39FF14]" aria-label="괜찮음" /> : <X size={18} className="mt-px shrink-0 text-red-300" aria-label="문제" />}
              <span className="w-[4.75rem] shrink-0 font-semibold">{s.name}</span>
              <span className="min-w-0 text-gray-300">{s.text}</span>
            </li>
          ))}
        </ul>
      </section>
      <div className="grid grid-cols-2 gap-2.5">
        <button type="button" disabled={at === 0} onClick={() => go(at - 1)} className={`${btn} border-[1.5px] border-zinc-500`}>
          이전 킥
        </button>
        <button type="button" disabled={at === items.length - 1} onClick={() => go(at + 1)} className={`${btn} bg-white text-black`}>
          다음 킥
        </button>
      </div>
    </LabPage>
  );
}
