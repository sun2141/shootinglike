"use client";

import { useState } from "react";
import { KeyRound } from "lucide-react";
import { saveToken } from "./overview";

/** 관리자 토큰 입력 (이 기기에 없거나 틀렸을 때만) 과 오류 안내 */
export function TokenBox({ configured, developmentOpen, needToken, error }: { configured: boolean; developmentOpen: boolean; needToken: boolean; error: string | null }) {
  const [draft, setDraft] = useState("");
  const save = () => {
    if (!draft.trim()) return;
    saveToken(draft.trim());
    setDraft("");
  };
  return (
    <>
      {needToken ? (
        <section className="glass-card flex flex-col gap-3 p-4">
          <label htmlFor="admin-token" className="flex items-center gap-2 text-sm font-semibold">
            <KeyRound size={16} className="text-[var(--color-neon-green)]" /> 관리자 토큰
          </label>
          <p className="text-[13px] text-gray-400">한 번 넣으면 이 기기에 저장되고, 다른 관리자 화면에서도 같이 써요.</p>
          <div className="flex gap-2">
            <input
              id="admin-token"
              type="password"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && save()}
              className="min-h-12 min-w-0 flex-1 rounded-xl border border-white/20 bg-white/5 px-3 text-base"
            />
            <button type="button" onClick={save} className="min-h-12 rounded-xl bg-[var(--color-neon-green)] px-5 font-bold text-black">
              확인
            </button>
          </div>
          {error && <p className="text-[13px] text-red-300">{error}</p>}
        </section>
      ) : (
        error && <p className="rounded-xl border border-red-400/30 bg-red-400/10 px-3 py-2 text-sm text-red-200">{error}</p>
      )}
      {!configured && !developmentOpen && (
        <p className="rounded-xl border border-yellow-300/30 bg-yellow-300/10 px-3 py-2 text-sm text-yellow-100">ADMIN_REFERENCE_TOKEN 이 없어 관리자 API 가 막혀 있습니다.</p>
      )}
    </>
  );
}
