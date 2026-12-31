/**
 * 프리킥 결과 그림 — 장면 위에 계산한 골대(분홍)·잡은 공(흰 점)·계산한 공 궤적(금색).
 * 장면 전체를 그리면 궤적이 작게 보여서, 공 ~ 골대 ~ 궤적이 들어가는 곳만 잘라 크게 그린다.
 * 같은 그림을 공유 이미지(1080×1350)에도 쓴다.
 */
import { goalObject, type GoalKind } from './camera';
import type { RearviewResult } from './analyze';

type Box = [number, number, number, number];

/** 그릴 궤적. 골대 없이 쟀으면 골라인을 모르니 공을 따라간 데까지만 */
function flightPath(res: RearviewResult) {
  const path = res.fit?.path ?? [];
  const end = res.track[res.track.length - 1]?.t;
  return res.noGoal && end !== undefined ? path.filter((s) => s.t <= end + 0.02) : path;
}

/** 결과에서 보여 줄 영역 (처리 좌표). aspect = 가로/세로 */
export function resultCrop(res: RearviewResult, goalKind: GoalKind, W: number, H: number, aspect: number): Box {
  const xs: number[] = [];
  const ys: number[] = [];
  const add = (p: [number, number]) => {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) return;
    // 화면 밖으로 크게 나간 점(카메라 뒤·아주 먼 곳)은 빼고 화면 끝으로 붙인다
    xs.push(Math.max(-0.05 * W, Math.min(1.05 * W, p[0])));
    ys.push(Math.max(-0.05 * H, Math.min(1.05 * H, p[1])));
  };
  const cam = res.calib?.cam;
  if (cam) {
    if (!res.noGoal) goalObject(goalKind).forEach((P) => add(cam.proj(P) as [number, number]));
    if (res.grade !== 'failed') flightPath(res).forEach((s) => {
      if (cam.depth(s.P) > 0.1) add(cam.proj(s.P) as [number, number]);
    });
    if (res.calib?.diag.ballPos) add(cam.proj(res.calib.diag.ballPos) as [number, number]);
  }
  res.track.forEach((p) => add([p.u, p.v]));
  if (!xs.length) return [0, 0, W, H];
  let x0 = Math.min(...xs);
  let x1 = Math.max(...xs);
  let y0 = Math.min(...ys);
  let y1 = Math.max(...ys);
  // 여백 + 너무 작게 자르지 않기 (화면의 40% 이상)
  const pad = 0.12 * Math.max(x1 - x0, y1 - y0);
  x0 -= pad;
  x1 += pad;
  y0 -= pad;
  y1 += pad;
  let w = Math.max(x1 - x0, 0.4 * W);
  let h = Math.max(y1 - y0, 0.4 * H);
  // 보여 줄 칸의 비율에 맞춘다
  if (w / h < aspect) w = h * aspect;
  else h = w / aspect;
  if (w > W) {
    w = W;
    h = Math.min(H, w / aspect);
  }
  if (h > H) {
    h = H;
    w = Math.min(W, h * aspect);
  }
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const bx = Math.max(0, Math.min(W - w, cx - w / 2));
  const by = Math.max(0, Math.min(H - h, cy - h / 2));
  return [bx, by, w, h];
}

