"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Play, RotateCcw } from "lucide-react";

/** 킥 앞뒤 짧은 영상: start + i*step = i 번째 장면의 원본 프레임 번호, fps = 짧은 영상의 초당 장면 수 */
export type Clip = { imageId: string; start: number; step: number; count: number; fps: number; part?: boolean };

const RATES = [
  { v: 1, label: "1배" },
  { v: 0.5, label: "½배" },
  { v: 0.25, label: "¼배" },
];
/** 킥 몇 초 전부터 보여 줄지 */
const LEAD_S = 0.8;

/** 짧은 영상 안에서 재생을 시작할 시각(초). 킥 순간(tKick, 원본 영상의 초)을 모르면 처음부터 */
function startAt(clip: Clip, tKick: number | null) {
  if (tKick === null) return 0;
  const t = tKick - clip.start / (clip.fps * clip.step) - LEAD_S;
  return t > 0 && t < clip.count / clip.fps ? t : 0;
}

/**
 * 카드 위쪽: 궤적 그림 ↔ 킥 영상. 영상은 눌렀을 때만 받는다 (휴대폰 데이터·DB 읽기 절약).
 */
export default function KickMedia({
  alt,
  image,
  hasImage,
  clip,
  clipUrl,
  tKick,
  onNeedClip,
}: {
  alt: string;
  image: string | null;
  /** 보여 줄 그림이 있는지 (프리킥을 못 찾은 영상은 없다) */
  hasImage: boolean;
  clip: Clip | null;
  clipUrl: string | null;
  tKick: number | null;
  /** 영상을 받아 온다. 못 받으면 false */
  onNeedClip: (id: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [rate, setRate] = useState(0.5);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.playbackRate = rate;
  }, [rate, open, clipUrl]);

  const show = async () => {
    if (!clip) return;
    setOpen(true);
    setFailed(false);
    if (!clipUrl && !(await onNeedClip(clip.imageId))) setFailed(true);
  };
  const replay = () => {
    const v = ref.current;
    if (!v || !clip) return;
    v.currentTime = startAt(clip, tKick);
    void v.play().catch(() => {});
  };

  return (
    <div>
      {open && clip ? (
        <div className="flex min-h-48 items-center justify-center bg-black">
          {clipUrl && !failed ? (
            <video
              ref={ref}
              src={clipUrl}
              aria-label={`${alt} 영상`}
              controls
              muted
              playsInline
              preload="auto"
              onLoadedMetadata={(e) => {
                e.currentTarget.playbackRate = rate;
                replay();
              }}
              onError={() => setFailed(true)}
              className="max-h-[70vh] w-full object-contain"
            />
          ) : failed ? (
            <button type="button" onClick={() => void show()} className="flex items-center gap-2 rounded-lg border border-white/20 px-4 py-3 text-sm">
              <RotateCcw size={16} /> 영상을 열지 못했습니다. 다시 받기
            </button>
          ) : (
            <Loader2 className="animate-spin text-gray-600" />
          )}
        </div>
      ) : (
        <div className="relative flex aspect-video items-center justify-center bg-black">
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={image} alt={alt} className="h-full w-full object-contain" />
          ) : hasImage ? (
            <Loader2 className="animate-spin text-gray-600" />
          ) : null}
          {clip ? (
            <button
              type="button"
              onClick={() => void show()}
              className="absolute bottom-2 right-2 flex h-11 items-center gap-1.5 rounded-full bg-[var(--color-neon-green)] px-4 text-sm font-bold text-black shadow-lg shadow-black/60"
            >
              <Play size={16} fill="currentColor" /> 영상 보기
            </button>
          ) : (
            <span className="absolute bottom-2 right-2 rounded-full bg-black/70 px-3 py-1.5 text-xs text-gray-300">영상 아직 없음</span>
          )}
        </div>
      )}
      {open && clip && (
        <div className="flex flex-wrap items-center gap-1.5 bg-white/5 px-3 py-2 text-xs">
          {RATES.map((r) => (
            <button
              key={r.v}
              type="button"
              aria-pressed={rate === r.v}
              onClick={() => setRate(r.v)}
              className={`h-10 rounded-lg border px-2.5 ${rate === r.v ? "border-[var(--color-neon-green)] text-[var(--color-neon-green)]" : "border-white/15 text-gray-300"}`}
            >
              {r.label}
            </button>
          ))}
          <button type="button" onClick={replay} disabled={!clipUrl || failed} className="flex h-10 items-center gap-1 rounded-lg border border-white/15 px-2.5 text-gray-300 disabled:opacity-40">
            <RotateCcw size={13} /> {tKick === null ? "처음부터" : "킥부터"}
          </button>
          <button type="button" onClick={() => setOpen(false)} className="ml-auto h-10 rounded-lg border border-white/15 px-2.5 text-gray-300">
            {hasImage ? "그림" : "닫기"}
          </button>
        </div>
      )}
    </div>
  );
}
