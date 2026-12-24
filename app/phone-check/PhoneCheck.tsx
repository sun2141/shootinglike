"use client";

/**
 * 내 폰 확인 — 새 킥 촬영 없이 내 폰에서 측정이 맞는지 본다.
 *  1) A4 종이를 여러 방향에서 찍은 영상으로 이 폰의 화각을 재고 기억한다 → 그 폰으로 찍은 프리킥에 자동으로 쓴다
 *  2) 속도를 아는 샘플 킥(가상 영상)을 이 폰에서 실제 앱 계산으로 재서 정답과 견준다
 * 1) 이 끝나면 2) 는 알아서 이어진다. 영상은 서버로 보내지 않는다.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, ChevronRight, ImageIcon, Loader2 } from "lucide-react";
import { ThumbScreen, btnPrimary, btnSecondary, btnTall } from "@/components/thumb/ThumbScreen";
import { readCaptureInfo } from "@/lib/capture-info";
import { videoUrlFor } from "@/lib/ios-video";
import { FRAMES, measurePaperVideo } from "@/lib/lens/measure-video";
import { fovDeg, lensKey, loadProfiles, saveProfile, type LensProfile } from "@/lib/lens/profile";
import { SAMPLES, SAMPLE_TOL } from "@/lib/lens/samples";
import { VideoFrameSource, seekFrame } from "@/lib/rearview/browser";
import { measureClip } from "@/lib/virtual-lab/measure-clip";

type Phase = "intro" | "paper" | "sample" | "done";
interface SampleOut {
  truth: number;
  got: number | null;
}

const TIPS = [
  { title: "A4 종이 한 장", text: "어두운 바닥이나 책상에 평평하게" },
  { title: "킥 찍을 때와 같은 설정", text: "폰 카메라 1배, 같은 fps, 가로" },
  { title: "10초, 비스듬히", text: "종이를 보며 옆으로 천천히 반 바퀴" },
  { title: "네 모서리가 늘 보이게", text: "종이가 화면의 절반쯤 차게" },
];

const PROBLEM = {
  nopaper: "영상에서 A4 종이를 찾지 못했어요. 더 어두운 바닥에 놓고, 네 모서리가 모두 보이게 다시 찍어 주세요.",
  flat: "화각을 정하기에 비스듬한 장면이 모자라요. 종이를 옆에서 비스듬히 내려다보며 다시 찍어 주세요.",
  open: "이 영상을 열지 못했어요. 폰 기본 카메라로 찍은 영상을 골라 주세요.",
} as const;

/** 영상 준비: 크기를 알고 첫 장면을 그릴 수 있을 때까지 */
function openVideo(v: HTMLVideoElement, url: string): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const end = (ok: boolean) => {
      if (done) return;
      done = true;
      window.clearTimeout(wake);
      window.clearTimeout(limit);
      v.removeEventListener("loadeddata", yes);
      v.removeEventListener("error", no);
      resolve(ok);
    };
    const yes = () => end(true);
    const no = () => end(false);
    v.addEventListener("loadeddata", yes);
    v.addEventListener("error", no);
    v.src = url;
    v.load();
    // 아이폰은 재생을 한 번 건드려야 첫 장면을 올릴 때가 있다
    const wake = window.setTimeout(() => void v.play().then(() => v.pause()).catch(() => {}), 1500);
    const limit = window.setTimeout(() => end(v.readyState >= 2), 12000);
  });
}

