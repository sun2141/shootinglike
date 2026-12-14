// 관리자 아이콘('킥도사 관리' 홈 화면 앱): 앱 아이콘(노을)과 헷갈리지 않게 어두운 남색 바탕 + 형광 초록 톱니바퀴 + 가운데 축구공.
// `node scripts/icons/make-admin-icons.mjs`
// 결과: public/icons/admin-{192,512}.png, admin-maskable-512.png, admin-apple-180.png (app/admin/apple-icon.png·icon.png 로도 복사)
import sharp from "sharp";

const deg = (d) => (d * Math.PI) / 180;
const f = (v) => v.toFixed(1);
const INK = "#0b1622";
const GREEN = "#39FF14";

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

function gear(cx, cy, rOut, rIn, teeth) {
  const pts = [];
  const step = (2 * Math.PI) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step - Math.PI / 2;
    const w = step * 0.26; // 이 너비(반)
    for (const [r, t] of [[rIn, a - step / 2 + w * 0.2], [rIn, a - w * 1.15], [rOut, a - w * 0.8], [rOut, a + w * 0.8], [rIn, a + w * 1.15]]) {
      pts.push(`${f(cx + r * Math.cos(t))},${f(cy + r * Math.sin(t))}`);
    }
  }
  return pts.join(" ");
}

function svg({ k = 1, round = 0 } = {}) {
  const c = 256;
  const R = 196 * k;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs><radialGradient id="bg" cx="50%" cy="38%" r="75%"><stop offset="0" stop-color="#1d3047"/><stop offset="1" stop-color="#070d16"/></radialGradient></defs>
  <rect width="512" height="512" rx="${round}" fill="url(#bg)"/>
  <polygon points="${gear(c, c, R, R * 0.8, 10)}" fill="${GREEN}"/>
  <circle cx="${c}" cy="${c}" r="${f(R * 0.62)}" fill="${INK}"/>
  ${ball(c, c, R * 0.5, 8, "b")}
</svg>`;
}

const full = Buffer.from(svg());
await sharp(full).resize(512).png().toFile("public/icons/admin-512.png");
await sharp(full).resize(192).png().toFile("public/icons/admin-192.png");
await sharp(full).resize(180).png().toFile("public/icons/admin-apple-180.png");
await sharp(Buffer.from(svg({ k: 0.78 }))).resize(512).png().toFile("public/icons/admin-maskable-512.png");
console.log("admin icons written");
