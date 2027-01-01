"use client";

/** 기록 한 건을 이미지로 공유·저장. 미리보기에 보이는 것이 카드의 전부이고, 서버에는 아무것도 남지 않는다. */
import { useEffect, useState } from "react";
import { Download, Loader2, Share2 } from "lucide-react";
import { DockRow, ThumbScreen, btnPrimary, btnSecondary } from "@/components/thumb/ThumbScreen";
import { NICKNAME_MAX, cardText, drawCard } from "@/lib/share-card";
import type { MyRecord } from "@/lib/my-records";

const NAME = "kickguru-record.png";

export function ShareRecord({ rec, onClose }: { rec: MyRecord; onClose: () => void }) {
  const [nickname, setNickname] = useState("");
  const [showDistance, setShowDistance] = useState(false);
  const [card, setCard] = useState<{ file: File; url: string; alt: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  // 누르기 전에 미리 그려 둔다 (아이폰은 누른 직후에만 공유 창을 열 수 있다)
  useEffect(() => {
    let url = "";
    let alive = true;
    const t = cardText(rec, { nickname, showDistance });
    drawCard(t)
      .then((blob) => {
        if (!alive) return;
        url = URL.createObjectURL(blob);
        const alt = [t.nickname, `프리킥 ${t.speed} km/h`, t.grade, t.distance && `거리 ${t.distance}`, t.date].filter(Boolean).join(", ");
        setCard({ file: new File([blob], NAME, { type: "image/png" }), url, alt });
      })
      .catch(() => alive && setMsg("카드를 만들지 못했어요. 다시 열어 주세요."));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [rec, nickname, showDistance]);

  const canShare = !!card && typeof navigator.canShare === "function" && navigator.canShare({ files: [card.file] });

  const share = async () => {
    if (!card) return;
    setMsg(null);
    try {
      await navigator.share({ files: [card.file] });
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setMsg("공유 창을 열지 못했어요. 이미지로 저장해 주세요.");
    }
  };

  const save = () => {
    if (!card) return;
    const a = document.createElement("a");
    a.href = card.url;
    a.download = NAME;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <ThumbScreen
      back={{ label: "내 기록", onClick: onClose }}
      top={<h1 className="text-[26px] font-bold leading-tight">공유 카드</h1>}
      dock={
        <>
          {msg && <p role="alert" className="px-1 text-sm text-orange-200">{msg}</p>}
          {canShare ? (
            <DockRow>
              <button type="button" onClick={save} className={btnSecondary}>
                <Download size={18} /> 저장
              </button>
              <button type="button" onClick={() => void share()} className={btnPrimary}>
                <Share2 size={18} /> 공유하기
              </button>
            </DockRow>
          ) : (
            <button type="button" disabled={!card} onClick={save} className={btnPrimary}>
              {card ? <Download size={18} /> : <Loader2 size={18} className="animate-spin" />} 이미지 저장
            </button>
          )}
        </>
      }
      below={
        <div className="flex flex-col gap-2.5">
          <label className="flex items-center gap-3 text-sm text-gray-300">
            <span className="shrink-0">별명 (선택)</span>
            {/* 글자 16px: 아이폰이 입력할 때 화면을 확대하지 않게 */}
            <input
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              maxLength={NICKNAME_MAX}
              autoComplete="off"
              placeholder="비워 두면 안 보여요"
              className="h-11 min-w-0 flex-1 rounded-xl bg-white/[0.09] px-3 text-base text-chalk placeholder:text-gray-500"
            />
          </label>
          {rec.distM !== null && (
            <label className="flex min-h-11 items-center gap-3 text-sm text-gray-300">
              <input type="checkbox" checked={showDistance} onChange={(e) => setShowDistance(e.target.checked)} className="size-5 accent-[var(--color-ball)]" />
              거리도 보여 주기
            </label>
          )}
          <p className="break-keep px-1 text-xs leading-snug text-gray-400">위 그림에 보이는 것만 나가요. 한 번 보낸 이미지는 되돌릴 수 없어요.</p>
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 items-center justify-center">
        {/* eslint-disable-next-line @next/next/no-img-element -- 이 기기에서 만든 blob 이미지 */}
        {card && <img src={card.url} alt={card.alt} className="max-h-full max-w-full rounded-2xl object-contain" />}
      </div>
    </ThumbScreen>
  );
}
