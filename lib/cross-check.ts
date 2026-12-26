/**
 * 다른 AI 로 교차 검증 — 서버 비용과 API 키 없이, 물어볼 글을 만들어 사용자의 ChatGPT·Gemini·Claude 앱으로 연다.
 * 속도 검산(blindPrompt)에는 앱이 낸 값과 스피드건 값을 넣지 않는다. 알려 주면 그 값에 맞춰 답하기 쉽다.
 */
import { errOf, liveKicks, statsOf, type Session, type Shot } from "./field";
import { goalObject } from "./rearview/camera";

export type Ai = { id: string; name: string; open: (prompt: string) => string };
/** 주소로 글을 채워 여는 길이 한계 (넘으면 열기만 하고 복사한 글을 붙여 넣는다) */
const MAX_URL = 7000;
const fill = (base: string) => (p: string) => {
  const u = `${base}?q=${encodeURIComponent(p)}`;
  return u.length <= MAX_URL ? u : base;
};
export const AIS: Ai[] = [
  { id: "chatgpt", name: "ChatGPT", open: fill("https://chatgpt.com/") },
  { id: "claude", name: "Claude", open: fill("https://claude.ai/new") },
  // Gemini 는 주소로 글을 채울 수 없다 → 복사한 글을 붙여 넣는다
  { id: "gemini", name: "Gemini", open: () => "https://gemini.google.com/app" },
];

const r1 = (x: number) => Math.round(x * 10) / 10;

export function blindPrompt(s: Shot): string {
  const names = ["left post base", "right post base", "right top corner", "left top corner"];
  const pos = goalObject(s.goalKind);
  const goal = s.goal.flatMap((p, i) => (p ? [`${names[i]} (${pos[i].map((x) => r1(x * 100) / 100).join(", ")}) m -> (${r1(p[0])}, ${r1(p[1])}) px`] : []));
  return [
    "Compute the launch speed of a soccer free kick from one fixed phone camera. Run Python code (numpy/scipy); do not guess.",
    `Image ${s.w}x${s.h}px, square pixels, principal point at image center, camera roll small. Focal length = ${Math.round(s.focal.ratio * Math.max(s.w, s.h))} px (1 sigma ${Math.round(s.focal.sigma * Math.max(s.w, s.h))}).`,
    `Ball diameter ${s.ballM} m. Ball at rest on the ground: center (${r1(s.ball[0])}, ${r1(s.ball[1])}) px, apparent diameter ${r1(s.ball[2])} px.`,
    goal.length >= 2 ? `Goal frame, world origin at goal-line center, x right, y away from the camera (kicker is at y<0), z up:\n${goal.join("\n")}` : "Goal not visible. Use ball size for distance and gravity for camera tilt.",
    "Flight, t = seconds after the kick (approximate), ball center px:",
    s.track.map((p) => `${p[0].toFixed(3)},${r1(p[1])},${r1(p[2])}`).join(" "),
    "Method: solve camera pose from the goal corners and the resting ball (on the ground, z = ball radius), then fit a 3D trajectory starting at the resting ball with gravity 9.81, air drag Cd 0.2-0.3 (mass 0.43 kg) and side/top spin, minimizing reprojection error. Leave kick time free by 0.05 s.",
    "답은 한국어로 짧게. 계산이 얼마나 믿을 만한지 한 줄로 쓰고, 마지막 줄은 꼭 이 모양으로: 속도: NN.N km/h",
  ].join("\n");
}

/** 붙여 넣은 답에서 속도 읽기: '속도: 83.2 km/h' 가 있으면 그 마지막 것, 없으면 마지막 km/h 숫자 */
export function readSpeed(text: string): number | null {
  const last = (re: RegExp) => [...text.matchAll(re)].at(-1)?.[1];
  const v = last(/속도\s*[:：]?\s*\**\s*약?\s*(\d{1,3}(?:\.\d+)?)/g) ?? last(/(\d{1,3}(?:\.\d+)?)\s*km\s*\/\s*h/gi) ?? (/^\s*\d{1,3}(\.\d+)?\s*$/.test(text) ? text.trim() : null);
  const x = v ? Number(v) : NaN;
  return x >= 5 && x <= 250 ? x : null;
}

/** 현장 기록 전체를 보여 주고 오차의 원인을 묻는 글 */
export function reviewPrompt(s: Session): string {
  const st = statsOf(s.kicks);
  const pc = (x: number | null) => (x === null ? "-" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`);
  return [
    "축구 프리킥 속도를 폰 영상 하나로 재는 앱의 결과를 스피드건과 견줬습니다. 오차의 원인을 따져 주세요.",
    "앱의 방법: 골대 네 모서리와 멈춘 공으로 카메라 위치를 구하고, 공 궤적에 중력·항력·회전을 넣은 3D 비행을 맞춰 찬 직후 속도를 냅니다. 폰 화각을 모르면 속도가 화각에 거의 비례해 틀립니다.",
    `스피드건: ${s.gun || "기종 모름"}, 위치: ${s.aim === "line" ? "공 길과 나란히" : "비스듬히 (실제보다 낮게 나올 수 있음)"}`,
    `앱 ÷ 스피드건 − 1: 평균 ${pc(st.bias)}, 오차 중앙값 ${pc(st.median)}, 견준 킥 ${st.n}개, 앱이 못 잰 킥 ${st.failed}개`,
    "킥, 스피드건, 앱(범위), 오차, 거리 m, 발사각, 등급",
    ...liveKicks(s).filter((k) => k.gun && k.app && !k.out).slice(0, 40).map((k, i) => `${i + 1}, ${k.gun}, ${k.app!.kmh ? r1(k.app!.kmh) : "못 잼"}${k.app!.lo && k.app!.hi ? `(${Math.round(k.app!.lo)}~${Math.round(k.app!.hi)})` : ""}, ${pc(errOf(k))}, ${k.app!.distM ? r1(k.app!.distM) : "-"}, ${k.app!.elevDeg ? Math.round(k.app!.elevDeg) : "-"}, ${k.app!.grade}`),
    "",
    "1) 오차가 우연히 흩어진 것인지 한쪽으로 치우친 것인지, 2) 가장 그럴듯한 원인 두 가지와 근거, 3) 그것을 확인할 다음 실험 하나를 짧게 답해 주세요. 자료로 알 수 없는 것은 모른다고 해 주세요.",
  ].join("\n");
}
