/**
 * 한손 조작 — 왼엄지/오른엄지.
 * 저장: localStorage "fk-hand". 화면 반영: <html data-hand="left|right">.
 * 레이아웃은 CSS(lefty: 변형)로 뒤집으므로 서버 렌더와 첫 그림이 같다 — 새로고침 때 반대쪽으로 깜박이지 않는다.
 */
export type Hand = "left" | "right";

export const HAND_KEY = "fk-hand";

/** <head> 에서 그리기 전에 실행 — 저장된 손을 html 에 붙인다 (없으면 오른엄지로 그리고 첫 질문을 띄운다).
    로그인 표시(kg-member, lib/my-records.ts)도 같이 붙여 회원 화면이 깜박이지 않게 한다 */
export const HAND_BOOT_SCRIPT = `try{var h=localStorage.getItem("${HAND_KEY}");document.documentElement.dataset.hand=h==="left"?"left":"right";if(localStorage.getItem("kg-member"))document.documentElement.dataset.member="1";}catch(e){document.documentElement.dataset.hand="right";}`;

const listeners = new Set<() => void>();

/** 저장된 손. 아직 고른 적 없으면 null */
export function readHand(): Hand | null {
  try {
    const v = localStorage.getItem(HAND_KEY);
    return v === "left" || v === "right" ? v : null;
  } catch {
    return null;
  }
}

export function saveHand(h: Hand) {
  try {
    localStorage.setItem(HAND_KEY, h);
  } catch {
    // 저장이 막힌 브라우저(비공개 창 등): 이번 화면에만 반영
  }
  document.documentElement.dataset.hand = h;
  listeners.forEach((l) => l());
}

export function subscribeHand(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== HAND_KEY) return;
    document.documentElement.dataset.hand = readHand() === "left" ? "left" : "right";
    cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}
