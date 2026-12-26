"use client";

/** 현장 스피드건 기록의 폰 쪽: 저장(localStorage) · 서버와 맞추기 · 고른 영상 들고 있기 */
import { useSyncExternalStore } from "react";
import { mergeAll, newId, type AppResult, type Kick, type Session, type Shot } from "./field";

const KEY = "kg-field";
const TOKEN_KEY = "freekickAdminReferenceToken";
const EVENT = "kg-field-change";

let cacheRaw: string | null = null;
let cache: Session[] = [];
export function readField(): Session[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {}
  if (raw !== cacheRaw) {
    cacheRaw = raw;
    try {
      const a = JSON.parse(raw ?? "[]");
      cache = Array.isArray(a) ? a : [];
    } catch {
      cache = [];
    }
  }
  return cache;
}
function write(all: Session[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(EVENT));
  return true;
}
function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(EVENT, cb);
  };
}
/** 서버 렌더 때는 null */
export const useField = () => useSyncExternalStore<Session[] | null>(subscribe, readField, () => null);

// ------------------------------------------------------------ 서버와 맞추기
/** 아직 서버에 못 보낸 기록이 있나 (화면에 '이 폰에만 저장됨' 표시) */
let state: "ok" | "sending" | "offline" = "ok";
const setState = (s: typeof state) => {
  if (s === state) return;
  state = s;
  window.dispatchEvent(new Event(EVENT));
};
export const useFieldSync = () => useSyncExternalStore(subscribe, () => state, () => "ok" as const);

async function api(body?: unknown): Promise<Session[]> {
  let token = "";
  try {
    token = localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {}
  const res = await fetch("/api/admin/field", {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token ? { "x-admin-token": token } : {}) },
    cache: "no-store",
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()).sessions;
}
const PENDING = "kg-field-pending";
const pending = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(PENDING) ?? "[]");
  } catch {
    return [];
  }
};
const setPending = (ids: string[]) => {
  try {
    localStorage.setItem(PENDING, JSON.stringify(ids));
  } catch {}
};

let timer: number | undefined;
/** 연달아 넣는 숫자를 모아 한 번에 보낸다 (DB 를 자주 깨우지 않게) */
function pushSoon(id: string) {
  setPending([...new Set([...pending(), id])]);
  setState("sending");
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void push(), 4000);
}
async function push() {
  const ids = pending();
  if (!ids.length) return setState("ok");
  const mine = readField().filter((s) => ids.includes(s.id));
  try {
    const back = mine.length ? await api({ sessions: mine }) : [];
    write(mergeAll(readField(), back));
    // 보내는 사이 또 고친 것은 남긴다
    const now = readField();
    const left = pending().filter((id) => !ids.includes(id) || stamp(now.find((s) => s.id === id)) > stamp(mine.find((s) => s.id === id)));
    setPending(left);
    if (left.length) pushSoon(left[0]);
    else setState("ok");
  } catch {
    setState("offline");
  }
}
const stamp = (s?: Session) => (s ? Math.max(s.u, ...s.kicks.map((k) => k.u)) : 0);

/** 화면을 열 때: 못 보낸 것을 보내고 다른 기기의 기록을 받는다. 못 받으면 이 폰의 것으로 계속 */
export async function syncField(): Promise<void> {
  window.clearTimeout(timer);
  await push();
  try {
    write(mergeAll(readField(), await api()));
    if (!pending().length) setState("ok");
  } catch {
    setState("offline");
  }
}
if (typeof window !== "undefined") {
  window.addEventListener("online", () => void push());
  // 숫자를 넣고 바로 화면을 끄는 일이 많다 → 가려질 때 바로 보낸다
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && pending().length) void push();
  });
}

// ------------------------------------------------------------ 고치기
export function saveSession(s: Omit<Session, "u">): boolean {
  const next = { ...s, u: Date.now() };
  const ok = write([next, ...readField().filter((x) => x.id !== s.id)]);
  pushSoon(s.id);
  return ok;
}
export function patchKick(sid: string, kid: string, patch: Partial<Kick>): boolean {
  const ok = write(readField().map((s) => (s.id === sid ? { ...s, kicks: s.kicks.map((k) => (k.id === kid ? { ...k, ...patch, u: Date.now() } : k)) } : s)));
  pushSoon(sid);
  return ok;
}
export function addKick(sid: string, gun: number | null): boolean {
  const k: Kick = { id: newId(), at: new Date().toISOString(), gun, u: Date.now() };
  const ok = write(readField().map((s) => (s.id === sid ? { ...s, kicks: [...s.kicks, k] } : s)));
  pushSoon(sid);
  return ok;
}
export const saveMeasured = (sid: string, kid: string, app: AppResult, shot: Shot | null) => patchKick(sid, kid, { app, shot, alt: null, ai: null });

// ------------------------------------------------------------ 고른 영상 (메모리에만 — 화면을 새로 열면 다시 고른다)
const files = new Map<string, File>();
export const holdVideo = (kid: string, f: File) => void files.set(kid, f);
export const heldVideo = (kid: string) => files.get(kid) ?? null;
export const dropVideo = (kid: string) => void files.delete(kid);
