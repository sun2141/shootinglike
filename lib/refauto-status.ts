/**
 * 레퍼런스 자동 작업(refauto)이 "지금 돌아가고 있는지"를 쉬운 말로.
 * 관리자 대시보드(/admin)와 매일 요약용 현황(/api/status/refauto)이 같이 쓴다.
 *
 * Mac 워커(scripts/refauto/cloud.py)가 남기는 두 신호:
 * - worker: 한 바퀴를 끝까지 돈 기록 (시간·걸린 초·OpenCV 판)
 * - worker_ping: 실행할 때마다 남기는 짧은 신호 — running(분석 시작) · ok(끝) · usb_missing · paused
 *   (예전 워커는 ping 이 없어 worker 만 본다)
 */

export type WorkerRun = { at?: string; host?: string; seconds?: number; cv?: string; cv_expected?: string | null };
export type WorkerPing = { at?: string; status?: "running" | "ok" | "usb_missing" | "paused" | string };

export type RunState = "ok" | "analyzing" | "usb_missing" | "paused" | "mac_off" | "never";

export type Verdict = {
  state: RunState;
  /** 한 줄 결론 */
  title: string;
  /** 왜 그런지 · 무엇을 하면 되는지 */
  detail: string;
  /** 마지막으로 Mac 신호가 온 시각 */
  lastSeenAt: string | null;
  /** 진행 조건 체크 (true = 충족, false = 안 됨, null = 모름) */
  conditions: { label: string; ok: boolean | null; hint: string }[];
};

const MIN = 60 * 1000;

function t(iso?: string | null) {
  const v = iso ? new Date(iso).getTime() : NaN;
  return Number.isFinite(v) ? v : null;
}

export function agoKo(iso: string | null | undefined, now: number) {
  const at = t(iso);
  if (at === null) return "기록 없음";
  const s = (now - at) / 1000;
  if (s < 90) return "방금";
  if (s < 3600) return `${Math.round(s / 60)}분 전`;
  if (s < 86400 * 2) return `${Math.round(s / 3600)}시간 전`;
  return `${Math.round(s / 86400)}일 전`;
}

export function workerVerdict(worker: WorkerRun | null, ping: WorkerPing | null, now: number): Verdict {
  const runAt = t(worker?.at);
  const pingAt = t(ping?.at);
  const last = Math.max(runAt ?? -Infinity, pingAt ?? -Infinity);
  const lastSeenAt = Number.isFinite(last) ? new Date(last).toISOString() : null;
  const age = Number.isFinite(last) ? now - last : Infinity;
  const pingIsLatest = pingAt !== null && pingAt >= (runAt ?? -Infinity);
  const status = pingIsLatest ? ping?.status : "ok";
  const cvBad = Boolean(worker?.cv && worker?.cv_expected && worker.cv !== worker.cv_expected);

  let state: RunState;
  if (!Number.isFinite(last)) state = "never";
  else if (status === "running" && age < 3 * 60 * MIN) state = "analyzing"; // 긴 영상은 한 바퀴가 오래 걸린다
  else if (age > 20 * MIN) state = "mac_off"; // 5분마다 도는데 20분 넘게 소식이 없으면
  else if (status === "usb_missing") state = "usb_missing";
  else if (status === "paused") state = "paused";
  else state = "ok";

  const seen = agoKo(lastSeenAt, now);
  const text: Record<RunState, [string, string]> = {
    ok: ["돌아가는 중", `Mac 이 5분마다 USB 영상 폴더를 확인하고 있어요 (마지막 확인 ${seen}). 새 영상을 폴더 맨 위에 넣으면 자동으로 분석합니다.`],
    analyzing: ["영상 분석 중", `Mac 이 영상을 분석하고 있어요 (시작 ${seen}). 끝나면 결과가 여기에 올라옵니다.`],
    usb_missing: ["USB 를 꽂아 주세요", `Mac 은 켜져 있지만 영상 USB(freekick 폴더)가 안 보여요 (마지막 확인 ${seen}). 꽂으면 자동으로 이어서 합니다.`],
    paused: ["일시정지됨", `'USB 안전하게 빼기'가 진행 중이거나 멈춘 채 남아 있어요 (${seen}). USB 를 다시 꽂으면 풀립니다.`],
    mac_off: ["멈춤 — Mac 이 꺼져 있거나 잠자기 중", `마지막 신호가 ${seen}입니다. Mac 을 켜고(뚜껑 열기·잠자기 해제) USB 를 꽂아 두면 5분 안에 다시 시작합니다.`],
    never: ["아직 시작 안 됨", "Mac 에서 자동 실행이 한 번도 신호를 보내지 않았어요. Mac 터미널에서 자동 실행 설치가 필요합니다."],
  };

  const macOn = state === "never" ? null : state !== "mac_off";
  const usbOn = state === "usb_missing" ? false : state === "ok" || state === "analyzing" ? true : null;
  return {
    state,
    title: text[state][0],
    detail: text[state][1] + (cvBad ? ` (주의: Mac 의 OpenCV 판 ${worker?.cv} 이 검증한 판 ${worker?.cv_expected} 과 달라요 — 자동 실행 설치를 다시 하면 맞춰집니다.)` : ""),
    lastSeenAt,
    conditions: [
      { label: "자동 실행 설치", ok: state === "never" ? false : true, hint: "Mac 에서 install_launchd.sh 한 번 (이미 했으면 다시 안 해도 됨)" },
      { label: "Mac 켜짐 · 잠자기 아님", ok: macOn, hint: "뚜껑을 닫으면 멈춥니다. 전원 연결 + '디스플레이가 꺼져도 잠자기 방지' 권장" },
      { label: "영상 USB 꽂힘", ok: usbOn, hint: "USB 의 freekick 폴더 맨 위에 새 영상을 넣으면 됩니다" },
      { label: "인터넷 연결", ok: macOn, hint: "결과를 이 화면으로 올릴 때 필요" },
    ],
  };
}
