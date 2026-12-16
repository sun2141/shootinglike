/**
 * 브라우저 프레임 공급 — <video> 를 재생하며 requestVideoFrameCallback 으로 프레임마다
 * '그 프레임의 실제 영상 시각'(mediaTime)과 필요한 부분만 캔버스로 읽는다.
 * 영상은 서버로 보내지 않는다. 모든 계산은 이 기기에서 끝난다.
 */
import { THUMB_W, type FrameAccess, type FrameSource, type ScanStats } from './analyze';
import type { GrayImage } from './track';

interface RVFCMeta {
  mediaTime: number;
}
type RVFCVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, md: RVFCMeta) => void) => number;
  cancelVideoFrameCallback?: (h: number) => void;
};

/** 처리 해상도: 긴 변 1920 이하 */
export function processingSize(video: HTMLVideoElement): { width: number; height: number; scale: number } {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const scale = Math.min(1, 1920 / Math.max(vw, vh));
  return { width: Math.round(vw * scale), height: Math.round(vh * scale), scale };
}

/** 탐색 뒤 프레임 콜백이 연달아 안 온 횟수 — 두 번 넘게 안 오면 그 영상에선 더 기다리지 않는다 (느려지지 않게) */
const rvfcMisses = new WeakMap<HTMLVideoElement, number>();

/**
 * 탐색하고, 새 그림이 실제로 화면(디코더)에 올라온 뒤에 끝난다.
 * 안드로이드 크롬·웹뷰(카카오톡 등)와 데스크톱 크롬은 'seeked' 가 먼저 오고 그림은 한 박자 늦게 바뀌는 일이 있어
 * 바로 그리면 앞 장면이 그려진다. 그래서 requestVideoFrameCallback 이 그 프레임을 알려 줄 때까지 기다린다
 * (안 오는 브라우저를 위해 짧게만 기다린다). 돌려주는 값: 그 프레임의 영상 시각 (모르면 null)
 */
export function seekFrame(video: HTMLVideoElement, t: number, waitMs = 250): Promise<number | null> {
  const v = video as RVFCVideo;
  if ((rvfcMisses.get(video) ?? 0) >= 2) waitMs = 0;
  return new Promise((resolve) => {
    let seeked = false;
    let frameT: number | null = null;
    let gotFrame = typeof v.requestVideoFrameCallback !== 'function';
    let timer: ReturnType<typeof setTimeout> | null = null;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.removeEventListener('seeked', onSeeked);
      if (timer) clearTimeout(timer);
      if (typeof v.requestVideoFrameCallback === 'function') rvfcMisses.set(video, frameT === null ? (rvfcMisses.get(video) ?? 0) + 1 : 0);
      resolve(frameT);
    };
    const onSeeked = () => {
      seeked = true;
      if (gotFrame) finish();
      else if (waitMs <= 0) finish();
      else timer = setTimeout(finish, waitMs);
    };
    if (!gotFrame) {
      v.requestVideoFrameCallback!((_now, md) => {
        gotFrame = true;
        frameT = md.mediaTime;
        if (seeked) finish();
      });
    }
    video.addEventListener('seeked', onSeeked);
    // 'seeked' 가 끝내 안 오는 일에 대비 (같은 시각으로 탐색 등)
    setTimeout(finish, 4000);
    video.currentTime = Math.max(0, Math.min(t, (video.duration || t) - 0.001));
  });
}

async function seek(video: HTMLVideoElement, t: number): Promise<void> {
  await seekFrame(video, t);
}

export class VideoFrameSource implements FrameSource {
  readonly width: number;
  readonly height: number;
  readonly duration: number;
  private readonly scale: number;
  private readonly region: CanvasRenderingContext2D;
  private readonly thumbCtx: CanvasRenderingContext2D;
  private readonly thumbH: number;
  /**
   * 폰(아이폰·안드로이드): 재생하며 읽으면 그림이 시각보다 늦게 와(같은 그림이 여러 시각에 붙는다) 공이 꼭대기에서
   * 멈춘 것처럼 잡히고 궤적이 낮아진다 → 같은 영상인데 갤럭시가 아이폰보다 15% 낮게 나왔다 (2026-12-16).
   * 공 추적(full·slow)은 한 장씩 탐색해 읽는다. 시험용: localStorage fk-seek=1(항상 탐색) / 0(항상 재생)
   */
  private readonly seekOnly: boolean;
  /** 마지막 읽기 방식 (진단용) */
  lastMode: 'seek' | 'play' | null = null;

