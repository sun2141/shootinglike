/** 번호가 세로 점선으로 이어진 요령 목록 (촬영 안내, 내 폰 확인) */
export function TipsList({ tips }: { tips: readonly { title: string; text: string }[] }) {
  return (
    <ol className="panel relative flex shrink-0 flex-col gap-[clamp(6px,1.5dvh,14px)] rounded-2xl px-4 py-[clamp(10px,1.8dvh,16px)]">
      {tips.map((t, i) => (
        <li key={t.title} className="relative flex gap-3">
          {i < tips.length - 1 && <span className="absolute left-[12px] top-7 h-[calc(100%-14px)] border-l border-dotted border-ball/50" aria-hidden />}
          <span className="flex size-[25px] shrink-0 items-center justify-center rounded-full border border-ball/40 bg-ball/15 text-[13px] font-bold text-ball" aria-hidden>
            {i + 1}
          </span>
          <span className="min-w-0">
            <span className="block text-[15px] font-bold leading-snug">{t.title}</span>
            <span className="block break-keep text-xs leading-snug text-gray-400">{t.text}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
