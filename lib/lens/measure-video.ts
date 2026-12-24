/** A4 영상 → 화각. 영상은 이 기기에서만 읽는다 */
import { processingSize, seekFrame } from '../rearview/browser';
import { findPaper, type Px } from './paper';
import { solveLens, type LensFit } from './solve';

export const FRAMES = 36;

export type PaperVideoResult =
  | { ok: true; fit: LensFit; frames: number }
  /** nopaper: 종이를 거의 못 찾음 · flat: 비스듬한 장면이 모자라 화각이 안 정해짐 */
  | { ok: false; why: 'nopaper' | 'flat'; frames: number };

/** 정한 정확도(1σ 2%)를 못 채우면 저장하지 않는다 */
const MAX_SIGMA = 0.02;

export async function measurePaperVideo(
  video: HTMLVideoElement,
  onFrame?: (done: number, found: number, frame: HTMLCanvasElement, corners: Px[] | null) => void,
): Promise<PaperVideoResult> {
  const { width: W, height: H } = processingSize(video);
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  const dur = Number.isFinite(video.duration) ? video.duration : 0;
  const views: Px[][] = [];
  video.pause();
  for (let i = 0; i < FRAMES; i++) {
    await seekFrame(video, dur * (0.02 + (0.96 * i) / (FRAMES - 1)));
    ctx.drawImage(video, 0, 0, W, H);
    const p = findPaper(ctx.getImageData(0, 0, W, H).data, W, H);
    if (p) views.push(p.corners);
    onFrame?.(i + 1, views.length, cv, p?.corners ?? null);
    // 화면을 그릴 틈
    await new Promise((r) => setTimeout(r, 0));
  }
  if (views.length < 8) return { ok: false, why: 'nopaper', frames: views.length };
  const fit = solveLens(views, W, H);
  if (!fit || fit.sigma / fit.ratio > MAX_SIGMA) return { ok: false, why: 'flat', frames: views.length };
  return { ok: true, fit, frames: views.length };
}
