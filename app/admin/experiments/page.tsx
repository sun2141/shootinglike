"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft, Copy, Download, ExternalLink, FolderOpen, Loader2 } from "lucide-react";
import { makeZip, type ZipEntry } from "@/lib/zip";

/**
 * 실험 패키지. 지금은 '야구 공 검출기' 하나 — 영상 폴더를 고르면 정답·검출기·안내문과 함께 zip 으로 묶어
 * ChatGPT(코드 실행)에 올려 실험해 볼 수 있게 한다. 영상은 이 기기에서 바로 묶고 서버로 보내지 않는다.
 */

const TOKEN_KEY = "freekickAdminReferenceToken";
const CHATGPT_LIMIT = 480 * 1024 * 1024; // ChatGPT 파일 한도(512MB)보다 조금 작게

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
}
function readToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

type Kit = { files: Record<string, string> };
type Truth = { pitches: { file: string | null }[] };

function mb(n: number) {
  return `${(n / 1024 / 1024).toFixed(0)}MB`;
}

export default function ExperimentsPage() {
  const stored = useSyncExternalStore(subscribe, readToken, () => null);
  const token = stored ?? "";
  const [tokenInput, setTokenInput] = useState("");
  const [picked, setPicked] = useState<File[]>([]);
  const [names, setNames] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<string>("");
  const inputRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<HTMLInputElement>(null);

  async function loadKit(): Promise<Kit> {
    const r = await fetch("/api/admin/experiments/baseball", { headers: token ? { "x-admin-token": token } : {} });
    if (r.status === 401) throw new Error("관리자 토큰이 맞지 않아요. 아래에 다시 넣어 주세요.");
    if (!r.ok) throw new Error(`키트를 못 받았어요 (${r.status})`);
    const kit = (await r.json()) as Kit;
    setPrompt(kit.files["GPT_PROMPT.md"] ?? "");
    const t = JSON.parse(kit.files["truth.json"] ?? "{}") as Truth;
    setNames(new Set((t.pitches ?? []).map((p) => p.file).filter(Boolean) as string[]));
    return kit;
  }

  const stem = (f: File) => f.name.replace(/\.[^.]+$/, "");
  const mp4s = picked.filter((f) => /\.(mp4|mov)$/i.test(f.name) && !f.name.startsWith("._"));
  const matched = names ? mp4s.filter((f) => names.has(stem(f))) : mp4s;
  const total = matched.reduce((s, f) => s + f.size, 0);

  async function onPick(list: FileList | null) {
    setErr(null);
    setMsg(null);
    setPicked(list ? Array.from(list) : []);
    if (!names) await loadKit().catch((e: Error) => setErr(e.message));
  }

  async function build() {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      const kit = await loadKit();
      const t = JSON.parse(kit.files["truth.json"] ?? "{}") as Truth;
      const want = new Set((t.pitches ?? []).map((p) => p.file).filter(Boolean) as string[]);
      const clips = mp4s.filter((f) => want.has(stem(f)));
      if (!clips.length) throw new Error("정답표와 이름이 맞는 영상이 없어요. 야구 영상 폴더(videos)를 골라 주세요.");
      const enc = new TextEncoder();
      const base: ZipEntry[] = Object.entries(kit.files).map(([name, text]) => ({ name: `baseball-kit/${name}`, data: enc.encode(text) }));
      // 한도를 넘으면 여러 개로 나눈다 (영상은 줄이지 않는다 — 공이 5~6px 로 작아서)
      const groups: File[][] = [[]];
      let size = 0;
      for (const f of clips) {
        if (size + f.size > CHATGPT_LIMIT && groups[groups.length - 1].length) {
          groups.push([]);
          size = 0;
        }
        groups[groups.length - 1].push(f);
        size += f.size;
      }
      for (let i = 0; i < groups.length; i++) {
        const entries: ZipEntry[] = [...base];
        for (const f of groups[i]) entries.push({ name: `baseball-kit/videos/${f.name}`, data: new Uint8Array(await f.arrayBuffer()) });
        const blob = makeZip(entries);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = groups.length > 1 ? `baseball-kit-${i + 1}of${groups.length}.zip` : "baseball-kit.zip";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      }
      setMsg(
        groups.length > 1
          ? `zip ${groups.length}개를 받았어요 (영상 ${clips.length}개). ChatGPT 한 파일 한도 때문에 나눴어요 — 하나씩 올려도 돼요.`
          : `baseball-kit.zip 을 받았어요 (영상 ${clips.length}개, ${mb(total)}). ChatGPT에 올리고 안내문을 붙여 넣으세요.`
      );
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copyPrompt() {
    setErr(null);
    try {
      const text = prompt || (await loadKit()).files["GPT_PROMPT.md"] || "";
      await navigator.clipboard.writeText(text);
      setMsg("안내문을 복사했어요. ChatGPT 대화창에 붙여 넣으세요.");
    } catch (e) {
      setErr((e as Error).message || "복사하지 못했어요.");
    }
  }

  return (
    <div className="safe-top min-h-screen px-4 py-6 sm:p-8">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        <header className="flex items-center justify-between">
          <Link href="/admin" className="flex items-center gap-2 text-sm text-gray-400 hover:text-white">
            <ArrowLeft size={18} /> 대시보드
          </Link>
        </header>

        <div>
          <p className="font-mono text-[11px] tracking-[0.25em] text-[var(--color-neon-green)]">EXPERIMENTS</p>
          <h1 className="mt-1 text-2xl font-bold">실험 패키지</h1>
          <p className="mt-1 text-sm text-gray-400">다른 종목 영상으로 공 검출·속도 측정 방법을 시험해 봐요. 앱에는 축구에서 확인된 것만 넣어요.</p>
        </div>

        {!token && (
          <section className="glass-card flex flex-col gap-2 p-4">
            <label className="text-sm text-gray-300" htmlFor="tok">관리자 토큰</label>
            <div className="flex gap-2">
              <input
                id="tok"
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/30 px-3 py-2.5 text-sm"
              />
              <button
                onClick={() => {
                  localStorage.setItem(TOKEN_KEY, tokenInput.trim());
                  window.dispatchEvent(new Event("storage"));
                }}
                className="rounded-lg border border-white/15 px-4 text-sm"
              >
                저장
              </button>
            </div>
          </section>
        )}

        <section className="glass-card flex flex-col gap-4 p-4">
          <div>
            <h2 className="text-lg font-semibold">야구 공 검출기 실험 패키지</h2>
            <p className="mt-1 text-sm text-gray-400">
              MLB 중계 클립 + Statcast 정답 + 기준 검출기(detector.py) + 안내문을 zip 하나로 묶어요. ChatGPT(코드 실행)에 올리면 검출기를 고쳐 보며 실험해요.
            </p>
          </div>

          <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm text-gray-300">
            <li>
              야구 영상 폴더를 고르세요 — SD카드 <span className="font-mono text-xs">KICKDOSA/sports-data/baseball/mlb-savant/717942/videos</span>
            </li>
            <li>“패키지 만들기”로 zip 을 받으세요.</li>
            <li>“ChatGPT 열기” → zip 을 올리고 “안내문 복사”한 내용을 붙여 넣으세요.</li>
          </ol>

          <input
            ref={inputRef}
            type="file"
            multiple
            accept="video/mp4,video/quicktime,.mp4,.mov"
            className="hidden"
            {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            onChange={(e) => void onPick(e.target.files)}
          />
          {/* 폰(아이폰·안드로이드)은 폴더 고르기가 안 돼서 영상 여러 개 고르기를 따로 둔다 */}
          {/* accept 를 걸면 아이폰 파일 앱에서 외장(SD카드) 영상이 회색으로 막히는 경우가 있어 아무 파일이나 고르게 하고 코드에서 거른다 */}
          <input
            ref={filesRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => void onPick(e.target.files)}
          />
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => inputRef.current?.click()}
              className="flex h-12 items-center justify-center gap-2 rounded-xl border border-white/15 text-sm hover:bg-white/5"
            >
              <FolderOpen size={18} /> 폴더 고르기 (PC)
            </button>
            <button
              onClick={() => filesRef.current?.click()}
              className="flex h-12 items-center justify-center gap-2 rounded-xl border border-white/15 text-sm hover:bg-white/5"
            >
              <FolderOpen size={18} /> 영상 여러 개 고르기 (폰)
            </button>
          </div>
          <p className="text-xs text-gray-500">
            폰에서는 더 쉬운 방법: SD카드 <span className="font-mono">sports-data/baseball/baseball-kit.zip</span> 을 ChatGPT 앱에 바로 올리고 “안내문 복사”만 누르면 돼요.
          </p>
          {picked.length > 0 && (
            <p className="text-sm text-gray-300">
              영상 {mp4s.length}개 중 정답이 있는 영상 <b>{matched.length}개</b> · {mb(total)}
              {total > CHATGPT_LIMIT ? " — ChatGPT 한 파일 한도를 넘어 zip 을 여러 개로 나눠요" : ""}
            </p>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              onClick={() => void build()}
              disabled={busy || !matched.length}
              className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[var(--color-neon-green)] text-sm font-semibold text-black disabled:opacity-40"
            >
              {busy ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />} 패키지 만들기
            </button>
            <button
              onClick={() => void copyPrompt()}
              className="flex h-12 items-center justify-center gap-2 rounded-xl border border-white/15 text-sm hover:bg-white/5"
            >
              <Copy size={18} /> 안내문 복사
            </button>
            <a
              href="https://chatgpt.com/"
              target="_blank"
              rel="noreferrer"
              className="flex h-12 items-center justify-center gap-2 rounded-xl border border-white/15 text-sm hover:bg-white/5"
            >
              <ExternalLink size={18} /> ChatGPT 열기
            </a>
          </div>

          {msg && <p className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-gray-200">{msg}</p>}
          {err && <p className="rounded-xl border border-red-400/30 bg-red-400/10 px-3 py-2 text-sm text-red-200">{err}</p>}

          <p className="text-xs text-gray-500">
            영상은 이 기기에서 바로 묶어요 (서버로 보내지 않아요). MLB 영상·정답은 내부 연구용 — 공개된 곳에 올리지 마세요. Mac 에서는 SD카드의
            “GPT용 패키지 만들기.command” 를 두 번 눌러도 같은 zip 이 만들어져요.
          </p>
        </section>
      </div>
    </div>
  );
}
