"use client";

/**
 * 프리킥(공 뒤 대각선) 구도 그림 + 오른발/왼발 바꿔 보기.
 * 기본은 오른발잡이. 고른 값은 폰에 기억한다 (localStorage "fk-foot").
 * 주의: 화면 아래 '오른엄지/왼엄지' 는 한손 조작용 손 설정이고, 이건 차는 사람의 발이다.
 */
import { useSyncExternalStore } from "react";
import { ShotDiagram, type KickFoot } from "@/components/ShootingGuide";

const FOOT_KEY = "fk-foot";
const listeners = new Set<() => void>();
/** 저장이 막힌 브라우저(사생활 보호 모드 등)에서도 화면에선 바뀌게 */
let memo: KickFoot | null = null;

function readFoot(): KickFoot {
  if (memo) return memo;
  try {
    return localStorage.getItem(FOOT_KEY) === "left" ? "left" : "right";
  } catch {
    return "right";
  }
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function pick(f: KickFoot) {
  memo = f;
  try {
    localStorage.setItem(FOOT_KEY, f);
  } catch {}
  listeners.forEach((fn) => fn());
}

export function RearGuideDiagram({ className = "" }: { className?: string }) {
  const foot = useSyncExternalStore(subscribe, readFoot, () => "right" as KickFoot);
  return (
    <div className={`flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 ${className}`}>
      <div className="flex w-full items-center justify-between gap-2">
        <p className="min-w-0 break-keep text-[11px] leading-snug text-gray-400">
          <span className="font-bold text-[#FFB020]">차는 사람</span> 반대쪽 뒤에 폰을 두세요
        </p>
        <div className="grid shrink-0 grid-cols-2 gap-0.5 rounded-full border border-white/15 bg-white/5 p-0.5" role="tablist" aria-label="차는 발">
          {(["right", "left"] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={foot === f}
              onClick={() => pick(f)}
              className={`min-h-8 rounded-full px-2.5 text-xs ${foot === f ? "bg-white font-bold text-black" : "text-gray-300"}`}
            >
              {f === "right" ? "오른발" : "왼발"}
            </button>
          ))}
        </div>
      </div>
      <ShotDiagram kind="rear" foot={foot} className="h-full max-h-[200px] min-h-0 w-full" />
    </div>
  );
}
