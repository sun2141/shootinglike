/**
 * 관리자 홈의 '내가 할 일' 과 '자동으로 하는 일' 을 현황 숫자에서 만든다.
 * Mac 은 자기가 언제 돌았는지만 올리므로(결과가 있을 때·30분마다) 꺼짐과 SD카드 빠짐은 마지막 신호로 판단한다.
 */
import type { Overview } from "@/components/admin/overview";

export type Tone = "ok" | "wait" | "warn" | "off";
/** where: 어디서 하는 일인가 */
export type Need = { key: string; where: "폰" | "Mac"; title: string; detail: string; action?: string; href?: string; code?: string };
export type Auto = { key: string; title: string; tone: Tone; status: string; detail?: string; href?: string };

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const INSTALL_CMD = "REFCOLLECT=0 bash scripts/refauto/install_launchd.sh /Volumes/KICKDOSA/freekick";

function ago(ms: number) {
  if (!Number.isFinite(ms)) return "기록 없음";
  if (ms < 90_000) return "방금";
  if (ms < HOUR) return `${Math.round(ms / MIN)}분 전`;
  if (ms < 48 * HOUR) return `${Math.round(ms / HOUR)}시간 전`;
  return `${Math.round(ms / (24 * HOUR))}일 전`;
}
const t = (iso?: string | null) => (iso ? Date.parse(iso) : NaN);

export function adminStatus(d: Overview): { needs: Need[]; autos: Auto[] } {
  const now = t(d.generatedAt);
  const { worker, heartbeat: hb, kicks, editsPending } = d.refauto;
  const wAge = now - t(worker?.at);
  const hAge = now - t(hb?.at);
  const fresh = hAge < 45 * MIN;
  // 결과 올리기(worker)는 한 번 돌 때 끝에 오고, heartbeat 는 시작할 때도 온다 — 긴 분석(최대 약 1시간) 중에도 '돌아가는 중'
  const running = wAge < 45 * MIN || (hb?.usb === true && !hb.paused && hAge < 90 * MIN);
  const paused = fresh && hb?.paused === true;
  const noCard = fresh && hb?.usb === false;
  const last = Math.min(...[wAge, hAge].filter(Number.isFinite), Infinity);
  const macOk = running && !paused && !noCard;

  const needs: Need[] = [];
  const review = kicks.review ?? 0;
  if (review) needs.push({ key: "review", where: "폰", title: `자동 분석 킥 ${review}개 확인`, detail: "맞으면 확정, 아니면 제외를 눌러요.", action: "확인하기", href: "/admin/refauto?tab=review" });
  if (noCard) needs.push({ key: "card", where: "Mac", title: "SD카드(KICKDOSA) 꽂기", detail: "Mac은 켜져 있는데 영상이 든 SD카드가 안 보여요." });
  else if (!running && !paused) needs.push({ key: "mac", where: "Mac", title: "Mac 켜고 SD카드 확인하기", detail: `마지막 신호가 ${ago(last)}예요. 덮개를 닫거나 잠자기에 들어가면 멈춰요.` });
  if (worker?.cv && worker.cv_expected && worker.cv !== worker.cv_expected)
    needs.push({ key: "cv", where: "Mac", title: "Mac 분석 도구 다시 설치", detail: `터미널의 shooting-like 폴더에서 아래 명령을 실행해요 (OpenCV ${worker.cv} → ${worker.cv_expected}).`, code: INSTALL_CMD });

  const autos: Auto[] = [];
  autos.push({
    key: "refauto",
    title: "새 영상 분석",
    tone: paused ? "wait" : macOk ? "ok" : noCard ? "warn" : "off",
    status: paused ? "SD카드를 빼는 중이라 잠시 멈춤" : noCard ? "SD카드가 없어 멈춤" : macOk ? "돌아가는 중" : "멈춤",
    detail: `마지막 신호 ${ago(last)}${editsPending ? `, 고친 것 ${editsPending}개 반영 대기` : ""}`,
    href: "/admin/refauto",
  });
  const lab = d.lab;
  if (lab) {
    const a = lab.auto;
    autos.push({
      key: "lab",
      title: "가상 영상 실험실",
      tone: a.tone === "stopped" ? "warn" : a.tone === "off" ? "off" : a.tone === "done" ? "ok" : macOk ? "ok" : "wait",
      status: a.tone === "off" ? "꺼져 있음" : a.tone === "stopped" ? "문제가 생겨 멈춤" : a.tone === "done" ? "지금 코드로 다 쟀음" : macOk ? a.line : "Mac을 기다리는 중",
      detail: a.tone === "stopped" ? (a.sub ?? undefined) : a.tone === "off" ? "실험실에서 자동 진행을 켜면 이어서 재요." : `조건 훑기 ${a.done}/${a.total}${a.sub ? `, ${a.sub}` : ""}`,
      href: "/admin/lab",
    });
    if (a.tone === "stopped") needs.push({ key: "lab", where: "폰", title: "멈춘 실험실 다시 켜기", detail: "자동 진행을 껐다 켜면 다시 해 봐요.", action: "열기", href: "/admin/lab" });
  }
  // 유튜브 수집은 사용자가 멈췄다 — 다시 켜서 돌고 있을 때만 보인다
  const cAge = now - t(d.collector?.at);
  if (cAge < 7 * HOUR) autos.push({ key: "collect", title: "유튜브 영상 수집", tone: "ok", status: `${ago(cAge)} 실행`, href: "/admin/more" });
  return { needs, autos };
}
