/**
 * 공이 벽(더미)에 맞는 순간 찾기.
 *
 * 벽에 맞으면 속도와 방향이 바뀌므로 그 뒤의 점으로는 찬 속도를 잴 수 없다. 공 바로 뒤에서 찍으면 화면 궤적은 거의 꺾이지 않아
 * 궤적 오차만으로는 가릴 수 없다 (맞은 뒤까지 한 비행으로 맞춰도 오차가 3px 아래였다). 대신 벽이 넘어지거나 꺾이는 것을 본다:
 * 공이 지나간 바로 그때, 공보다 넓은 둘레의 그림이 바뀌어 그대로 남으면 맞은 것이다. 벽을 스치지 않고 넘어간 공은 둘레가 그대로다.
 *
 * 맞아도 꿈쩍 않는 벽은 찾지 못한다.
 */
import type { TrackPoint } from './track';

/** 그림을 이 크기의 칸으로 줄여서 본다 (px) */
const CELL = 4;
/** 칸의 색이 이보다 달라지면 바뀐 것 (0~255) */
const CHANGED = 25;
/** 공 반지름의 이 배수 안을 본다 */
const AROUND = 2.5;
/** 공 자체가 가린 칸은 뺀다 (반지름의 배수) */
const BALL = 1.4;
/** 바뀐 뒤 이만큼(초) 그대로여야 한다 — 지나가는 팔·다리를 뺀다 */
const STAYS = 0.3;
const STAYS_SHARE = 0.8;
/** 공이 지나간 때와 이 안에서 바뀌어야 한다 (초) */
const NEAR_T = 0.1;
/** 둘레에서 이 비율이 함께 바뀌어야 벽으로 본다. 벽에 안 맞은 영상은 찬 직후를 빼면 0.16 아래, 더미에 맞은 영상은 0.5~0.7 */
const SHARE = 0.25;
/** 바뀐 칸 가운데 그때 새로 바뀐 것의 비율. 차는 사람을 따라간 점은 둘레가 벌써 바뀌어 있다 (0.6 아래) */
const FRESH = 0.7;
/** 잇따른 점 이만큼이 같은 순간을 가리켜야 한다 — 차는 사람 다리 옆을 지나는 점은 하나둘뿐이다 */
const AGREE = 3;
const SAME_T = 0.04;
/** 찬 직후에는 차는 사람의 다리가 공 둘레에 있다: 공을 처음 잡은 때부터 이만큼(초)은 보지 않고, 맞기 전 점도 이만큼은 있어야 한다 */
const AFTER_KICK = 0.1;
const MIN_BEFORE = 4;

export class WallWatch {
  private readonly w: number;
  private readonly h: number;
  private ref: Uint8Array | null = null;
  private readonly frames: { t: number; changed: Uint8Array }[] = [];

  /** 보는 영역의 왼쪽 위와 크기 (처리 해상도 px) */
  constructor(private readonly x0: number, private readonly y0: number, private readonly width: number, height: number) {
    this.w = Math.floor(width / CELL);
    this.h = Math.floor(height / CELL);
  }

  /** 영역의 RGBA. 첫 장면(킥 전)이 기준이 된다 */
  push(t: number, d: ArrayLike<number>) {
    const { w, h } = this;
    const g = new Uint8Array(w * h * 3);
    for (let y = 0, o = 0; y < h; y++)
      for (let x = 0; x < w; x++, o += 3) {
        let r = 0, gg = 0, b = 0;
        // 칸마다 네 점이면 넉넉하다
        for (let j = 0; j < CELL; j += 2)
          for (let i = 0; i < CELL; i += 2) {
            const k = ((y * CELL + j) * this.width + x * CELL + i) * 4;
            r += d[k];
            gg += d[k + 1];
            b += d[k + 2];
          }
        g[o] = r >> 2;
        g[o + 1] = gg >> 2;
        g[o + 2] = b >> 2;
      }
    if (!this.ref) {
      this.ref = g;
      return;
    }
    const changed = new Uint8Array(w * h);
    for (let i = 0, o = 0; i < changed.length; i++, o += 3)
      if (Math.max(Math.abs(g[o] - this.ref[o]), Math.abs(g[o + 1] - this.ref[o + 1]), Math.abs(g[o + 2] - this.ref[o + 2])) > CHANGED) changed[i] = 1;
    this.frames.push({ t, changed });
  }

  /** 벽이 처음 움직인 장면의 시각과 함께 바뀐 비율. 안 맞았으면 null */
  hit(pts: TrackPoint[]): { t: number; share: number } | null {
    const { w, h, frames } = this;
    if (!pts.length || !frames.length) return null;
    const radius = (p: TrackPoint) => Math.max(CELL * 2, p.center ? p.center[2] : p.dia / 2);
    const ball = frames.map((f) => pts.reduce((a, p) => (Math.abs(p.t - f.t) < Math.abs(a.t - f.t) ? p : a)));
    const found: { t: number; share: number }[] = [];
    const from0 = pts[0].t + AFTER_KICK;
    for (const p of pts) {
      if (p.t < from0) continue;
      const R = AROUND * radius(p);
      const from = frames.findIndex((f) => f.t >= p.t - 3 * NEAR_T);
      const on: number[] = [];
      let n = 0;
      for (let y = Math.max(0, Math.floor((p.v - R - this.y0) / CELL)); y < Math.min(h, (p.v + R - this.y0) / CELL); y++)
        for (let x = Math.max(0, Math.floor((p.u - R - this.x0) / CELL)); x < Math.min(w, (p.u + R - this.x0) / CELL); x++) {
          const X = this.x0 + (x + 0.5) * CELL;
          const Y = this.y0 + (y + 0.5) * CELL;
          if (Math.hypot(X - p.u, Y - p.v) > R) continue;
          n++;
          // 이 칸이 바뀌어 그대로 남기 시작한 장면
          for (let k = from; k >= 0 && k < frames.length && frames[k].t <= p.t + NEAR_T; k++) {
            if (!frames[k].changed[y * w + x]) continue;
            let seen = 0;
            let same = 0;
            for (let q = k; q < frames.length && frames[q].t <= frames[k].t + STAYS; q++) {
              if (Math.hypot(X - ball[q].u, Y - ball[q].v) < BALL * radius(ball[q])) continue;
              seen++;
              same += frames[q].changed[y * w + x];
            }
            if (seen < 3 || same < STAYS_SHARE * seen) continue;
            on.push(frames[k].t);
            break;
          }
        }
      const fresh = on.filter((t) => Math.abs(t - p.t) <= NEAR_T + 1e-6).sort((a, b) => a - b);
      const share = n ? fresh.length / n : 0;
      // 공이 먼저 가린 칸은 조금 일찍 바뀐 것으로 보인다 → 5분의 1이 바뀐 때를 벽이 움직이기 시작한 때로
      const t = fresh[Math.floor(fresh.length / 5)];
      if (share >= SHARE && fresh.length >= FRESH * on.length && t >= from0 && pts.filter((q) => q.t < t - 1e-3).length >= MIN_BEFORE) found.push({ t, share });
    }
    const sure = found.filter((a) => found.filter((b) => Math.abs(b.t - a.t) <= SAME_T).length >= AGREE);
    return sure.sort((a, b) => b.share - a.share)[0] ?? null;
  }
}
