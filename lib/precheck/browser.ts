"use client";

import { VideoFrameSource } from "../rearview/browser";
import { lookAt, type Look } from "./index";

/** 이보다 오래 걸리면 검사를 포기한다 — 사용자는 그동안에도 장면을 고를 수 있다 */
const LIMIT_MS = 12000;

/**
 * 화면의 <video> 와 따로 만든 영상으로 검사한다 (사용자가 장면을 고르는 동안 서로 방해하지 않게).
 * 못 열거나 오래 걸리면 null — 검사가 안 돼도 측정은 그대로 할 수 있다.
 */
export async function lookAtUrl(url: string, signal: AbortSignal): Promise<Look | null> {
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  let timer: number | undefined;
  const stop = new Promise<null>((resolve) => {
    timer = window.setTimeout(() => resolve(null), LIMIT_MS);
    signal.addEventListener("abort", () => resolve(null), { once: true });
  });
  const work = (async () => {
    await new Promise<void>((resolve, reject) => {
      v.addEventListener("loadeddata", () => resolve(), { once: true });
      v.addEventListener("error", () => reject(new Error("open")), { once: true });
      v.src = url;
      v.load();
    });
    return lookAt(new VideoFrameSource(v), Math.min(v.videoWidth, v.videoHeight));
  })().catch(() => null);
  try {
    return await Promise.race([work, stop]);
  } finally {
    window.clearTimeout(timer);
    v.removeAttribute("src");
    v.load();
  }
}
