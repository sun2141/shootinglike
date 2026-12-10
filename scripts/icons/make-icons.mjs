// 앱 아이콘 생성: 축구공 + 네온 그린 감아차기 궤적. `node scripts/icons/make-icons.mjs`
// 결과: public/icons/icon-{192,512}.png, icon-maskable-512.png, app/apple-icon.png(180), app/icon.svg
import sharp from "sharp";
import { writeFileSync, mkdirSync } from "node:fs";

const S = 512, BG = "#0a0a0a", GREEN = "#39FF14";
const cx = 282, cy = 236, R = 132;            // 공 — 마스커블 안전 영역(가운데 반지름 205) 안
const P = (r, a, ox = cx, oy = cy) => [ox + r * Math.cos(a), oy + r * Math.sin(a)];
const deg = (d) => (d * Math.PI) / 180;
const poly = (pts) => pts.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ");

const r1 = R * 0.34;
const inner = [0, 1, 2, 3, 4].map((i) => P(r1, deg(-90 + i * 72)));
let seams = "", outer = "";
for (let i = 0; i < 5; i++) {
  const a = deg(-90 + i * 72);
  const [x1, y1] = inner[i];
  const [x2, y2] = P(R * 0.66, a);
  seams += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
  const [ox, oy] = P(R * 1.0, a);             // 가장자리 오각형(원 밖은 잘림)
  const pts = [0, 1, 2, 3, 4].map((k) => P(R * 0.36, a + deg(180) + deg(k * 72), ox, oy));
  outer += `<polygon points="${poly(pts)}"/>`;
  // 가장자리 오각형 사이 이음선
  const b = deg(-90 + i * 72 + 36);
  const [sx, sy] = P(R * 0.66, a);
  const [tx, ty] = P(R * 1.02, b);
  seams += `<line x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${ty.toFixed(1)}"/>`;
  const a2 = deg(-90 + (i + 1) * 72);
  const [ux, uy] = P(R * 0.66, a2);
  seams += `<line x1="${ux.toFixed(1)}" y1="${uy.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${ty.toFixed(1)}"/>`;
}

const svg = (bgRound = 0) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}" width="${S}" height="${S}">
  <defs>
    <radialGradient id="shade" cx="38%" cy="32%" r="75%">
      <stop offset="0" stop-color="#ffffff"/><stop offset="0.6" stop-color="#e9e9e9"/><stop offset="1" stop-color="#a9a9a9"/>
    </radialGradient>
    <linearGradient id="trail" x1="0" y1="1" x2="1" y2="0">
      <stop offset="0" stop-color="${GREEN}" stop-opacity="0"/><stop offset="1" stop-color="${GREEN}" stop-opacity="1"/>
    </linearGradient>
    <clipPath id="ball"><circle cx="${cx}" cy="${cy}" r="${R}"/></clipPath>
  </defs>
  <rect width="${S}" height="${S}" rx="${bgRound}" fill="${BG}"/>
  <g fill="none" stroke="url(#trail)" stroke-linecap="round">
    <path d="M 96 420 Q 120 300 ${cx - R * 0.92} ${cy + R * 0.42}" stroke-width="22"/>
    <path d="M 70 360 Q 92 280 ${cx - R * 0.98} ${cy + R * 0.05}" stroke-width="12" opacity="0.7"/>
    <path d="M 140 448 Q 180 360 ${cx - R * 0.72} ${cy + R * 0.72}" stroke-width="12" opacity="0.7"/>
  </g>
  <circle cx="${cx}" cy="${cy}" r="${R}" fill="url(#shade)"/>
  <g clip-path="url(#ball)">
    <g fill="#111">${outer}<polygon points="${poly(inner)}"/></g>
    <g stroke="#111" stroke-width="5" stroke-linecap="round">${seams}</g>
  </g>
  <circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="#111" stroke-width="6"/>
</svg>`;

mkdirSync("public/icons", { recursive: true });
const full = Buffer.from(svg(0));
await sharp(full).resize(512).png().toFile("public/icons/icon-512.png");
await sharp(full).resize(192).png().toFile("public/icons/icon-192.png");
await sharp(full).resize(512).png().toFile("public/icons/icon-maskable-512.png");
await sharp(full).resize(180).png().toFile("app/apple-icon.png");
writeFileSync("app/icon.svg", svg(112));
console.log("ok");
