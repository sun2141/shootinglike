/**
 * 고른 영상의 프레임 수(fps)를 바로 보여 준다 — 폰 기본 카메라로 찍으면 웹에서 60fps 를 강제할 수 없어서,
 * 찍은 뒤에라도 권장 사양(60fps)인지 알 수 있게. 값은 영상 파일 머리에서 읽는다 (lib/capture-info).
 */
import { AlertTriangle, CheckCircle2 } from "lucide-react";

/** 이 이상이면 권장 사양으로 본다 (60fps 영상은 보통 59.9~60) */
export const GOOD_FPS = 50;

export function FpsBadge({ fps, className = "" }: { fps: number | null | undefined; className?: string }) {
  if (!fps || !Number.isFinite(fps)) return null;
  const n = Math.round(fps);
  if (fps >= GOOD_FPS)
    return (
      <p className={`flex items-center gap-1.5 text-xs font-bold text-[var(--color-neon-green)] lefty:flex-row-reverse ${className}`}>
        <CheckCircle2 size={14} className="shrink-0" />
        {n}fps · 권장 사양이에요
      </p>
    );
  return (
    <div className={`flex items-start gap-1.5 rounded-lg bg-yellow-300/10 px-2.5 py-1.5 text-left text-xs text-yellow-100 ${className}`}>
      <AlertTriangle size={14} className="mt-0.5 shrink-0 text-yellow-300" />
      <span className="break-keep">
        <strong>{n}fps 영상이에요.</strong> 60fps 를 권장해요. 빠른 슛은 공이 끊겨 측정이 안 되거나 덜 정확할 수 있어요.
        <span className="block text-[11px] text-yellow-100/70">아이폰: 설정 › 카메라 › 비디오 녹화 · 갤럭시: 카메라 동영상 모드의 해상도·fps 메뉴</span>
      </span>
    </div>
  );
}