  constructor(private readonly video: HTMLVideoElement) {
    const p = processingSize(video);
    this.width = p.width;
    this.height = p.height;
    this.scale = p.scale;
    this.duration = Number.isFinite(video.duration) ? video.duration : 0;
    const c1 = document.createElement('canvas');
    this.region = c1.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
    const c2 = document.createElement('canvas');
    c2.width = THUMB_W;
    this.thumbH = Math.round((THUMB_W * this.height) / this.width);
    c2.height = this.thumbH;
    this.thumbCtx = c2.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    const ios = !!nav && (/iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1));
    const android = !!nav && /Android/i.test(nav.userAgent);
    let force: string | null = null;
    try {
      force = localStorage.getItem('fk-seek');
    } catch {}
    this.seekOnly = force === '1' ? true : force === '0' ? false : ios || android;
  }

  /** 한 장씩 탐색하며 읽기. 같은 그림이 다시 나오면(영상 프레임보다 촘촘히 탐색) 건너뛰고, 처음 보인 시각을 쓴다 */
  private async seekScan(t0: number, t1: number, step: number, cb: (f: FrameAccess) => void | boolean, onProgress?: (p: number) => void): Promise<ScanStats> {
    const v = this.video;
    const tw = THUMB_W;
    const th = this.thumbH;
    let prev: Uint8ClampedArray | null = null;
    let prevMt: number | null = null;
    let n = 0;
    for (let i = 0; ; i++) {
      const t = t0 + i * step;
      if (t > t1 + 1e-6) break;
      const mt = await seekFrame(v, t + 0.002);
      // 그 프레임의 실제 시각(requestVideoFrameCallback)을 알면 그걸 쓴다 — 기기마다 탐색이 앞뒤 프레임에 떨어져도 같은 값
      const known = mt !== null && Math.abs(mt - t) < 0.1;
      if (known && prevMt !== null && Math.abs(mt - prevMt) < 1e-4) continue;
      this.thumbCtx.drawImage(v, 0, 0, tw, th);
      const d = this.thumbCtx.getImageData(0, 0, tw, th).data;
      if (prev) {
        let same = true;
        for (let k = 0; k < d.length; k += 4) {
          if (Math.abs(d[k] - prev[k]) > 2 || Math.abs(d[k + 1] - prev[k + 1]) > 2) {
            same = false;
            break;
          }
        }
        if (same) continue;
      }
      prev = d;
      if (known) prevMt = mt;
      n++;
      if (cb(this.access(known ? mt : t)) === false) break;
      onProgress?.(Math.min(1, (t - t0) / Math.max(1e-3, t1 - t0)));
    }
    return { frames: n, dropped: 0 };
  }

  private access(t: number, image?: CanvasImageSource): FrameAccess {
    const v = image ?? this.video;
    const sc = this.scale;
    let thumb: GrayImage | null = null;
    const regionCtx = this.region;
    const thumbCtx = this.thumbCtx;
    const tw = THUMB_W;
    const th = this.thumbH;
    return {
      t,
      region(x, y, w, h) {
        const cv = regionCtx.canvas;
        if (cv.width !== w || cv.height !== h) {
          cv.width = w;
          cv.height = h;
        } else regionCtx.clearRect(0, 0, w, h);
        // 처리 좌표 → 영상 원본 좌표
        regionCtx.drawImage(v, x / sc, y / sc, w / sc, h / sc, 0, 0, w, h);
        return regionCtx.getImageData(0, 0, w, h).data;
      },
      thumb() {
        if (thumb) return thumb;
        thumbCtx.drawImage(v, 0, 0, tw, th);
        const d = thumbCtx.getImageData(0, 0, tw, th).data;
        const g = new Float32Array(tw * th);
        for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
        thumb = { data: g, width: tw, height: th };
        return thumb;
      },
    };
  }

  async scan(
    t0: number,
    t1: number,
    quality: 'fast' | 'full' | 'slow' | 'exact',
    cb: (f: FrameAccess) => void | boolean,
    onProgress?: (p: number) => void,
  ): Promise<ScanStats> {
    const v = this.video as RVFCVideo;
    v.pause();
    await seek(v, t0);
    // 한 장면만
    if (t1 - t0 < 0.02 || typeof v.requestVideoFrameCallback !== 'function') {
      if (t1 - t0 < 0.02) {
        cb(this.access(v.currentTime));
        return { frames: 1, dropped: 0 };
      }
      // requestVideoFrameCallback 이 없는 오래된 브라우저: 30fps 로 가정해 한 장씩 탐색 (느리다)
      let n = 0;
      for (let t = t0; t <= t1; t += 1 / 30) {
        await seek(v, t);
        n++;
        if (cb(this.access(t)) === false) break;
        onProgress?.((t - t0) / Math.max(1e-3, t1 - t0));
      }
      return { frames: n, dropped: 0 };
    }
    if (quality === 'exact' || (this.seekOnly && quality !== 'fast')) {
      this.lastMode = 'seek';
      return this.seekScan(t0, t1, 1 / 60, cb, onProgress);
    }
    this.lastMode = 'play';
    const rate = quality === 'fast' ? 2 : quality === 'full' ? 0.5 : 0.25;
    const times: number[] = [];
    await new Promise<void>((resolve, reject) => {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        v.pause();
        v.removeEventListener('ended', finish);
        resolve();
      };
      const onFrame = (_now: number, md: RVFCMeta) => {
        if (finished) return;
        const t = md.mediaTime;
        // 계산하는 동안 영상을 멈춰 둔다 — 기기가 느려도 프레임을 건너뛰지 않게
        const hold = quality !== 'fast';
        if (hold) v.pause();
        let stop = false;
        // 가능하면 그 순간의 프레임을 붙잡아(VideoFrame) 그림과 시각이 어긋나지 않게 한다.
        // 콜백이 늦게 돌면 <video> 는 이미 다음 프레임을 보여줄 수 있어, 시각은 앞인데 그림은 뒤가 된다.
        let vf: VideoFrame | null = null;
        let tf = t;
        if (typeof VideoFrame !== 'undefined') {
          try {
            vf = new VideoFrame(v);
            // 붙잡은 프레임의 시각은 콜백 시각과 가까울 때만 믿는다.
            // (아이폰 사파리는 영상 요소에서 만든 VideoFrame 의 시각이 0 이나 다른 기준으로 오는 일이 있다 →
            //  그대로 쓰면 모든 프레임이 '시작 전'으로 걸러져 킥을 못 찾는다)
            const ts = vf.timestamp !== null && Number.isFinite(vf.timestamp) ? vf.timestamp / 1e6 : NaN;
            if (Math.abs(ts - t) < 0.25) tf = ts;
          } catch {
            vf = null;
          }
        }
        if (tf >= t0 - 1e-3) {
          try {
            stop = cb(this.access(tf, vf ?? undefined)) === false;
          } catch (e) {
            vf?.close();
            finished = true;
            v.pause();
            reject(e);
            return;
          }
          times.push(tf);
          onProgress?.(Math.min(1, (tf - t0) / Math.max(1e-3, t1 - t0)));
        }
        vf?.close();
        if (stop || tf >= t1) finish();
        else {
          v.requestVideoFrameCallback!(onFrame);
          if (hold) v.play().catch(reject);
        }
      };
      v.addEventListener('ended', finish);
      v.requestVideoFrameCallback!(onFrame);
      v.muted = true;
      v.playbackRate = rate;
      v.play().catch(reject);
    });
    v.playbackRate = 1;
    // 재생하며 한 장도 못 받았으면(일부 아이폰) 한 장씩 탐색으로 다시 읽는다 — 느리지만 확실하다
    if (!times.length && t1 - t0 > 0.05) {
      const step = quality === 'fast' ? 1 / 30 : 1 / 60;
      let n = 0;
      for (let t = t0; t <= t1; t += step) {
        await seek(v, t);
        n++;
        if (cb(this.access(t)) === false) break;
        onProgress?.((t - t0) / Math.max(1e-3, t1 - t0));
      }
      return { frames: n, dropped: 0 };
    }
    // 빠진 프레임 비율: 간격 중앙값의 1.5배를 넘는 틈
    let dropped = 0;
    if (times.length > 3) {
      const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
      const med = gaps[Math.floor(gaps.length / 2)];
      for (let i = 1; i < times.length; i++) {
        const g = times[i] - times[i - 1];
        if (g > 1.5 * med) dropped += Math.round(g / med) - 1;
      }
    }
    return { frames: times.length, dropped: times.length ? dropped / (times.length + dropped) : 0 };
  }
}
