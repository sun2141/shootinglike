/**
 * 기록 한 건 공유 카드 (docs/SHARING_RANKING.md 1단계).
 * 이 기기 안에서만 그린다. 서버로 보내는 것은 없다.
 * 카드에 들어가는 것은 cardText() 가 돌려주는 글자가 전부다:
 * 로그인 이름, 사진, 회원·기록 번호, 정확한 시각, 원본 영상은 여기로 넘기지 않는다.
 */
export type CardRecord = { speedKmh: number; grade: string | null; measuredAt: string; distM: number | null };
export type CardOptions = { nickname: string; showDistance: boolean };
export type CardText = { speed: string; grade: string | null; date: string; distance: string | null; nickname: string | null };

export const NICKNAME_MAX = 12;

export function cardText(r: CardRecord, o: CardOptions): CardText {
  const d = new Date(r.measuredAt);
  const nickname = Array.from(o.nickname.replace(/\s+/g, " ").trim()).slice(0, NICKNAME_MAX).join("");
  return {
    speed: String(Math.round(r.speedKmh)),
    // 가입 전 최고 기록은 등급이 남아 있지 않다 → 측정이라고 하지 않는다
    grade: r.grade === "measured" ? "측정" : r.grade ? "추정" : null,
    date: Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`,
    distance: o.showDistance && r.distM !== null ? `${r.distM.toFixed(1)} m` : null,
    nickname: nickname || null,
  };
}

const font = (w: number, px: number) => `${w} ${px}px -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
const GREEN = "#39FF14";

/** 1080×1350 PNG */
export function drawCard(t: CardText): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = 1080;
  c.height = 1350;
  const ctx = c.getContext("2d");
  if (!ctx) return Promise.reject(new Error("canvas"));
  const L = 84;
  ctx.fillStyle = "#07110b";
  ctx.fillRect(0, 0, 1080, 1350);
  // 골대와 휘어 들어가는 공
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(255,255,255,.75)";
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(400, 560);
  ctx.lineTo(400, 270);
  ctx.lineTo(996, 270);
  ctx.lineTo(996, 560);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,.12)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let x = 450; x < 990; x += 50) {
    ctx.moveTo(x, 278);
    ctx.lineTo(x, 560);
  }
  for (let y = 320; y < 560; y += 48) {
    ctx.moveTo(408, y);
    ctx.lineTo(988, y);
  }
  ctx.stroke();
  ctx.strokeStyle = GREEN;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(L, 640);
  ctx.bezierCurveTo(300, 330, 640, 180, 916, 336);
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(916, 336, 30, 0, Math.PI * 2);
  ctx.fill();

  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#fff";
  ctx.font = font(800, 56);
  ctx.fillText(t.nickname ? `${t.nickname}의 프리킥` : "프리킥", L, 160);

  ctx.fillStyle = GREEN;
  ctx.font = font(900, 300);
  ctx.fillText(t.speed, L - 10, 960);
  const w = ctx.measureText(t.speed).width;
  ctx.fillStyle = "#fff";
  ctx.font = font(700, 72);
  ctx.fillText("km/h", L + w + 14, 960);

  ctx.fillStyle = "#cbd5e1";
  ctx.font = font(600, 46);
  ctx.fillText([t.grade, t.distance && `거리 ${t.distance}`, t.date].filter(Boolean).join("  ·  "), L, 1060);

  ctx.fillStyle = "#fff";
  ctx.font = font(800, 48);
  ctx.fillText("킥도사", L, 1260);
  const b = ctx.measureText("킥도사").width;
  ctx.fillStyle = "#94a3b8";
  ctx.font = font(500, 36);
  ctx.fillText("Kick Guru", L + b + 22, 1260);
  return new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error("toBlob"))), "image/png"));
}
