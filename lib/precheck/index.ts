/**
 * 영상 미리 검사 — 고르자마자 몇 장면만 보고, 측정에 가장 걸림돌이 되는 것 하나만 알려 준다.
 * 막지는 않는다: 그대로 진행할 수 있고, 여기서 놓친 문제는 측정 결과의 이유가 말해 준다.
 * (lib/rearview 밖에 둔 까닭: 그 폴더의 지문이 바뀌면 Mac 실험실이 처음부터 다시 잰다. 이것은 측정 값을 바꾸지 않는다)
 */
import { estimateShiftSub, THUMB_W, type FrameSource } from "../rearview/analyze";
import { detectGoal } from "../rearview/goal-detect";
import { goalTapsOk } from "../rearview/goal-taps";
import type { GrayImage } from "../rearview/track";

export type Look = {
  duration: number;
  /** 처리 전 원본의 짧은 변 (px) */
  short: number;
  /** 화면 평균 밝기 0~255 */
  luma: number;
  /** 밝기가 고르게 0 에 가까움 = 아직 그림이 안 나온 것(아이폰) → 밝기·골대를 말하지 않는다 */
  blank: boolean;
  /** 이웃 장면 사이 화면이 가장 많이 밀린 양 (화면 너비 대비) */
  pan: number;
  /** 처음 장면에서 가장 멀리 간 양 (화면 너비 대비) */
  drift: number;
  goal: boolean;
};
/** 파일 머리에서 읽은 것 (lib/capture-info) */
export type FileFacts = { fps: number | null; focal35mm: number | null; reencoded: boolean };

/** 장면 간격(초)과 장 수 */
const GAP = 0.4;
const MAX_LOOKS = 12;

const mean = (g: GrayImage) => {
  let s = 0;
  for (let i = 0; i < g.data.length; i += 7) s += g.data[i];
  return s / Math.ceil(g.data.length / 7);
};

export async function lookAt(src: FrameSource, short: number): Promise<Look> {
  const end = Math.max(0, src.duration - 0.1);
  const n = Math.max(2, Math.min(MAX_LOOKS, Math.floor(end / GAP) + 1));
  const at = Array.from({ length: n }, (_, i) => Math.min(end, 0.1 + i * GAP));
  const out: Look = { duration: src.duration, short, luma: 0, blank: false, pan: 0, drift: 0, goal: false };
  let first: GrayImage | null = null;
  let prev: GrayImage | null = null;
  let guess: [number, number] = [0, 0];
  let sum: [number, number] = [0, 0];
  for (const [i, t] of at.entries()) {
    let rgba: Uint8ClampedArray | null = null;
    let g: GrayImage | null = null;
    await src.scan(t, t, "full", (f) => {
      g = f.thumb();
      // 골대는 첫 장면에서 보고, 못 찾으면 가운데쯤에서 한 번 더
      if (i === 0 || (!out.goal && i === n >> 1)) rgba = new Uint8ClampedArray(f.region(0, 0, src.width, src.height));
      return false;
    });
    const cur = g as GrayImage | null;
    if (!cur) continue;
    if (rgba) {
      const d = detectGoal(rgba, src.width, src.height);
      out.goal = !!d && goalTapsOk(d.pts, d.modes);
    }
    if (!first) {
      first = cur;
      out.luma = mean(cur);
      out.blank = out.luma < 4;
    }
    if (prev) {
      const m = estimateShiftSub(prev, cur, guess, null);
      guess = m;
      sum = [sum[0] + m[0], sum[1] + m[1]];
      out.pan = Math.max(out.pan, Math.hypot(...m) / THUMB_W);
      out.drift = Math.max(out.drift, Math.hypot(...sum) / THUMB_W);
    }
    prev = cur;
  }
  return out;
}

export type Advice = {
  /** bad: 이대로면 못 재거나 많이 틀릴 수 있다 · tip: 잴 수 있지만 고치면 더 정확하다 · ok */
  level: "bad" | "tip" | "ok";
  id: "pan" | "short" | "goal" | "wide" | "lowres" | "dark" | "fps" | "ok";
  title: string;
  fix: string;
};

/**
 * 기준은 실제 영상 11개와 가상 '대충 찍기' 30개에서 잰 값으로 정했다.
 * 밝기: 낮 105~140, 저녁 52~64. 화면이 움직인 양: 삼각대 0.03% 아래, 손에 든 폰 0.4~3.6%(측정됨), 공을 따라 돌린 영상 17%.
 */
const DARK = 80;
const PAN = 0.08;
const SHORT_SIDE = 600;
const MIN_SECONDS = 1.5;
const GOOD_FPS = 50;

/** 걸림돌이 큰 순서로 보고 처음 걸리는 것 하나만 */
export function adviceOf(k: Look, f: FileFacts | null): Advice {
  if (k.duration > 0 && k.duration < MIN_SECONDS)
    return { level: "bad", id: "short", title: "영상이 너무 짧아요", fix: "차기 2초 전부터 공이 골대에 닿을 때까지 찍어 주세요." };
  if (!k.blank && k.drift > PAN) return { level: "bad", id: "pan", title: "찍는 동안 폰이 많이 움직였어요", fix: "공을 따라 돌리지 말고, 폰을 세워 둔 채로 찍어 주세요." };
  if (f?.focal35mm && f.focal35mm < 20) return { level: "tip", id: "wide", title: "0.5배로 찍은 영상이에요", fix: "다음에는 1배로 찍으면 더 정확해요." };
  if (!k.blank && k.luma < DARK) return { level: "tip", id: "dark", title: "영상이 어두워요", fix: "공을 못 찾으면, 폰을 공에 3~5m로 가까이 두고 다시 찍어 주세요." };
  if (!k.blank && !k.goal) return { level: "tip", id: "goal", title: "골대가 잘 안 보여요", fix: "골대가 안 보이면 다음 화면에서 ‘골대 없이’를 누르세요." };
  if (k.short < SHORT_SIDE) return { level: "tip", id: "lowres", title: "화질이 낮은 영상이에요", fix: "메신저로 받은 영상이면 찍은 폰에서 원본으로 재 주세요." };
  if (f?.fps && f.fps < GOOD_FPS) return { level: "tip", id: "fps", title: `${Math.round(f.fps)}fps 영상이에요`, fix: "다음에는 카메라 설정에서 60fps로 바꿔 찍으면 더 정확해요." };
  return { level: "ok", id: "ok", title: "측정하기 좋은 영상이에요", fix: "공이 멈춰 있는 장면이면 그대로 넘어가세요." };
}