export function PhoneCheck() {
  const [phase, setPhase] = useState<Phase>("intro");
  const [saved, setSaved] = useState<LensProfile | null>(null);
  /** 이번에 잰 화각 (샘플만 확인했으면 null) */
  const [fresh, setFresh] = useState<LensProfile | null>(null);
  const [problem, setProblem] = useState<keyof typeof PROBLEM | null>(null);
  const [p, setP] = useState(0);
  const [found, setFound] = useState(0);
  const [samples, setSamples] = useState<SampleOut[]>([]);
  const [copied, setCopied] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    // 저장소는 브라우저에만 있어 화면이 뜬 뒤 읽는다
    const t = window.setTimeout(() => setSaved(loadProfiles()[0] ?? null), 0);
    return () => {
      alive.current = false;
      window.clearTimeout(t);
    };
  }, []);

  /** 보고 있는 장면을 화면에 (종이를 찾았으면 테두리도) */
  const paint = useCallback((src: CanvasImageSource, w: number, h: number, quad: [number, number][] | null) => {
    const c = canvasRef.current;
    if (!c) return;
    const k = 720 / Math.max(w, h);
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
    const x = c.getContext("2d");
    if (!x) return;
    x.drawImage(src, 0, 0, c.width, c.height);
    if (!quad) return;
    x.strokeStyle = "#00ff87";
    x.lineWidth = 4;
    x.beginPath();
    quad.forEach(([a, b], i) => (i ? x.lineTo(a * k, b * k) : x.moveTo(a * k, b * k)));
    x.closePath();
    x.stroke();
  }, []);

  const runSamples = async () => {
    setPhase("sample");
    setSamples([]);
    const out: SampleOut[] = [];
    for (const [i, s] of SAMPLES.entries()) {
      setP(i / SAMPLES.length);
      let got: number | null = null;
      let url: string | null = null;
      try {
        const v = videoRef.current;
        const res = await fetch(s.src);
        if (!res.ok || !v) throw new Error("sample");
        url = URL.createObjectURL(await res.blob());
        if (!(await openVideo(v, url))) throw new Error("open");
        await seekFrame(v, s.tap);
        paint(v, v.videoWidth, v.videoHeight, null);
        const r = await measureClip(new VideoFrameSource(v), s, {
          focalPrior: { ratio: s.lens, sigma: 0.01 },
          onProgress: (_stage, q) => alive.current && setP((i + q) / SAMPLES.length),
        });
        got = r.speedKmh;
      } catch {
        got = null;
      } finally {
        if (url) URL.revokeObjectURL(url);
      }
      if (!alive.current) return;
      out.push({ truth: s.speedKmh, got });
      setSamples([...out]);
    }
    setPhase("done");
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    const v = videoRef.current;
    if (!f || !v) return;
    setProblem(null);
    setFresh(null);
    setFound(0);
    setP(0);
    setPhase("paper");
    const info = await readCaptureInfo(f).catch(() => null);
    let url = videoUrlFor(f);
    let ok = await openVideo(v, url);
    if (!ok) {
      URL.revokeObjectURL(url);
      url = videoUrlFor(f, true);
      ok = await openVideo(v, url);
    }
    const stop = (why: keyof typeof PROBLEM) => {
      URL.revokeObjectURL(url);
      setProblem(why);
      setPhase("intro");
    };
    if (!ok || !v.videoWidth) return stop("open");
    try {
      const r = await measurePaperVideo(v, (done, n, frame, quad) => {
        if (!alive.current) return;
        setP(done / FRAMES);
        setFound(n);
        paint(frame, frame.width, frame.height, quad);
      });
      if (!alive.current) return;
      if (!r.ok) return stop(r.why);
      const prof: LensProfile = { ...lensKey(info, v.videoWidth, v.videoHeight), ratio: r.fit.ratio, sigma: r.fit.sigma, at: Date.now() };
      saveProfile(prof);
      setSaved(prof);
      setFresh(prof);
      URL.revokeObjectURL(url);
    } catch {
      return stop("open");
    }
    await runSamples();
  };

  const pick = (cls: string, text: React.ReactNode) => (
    <label className={`${cls} cursor-pointer`}>
      {text}
      <input type="file" accept="video/*" className="hidden" onChange={(e) => void onFile(e)} />
    </label>
  );
  const good = (s: SampleOut) => s.got !== null && Math.abs(s.got / s.truth - 1) <= SAMPLE_TOL;
  const allGood = samples.length === SAMPLES.length && samples.every(good);
  const busy = phase === "paper" || phase === "sample";

  let top: React.ReactNode;
  if (phase === "intro")
    top = (
      <div className="diag-in">
        {problem && (
          <div className="mb-2 flex w-full items-start gap-2 rounded-xl border border-yellow-300/30 bg-yellow-300/10 px-3 py-2 text-left text-xs text-yellow-100">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <span className="break-keep">{PROBLEM[problem]}</span>
          </div>
        )}
        <h1 className="text-2xl font-bold">내 폰 확인</h1>
        <p className="mt-1 break-keep text-sm text-gray-400">
          {saved ? (
            <>
              <span className="text-[var(--color-neon-green)]">화각 {fovDeg(saved.ratio).toFixed(0)}°로 재 뒀어요</span>
              {saved.model ? ` (${saved.model})` : ""}. 폰이나 촬영 설정을 바꿨을 때만 다시 재면 돼요.
            </>
          ) : (
            "폰마다 화각이 달라요. A4 종이를 한 번 찍어 두면 프리킥 속도가 더 정확해져요."
          )}
        </p>
      </div>
    );
  else if (busy)
    top = (
      <div className="w-full">
        <h1 className="flex items-center gap-2 text-xl font-bold lefty:flex-row-reverse">
          <Loader2 size={18} className="animate-spin text-[var(--color-neon-green)]" />
          {phase === "paper" ? "종이로 화각을 재는 중" : "샘플 킥으로 확인하는 중"}
        </h1>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-white/10">
          <div className="h-full bg-[var(--color-neon-green)] transition-all" style={{ width: `${Math.round(p * 100)}%` }} />
        </div>
        <p className="mt-1.5 text-xs text-gray-400">
          {phase === "paper" ? `종이를 찾은 장면 ${found}개. ` : "속도를 아는 영상을 이 폰에서 재 보고 있어요. "}화면을 끄지 말고 기다려 주세요.
        </p>
      </div>
    );
  else
    top = (
      <div className="diag-in">
        <h1 className="text-2xl font-bold">{allGood ? "이 폰에서 계산이 맞아요" : "이 폰에서 차이가 나요"}</h1>
        <p className="mt-1 break-keep text-sm text-gray-400">
          {!allGood
            ? "샘플 킥의 속도가 정답과 달라요. 아래 ‘확인 결과 복사’로 알려 주시면 고칠 수 있어요."
            : fresh
              ? fresh.model
                ? "앞으로 이 폰으로 찍은 프리킥에 잰 화각을 자동으로 써요."
                : "영상에 폰 기종이 없어서 자동으로는 못 써요. 프리킥 결과의 ‘참고’에서 ‘내 폰으로 찍었어요’를 누르면 이 화각으로 다시 계산해요."
              : saved
                ? "화각은 전에 재 둔 값을 그대로 써요."
                : "A4 종이로 화각까지 재 두면 내 영상도 더 정확해져요."}
        </p>
      </div>
    );

  const report = () =>
    JSON.stringify({ v: 1, ua: navigator.userAgent, lens: saved && { ...saved, ratio: +saved.ratio.toFixed(4), sigma: +saved.sigma.toFixed(4) }, samples: samples.map((s) => [s.truth, s.got && +s.got.toFixed(1)]) });

  return (
    <ThumbScreen
      back={{ label: "프리킥 측정", href: "/analyze/freekick" }}
      top={top}
      side={
        phase === "intro" ? (
          <ul className="flex h-full min-h-0 flex-col gap-1.5">
            {TIPS.map((t, i) => (
              <li key={t.title} className="flex min-h-0 flex-1 items-center gap-2 overflow-hidden rounded-xl border border-white/10 bg-black/20 px-2.5 py-1.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center self-start rounded-full bg-white/10 text-[11px] font-bold text-white">{i + 1}</span>
                <span className="min-w-0">
                  <span className="block break-keep text-[13px] font-bold leading-tight text-white">{t.title}</span>
                  <span className="mt-0.5 block break-keep text-[11px] leading-snug text-gray-400">{t.text}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : undefined
      }
      dock={
        phase === "intro" ? (
          <>
            {pick(
              btnTall,
              <>
                <ImageIcon size={26} />
                <span className="leading-tight">
                  A4 영상
                  <br />
                  고르기
                </span>
              </>,
            )}
            <button type="button" onClick={() => void runSamples()} className={`${btnSecondary} break-keep leading-tight`}>
              종이 없이 샘플 킥만 확인
            </button>
          </>
        ) : phase === "done" ? (
          <>
            {!fresh && !saved ? (
              pick(btnPrimary, "A4 영상으로 화각 재기")
            ) : (
              <Link href="/analyze/freekick" className={`${btnPrimary} justify-between`}>
                내 프리킥 재기
                <ChevronRight size={20} />
              </Link>
            )}
            <button
              type="button"
              className={btnSecondary}
              onClick={() => {
                navigator.clipboard
                  ?.writeText(report())
                  .then(() => setCopied(true))
                  .catch(() => setCopied(false));
              }}
            >
              {copied ? "복사했어요" : "확인 결과 복사"}
            </button>
          </>
        ) : undefined
      }
    >
      {phase === "intro" && <PaperDiagram />}
      {/* 읽는 영상은 화면에 있어야 폰이 장면을 풀어 준다 — 안 보이게 작게 둔다 */}
      <video ref={videoRef} muted playsInline preload="auto" className="pointer-events-none absolute h-px w-px opacity-0" aria-hidden />
      <div className={busy ? "flex min-h-0 flex-1 items-center justify-center" : "hidden"}>
        <canvas ref={canvasRef} className="max-h-full max-w-full rounded-2xl" />
      </div>
      {phase === "done" && (
        <ul className="flex flex-col gap-2">
          {fresh && (
            <Row ok title="폰 화각" value={`${fovDeg(fresh.ratio).toFixed(0)}°`} note={`보통 폰 ${fovDeg(0.74).toFixed(0)}° · 오차 ±${((fresh.sigma / fresh.ratio) * 100).toFixed(1)}%`} />
          )}
          {samples.map((s) => (
            <Row
              key={s.truth}
              ok={good(s)}
              title={`샘플 킥 ${s.truth.toFixed(0)} km/h`}
              value={s.got === null ? "못 쟀어요" : `${s.got.toFixed(1)}`}
              note={s.got === null ? "" : `정답과 ${Math.abs((s.got / s.truth - 1) * 100).toFixed(1)}% 차이`}
            />
          ))}
        </ul>
      )}
    </ThumbScreen>
  );
}

function Row({ ok, title, value, note }: { ok: boolean; title: string; value: string; note: string }) {
  return (
    <li className="flex items-center gap-3 rounded-2xl border border-white/10 bg-black/30 px-3 py-2.5">
      {ok ? <CheckCircle2 size={20} className="shrink-0 text-[var(--color-neon-green)]" /> : <AlertTriangle size={20} className="shrink-0 text-yellow-300" />}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold">{title}</span>
        <span className="block text-[11px] text-gray-400">{note}</span>
      </span>
      <span className="text-xl font-black">{value}</span>
    </li>
  );
}

/** 바닥의 종이를 비스듬히 보며 옆으로 도는 그림 */
function PaperDiagram() {
  const phone = (x: number, y: number, r: number, o: number) => (
    <g transform={`translate(${x} ${y}) rotate(${r})`} opacity={o}>
      <rect x={-19} y={-10} width={38} height={20} rx={4} fill="#111" stroke="#fff" strokeWidth={2} />
      <circle cx={12} cy={0} r={3} fill="#00ff87" />
    </g>
  );
  return (
    <div className="diag-in flex min-h-0 flex-1 items-center justify-center">
      <svg viewBox="0 0 320 170" className="h-full max-h-[220px] w-full" role="img" aria-label="바닥에 놓은 A4 종이를 비스듬히 보며 옆으로 도는 그림">
        <ellipse cx={160} cy={122} rx={140} ry={40} fill="#fff" opacity={0.06} />
        <path d="M128 104 L200 104 L216 134 L112 134 Z" fill="#f5f5f5" />
        <text x={164} y={125} textAnchor="middle" fontSize={15} fontWeight={700} fill="#222">
          A4
        </text>
        <path d="M44 78 C70 22 250 22 276 78" fill="none" stroke="#00ff87" strokeWidth={2.5} strokeDasharray="6 6" />
        <path d="M268 66 L277 80 L262 78" fill="none" stroke="#00ff87" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
        {phone(44, 82, 28, 0.55)}
        {phone(160, 36, 0, 1)}
        {phone(278, 88, -28, 0.55)}
        <path d="M150 50 L118 102 M170 50 L208 102" stroke="#fff" strokeWidth={1.5} strokeDasharray="3 5" opacity={0.5} />
      </svg>
    </div>
  );
}
