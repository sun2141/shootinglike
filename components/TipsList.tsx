/** 번호가 세로 점선으로 이어진 요령 목록 (촬영 안내, 내 폰 확인). 세로가 짧은 폰에서는 두 칸씩 — 위의 버튼이 밀려 올라가지 않게 */
export function TipsList({ tips }: { tips: readonly { title: string; text: string }[] }) {
  return (
    <ol className="panel relative flex shrink-0 flex-col gap-[clamp(5px,0.9dvh,14px)] rounded-2xl px-4 py-[clamp(8px,1.2dvh,16px)] short:grid short:grid-cols-2 short:gap-x-3 short:gap-y-2 short:px-3">
      {tips.map((t, i) => (
        <li key={t.title} className="relative flex gap-3 short:gap-2">
          {i < tips.length - 1 && <span className="absolute left-[12px] top-7 h-[calc(100%-14px)] border-l border-dotted border-ball/50 short:hidden" aria-hidden />}
          <span className="flex size-[25px] shrink-0 short:size-5 short:text-[11px] items-center justify-center rounded-full border border-ball/40 bg-ball/15 text-[13px] font-bold text-ball" aria-hidden>
            {i + 1}
          </span>
          <span className="min-w-0">
            <span className="block text-[15px] font-bold leading-snug short:text-[13px]">{t.title}</span>
            <span className="block break-keep text-xs leading-snug short:text-[11px] text-gray-400">{t.text}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
