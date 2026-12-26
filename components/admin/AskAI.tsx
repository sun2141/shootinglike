"use client";

import { useState } from "react";
import { ClipboardPaste, ExternalLink } from "lucide-react";
import { AIS, readSpeed } from "@/lib/cross-check";

/**
 * 다른 AI 에게 묻기: 누르면 물어볼 글을 복사하고 그 AI 를 연다. ChatGPT·Claude 는 글이 채워진 채 열리고(짧을 때),
 * 안 채워졌으면 붙여 넣으면 된다. 링크(<a>)로 여는 까닭: 홈 화면 앱에서도 막히지 않고, 앱이 깔려 있으면 앱으로 열린다.
 */
export function AskAI({ prompt, onAsk }: { prompt: string; onAsk?: (who: string) => void }) {
  const [asked, setAsked] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-3 gap-2">
        {AIS.map((a) => (
          <a
            key={a.id}
            href={a.open(prompt)}
            target="_blank"
            rel="noreferrer"
            onClick={() => {
              void navigator.clipboard?.writeText(prompt).catch(() => {});
              setAsked(a.name);
              onAsk?.(a.name);
            }}
            className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/5 text-sm font-bold active:scale-[0.97]"
          >
            {a.name} <ExternalLink size={14} className="text-gray-400" />
          </a>
        ))}
      </div>
      {asked && <p className="text-[13px] text-gray-400">물어볼 글을 복사했어요. {asked} 입력칸이 비어 있으면 붙여 넣고 보내세요.</p>}
    </div>
  );
}

/** AI 답을 붙여 넣어 속도만 읽는다. 클립보드를 못 읽는 브라우저에서는 직접 붙여 넣는 칸을 보인다 */
export function PasteSpeed({ onSpeed }: { onSpeed: (kmh: number) => void }) {
  const [manual, setManual] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const take = (text: string) => {
    const v = readSpeed(text);
    if (v === null) {
      setManual(true);
      setMsg("답에서 속도를 못 찾았어요. 숫자만 넣어 주세요.");
    } else {
      setMsg(null);
      onSpeed(v);
    }
  };
  const paste = async () => {
    try {
      take(await navigator.clipboard.readText());
    } catch {
      setManual(true);
    }
  };
  return (
    <div className="flex flex-col gap-1.5">
      <button type="button" onClick={() => void paste()} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/5 text-sm font-bold active:scale-[0.97]">
        <ClipboardPaste size={16} /> 복사한 답 붙여넣기
      </button>
      {manual && (
        <input
          aria-label="AI 답 붙여넣기"
          placeholder="답이나 속도 숫자"
          onChange={(e) => {
            const v = readSpeed(e.target.value);
            if (v !== null && e.target.value.length > 1) setMsg(`${v} km/h로 읽었어요. 칸 밖을 누르면 저장해요.`);
          }}
          onKeyDown={(e) => e.key === "Enter" && take(e.currentTarget.value)}
          onBlur={(e) => e.target.value && take(e.target.value)}
          className="min-h-12 rounded-xl border border-white/20 bg-white/5 px-3 text-base"
        />
      )}
      {msg && <p className="text-[13px] text-[#ffc53d]">{msg}</p>}
    </div>
  );
}