/** dst 의 (dx,dy,dw,dh) 칸에 scene 의 crop 영역 + 골대·궤적을 그린다 */
export function drawResult(
  ctx: CanvasRenderingContext2D,
  scene: CanvasImageSource,
  res: RearviewResult,
  goalKind: GoalKind,
  crop: Box,
  dst: Box,
) {
  const [sx, sy, sw, sh] = crop;
  const [dx, dy, dw, dh] = dst;
  const k = dw / sw;
  const T = (p: [number, number] | number[]): [number, number] => [dx + (p[0] - sx) * k, dy + (p[1] - sy) * k];
  ctx.save();
  ctx.beginPath();
  ctx.rect(dx, dy, dw, dh);
  ctx.clip();
  ctx.drawImage(scene, sx, sy, sw, sh, dx, dy, dw, dh);
  // 선 굵기는 그림 크기 기준 (작은 폰 화면에서도 보이게)
  const u = Math.max(1.5, dw / 320);
  const cam = res.calib?.cam;
  if (cam) {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (!res.noGoal) {
      ctx.strokeStyle = '#ff3df5';
      ctx.lineWidth = 1.6 * u;
      ctx.beginPath();
      goalObject(goalKind).forEach((P, i) => {
        const p = T(cam.proj(P));
        if (i) ctx.lineTo(p[0], p[1]);
        else ctx.moveTo(p[0], p[1]);
      });
      ctx.closePath();
      ctx.stroke();
    }
    if (res.fit && res.grade !== 'failed') {
      // 어두운 테두리를 먼저 깔아 풀밭·하늘 어디서나 보이게
      const path = flightPath(res).filter((s) => cam.depth(s.P) > 0.1).map((s) => T(cam.proj(s.P)));
      for (const [w, c] of [
        [7 * u, 'rgba(255,211,77,0.28)'],
        [3.8 * u, 'rgba(0,0,0,0.45)'],
        [2.4 * u, '#ffd34d'],
      ] as const) {
        ctx.strokeStyle = c;
        ctx.lineWidth = w;
        ctx.beginPath();
        path.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.stroke();
      }
    }
  }
  for (const p of res.track) {
    const q = T([p.u, p.v]);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.arc(q[0], q[1], 1.5 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fffbe9';
    ctx.beginPath();
    ctx.arc(q[0], q[1], 1 * u, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export interface ShareInfo {
  speed: number;
  range: [number, number] | null;
  grade: 'measured' | 'estimated' | 'rough';
  distanceM: number | null;
  heightM: number | null;
  elevDeg: number | null;
  best: boolean;
}

/** SNS 공유용 세로 이미지 (1080×1350) */
export async function shareImage(scene: CanvasImageSource, res: RearviewResult, goalKind: GoalKind, W: number, H: number, info: ShareInfo): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = 1080;
  c.height = 1350;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.fillStyle = '#04140e';
  ctx.fillRect(0, 0, c.width, c.height);
  const img: Box = [0, 0, 1080, 810];
  drawResult(ctx, scene, res, goalKind, resultCrop(res, goalKind, W, H, img[2] / img[3]), img);
  // 아래로 어두워지는 띠
  const g = ctx.createLinearGradient(0, 640, 0, 810);
  g.addColorStop(0, 'rgba(4,20,14,0)');
  g.addColorStop(1, '#04140e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 640, 1080, 170);

  const font = (w: number, px: number) => `${w} ${px}px -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
  const L = 72;
  ctx.textBaseline = 'alphabetic';
  if (info.best) {
    ctx.font = font(800, 40);
    const t = '내 최고 기록';
    const tw = ctx.measureText(t).width;
    ctx.fillStyle = '#f0c75e';
    roundRect(ctx, L, 830, tw + 48, 64, 32);
    ctx.fill();
    ctx.fillStyle = '#04140e';
    ctx.fillText(t, L + 24, 876);
  }
  const gold = ctx.createLinearGradient(0, 930, 0, 1115);
  gold.addColorStop(0, '#fbeaa4');
  gold.addColorStop(0.5, '#ecc356');
  gold.addColorStop(1, '#c99327');
  ctx.fillStyle = gold;
  ctx.font = font(900, 240);
  const sp = String(Math.round(info.speed));
  let sx = L;
  if (info.grade === 'rough') {
    ctx.font = font(700, 96);
    ctx.fillText('약', L, 1110);
    sx += ctx.measureText('약').width + 28;
    ctx.font = font(900, 240);
  }
  ctx.fillText(sp, sx - 8, 1110);
  const sw = ctx.measureText(sp).width;
  ctx.fillStyle = '#f4f1e8';
  ctx.font = font(700, 64);
  ctx.fillText('km/h', sx + sw + 16, 1110);
  ctx.fillStyle = '#c6cec7';
  ctx.font = font(500, 36);
  const parts = [
    info.grade !== 'measured' && info.range ? `${Math.round(info.range[0])}~${Math.round(info.range[1])} km/h` : null,
    info.distanceM !== null ? `거리 ${info.distanceM.toFixed(1)} m` : null,
    info.heightM !== null ? `높이 ${info.heightM.toFixed(1)} m` : null,
  ].filter(Boolean);
  ctx.fillText(parts.join('  ·  '), L, 1185);
  ctx.fillStyle = '#f4f1e8';
  ctx.font = font(800, 40);
  ctx.fillText('킥도사', L, 1275);
  const bw = ctx.measureText('킥도사').width;
  ctx.fillStyle = '#a5b0a8';
  ctx.font = font(500, 32);
  ctx.fillText('Kick Guru · 프리킥 속도 측정', L + bw + 20, 1275);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/png'));
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
