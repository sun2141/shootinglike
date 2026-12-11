// 앱 아이콘 생성: 노을 바탕 + 위쪽 골대(⊓) + 수비벽을 감아 넘겨 골문 구석으로 가는 공.
// `node scripts/icons/make-icons.mjs`
// 결과: public/icons/icon-{192,512}.png, icon-maskable-512.png, app/apple-icon.png(180), app/icon.svg
import sharp from "sharp";
import { writeFileSync, mkdirSync } from "node:fs";

const deg = (d) => (d * Math.PI) / 180;
const f = (v) => v.toFixed(1);
const INK = "#1a0b2e";

function ball(cx, cy, R, rot, id) {
  const P = (r, a, ox = cx, oy = cy) => [ox + r * Math.cos(a), oy + r * Math.sin(a)];
  const poly = (pts) => pts.map((p) => p.map(f).join(",")).join(" ");
  const inner = [0, 1, 2, 3, 4].map((i) => P(R * 0.34, deg(-90 + rot + i * 72)));
  let seams = "", outer = "";
  for (let i = 0; i < 5; i++) {
    const a = deg(-90 + rot + i * 72);
    const [x1, y1] = inner[i], [x2, y2] = P(R * 0.66, a);
    seams += `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"/>`;
    const [ox, oy] = P(R, a);
    outer += `<polygon points="${poly([0, 1, 2, 3, 4].map((k) => P(R * 0.36, a + deg(180 + k * 72), ox, oy)))}"/>`;
    const [tx, ty] = P(R * 1.02, deg(-90 + rot + i * 72 + 36));
    const [ux, uy] = P(R * 0.66, deg(-90 + rot + (i + 1) * 72));
    seams += `<line x1="${f(x2)}" y1="${f(y2)}" x2="${f(tx)}" y2="${f(ty)}"/><line x1="${f(ux)}" y1="${f(uy)}" x2="${f(tx)}" y2="${f(ty)}"/>`;
  }
  return `<clipPath id="${id}"><circle cx="${cx}" cy="${cy}" r="${R}"/></clipPath>
  <circle cx="${cx}" cy="${cy}" r="${R}" fill="#fff"/>
  <g clip-path="url(#${id})"><g fill="${INK}">${outer}<polygon points="${poly(inner)}"/></g>
  <g stroke="${INK}" stroke-width="${f(R * 0.045)}" stroke-linecap="round">${seams}</g></g>`;
}

// k: 1 = 꽉 찬 아이콘, <1 = 가운데로 줄인 그림(마스커블 안전 영역용)
function svg({ k = 1, round = 0 } = {}) {
  const g = (x) => 256 + (x - 256) * k; // 가운데 기준 축소
  // 골대: 크로스바 + 양쪽 기둥(⊓). 기둥은 공·수비벽 사이 높이까지
  const L = g(62), Rr = g(450), T = g(66), B = g(268), sw = 20 * k;
  const net = [];
  for (let x = L + 28 * k; x < Rr - 10 * k; x += 28 * k) net.push(`<line x1="${f(x)}" y1="${f(T)}" x2="${f(x)}" y2="${f(B)}"/>`);
  for (let y = T + 28 * k; y < B - 10 * k; y += 28 * k) net.push(`<line x1="${f(L)}" y1="${f(y)}" x2="${f(Rr)}" y2="${f(y)}"/>`);
  const wall = [150, 236, 322].map((x) =>
    `<circle cx="${f(g(x))}" cy="${f(g(338))}" r="${f(32 * k)}"/><rect x="${f(g(x - 38))}" y="${f(g(374))}" width="${f(76 * k)}" height="${f(560 - g(374))}" rx="${f(28 * k)}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs><linearGradient id="sun" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#FF2D87"/><stop offset="0.55" stop-color="#FF7A1A"/><stop offset="1" stop-color="#FFD23F"/>
  </linearGradient></defs>
  <rect width="512" height="512" rx="${round}" fill="url(#sun)"/>
  <g stroke="#fff" stroke-opacity="0.22" stroke-width="${f(3 * k)}">${net.join("")}</g>
  <path d="M ${f(L)} ${f(B)} L ${f(L)} ${f(T)} L ${f(Rr)} ${f(T)} L ${f(Rr)} ${f(B)}" fill="none" stroke="#fff" stroke-width="${f(sw)}" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M ${f(g(96))} ${f(g(300))} C ${f(g(120))} ${f(g(150))} ${f(g(250))} ${f(g(110))} ${f(g(340))} ${f(g(138))}" fill="none" stroke="#fff" stroke-width="${f(11 * k)}" stroke-linecap="round" stroke-dasharray="${f(1 * k)} ${f(24 * k)}"/>
  <g fill="${INK}">${wall}</g>
  ${ball(g(384), g(140), 50 * k, 20, "b")}
</svg>`;
}

mkdirSync("public/icons", { recursive: true });
const full = Buffer.from(svg());
await sharp(full).resize(512).png().toFile("public/icons/icon-512.png");
await sharp(full).resize(192).png().toFile("public/icons/icon-192.png");
await sharp(full).resize(180).png().toFile("app/apple-icon.png");
await sharp(Buffer.from(svg({ k: 0.8 }))).resize(512).png().toFile("public/icons/icon-maskable-512.png");
writeFileSync("app/icon.svg", svg({ round: 112 }));
console.log("ok");
