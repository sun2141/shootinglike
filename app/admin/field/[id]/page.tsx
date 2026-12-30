"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ChevronDown, Delete, Film, Loader2, Play, Settings2 } from "lucide-react";
import { AskAI, PasteSpeed } from "@/components/admin/AskAI";
import { errColor, ErrorPlot, FieldSummary, MethodCompare, signed, SyncNote } from "@/components/admin/field";
import { LabError, LabHead, LabPage } from "@/components/admin/lab";
import { readCaptureInfo } from "@/lib/capture-info";
import { blindPrompt, reviewPrompt } from "@/lib/cross-check";
import { errOf, fieldHome, liveKicks, matchVideos, METHOD_KO, methodStats, MPH, statsOf, type Kick, type Session } from "@/lib/field";
import { addKick, heldVideo, holdVideo, patchKick, saveSession, syncField, useField } from "@/lib/field-client";

/** 현장 하나: '숫자 넣기'(찰 때마다) 와 '영상과 견주기'(끝나고) */

const time = (iso: string) => new Date(iso).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
const inUnit = (kmh: number, s: Session) => Math.round(s.unit === "mph" ? kmh / MPH : kmh);
const unitName = (s: Session) => (s.unit === "mph" ? "mph" : "km/h");

export default function FieldSession() {
  const { id } = useParams<{ id: string }>();
  const all = useField();
  const s = all?.find((x) => x.id === id && !x.del);
  const [picked, setPicked] = useState<"enter" | "compare" | null>(null);
  const [setup, setSetup] = useState(false);
  useEffect(() => {
    void syncField();
  }, []);
  if (!s)
    return (
      <LabPage>
        <LabHead href="/admin/field" back="현장 기록" title="현장 기록" />
        {all ? <LabError>이 기록을 찾지 못했어요. 다른 기기에서 넣었다면 인터넷이 되는지 확인해 주세요.</LabError> : <Loader2 className="mx-auto my-8 animate-spin text-gray-400" aria-label="불러오는 중" />}
      </LabPage>
    );
  // 아직 잰 영상이 없으면 현장에 있는 것으로 보고 숫자 넣기부터
  const tab = picked ?? (s.kicks.some((k) => k.app) ? "compare" : "enter");
  return (
    <LabPage>
      <LabHead {...fieldHome(s.practice)} title={s.title} />
      <div className="-mt-3 flex flex-col gap-3">
        {s.practice && <p className="rounded-xl bg-[#ffc53d]/15 px-3 py-2 text-[13px] text-[#ffc53d]">연습이에요. 실제 기록과 정확도에는 들어가지 않아요.</p>}
        <SyncNote />
        <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
          {(["enter", "compare"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={tab === t} onClick={() => setPicked(t)} className={`min-h-12 rounded-xl text-[15px] font-bold ${tab === t ? "bg-white text-black" : "border border-white/20 text-gray-300"}`}>
              {t === "enter" ? "숫자 넣기" : "영상과 견주기"}
            </button>
          ))}
          <button type="button" aria-label="현장 설정" aria-expanded={setup} onClick={() => setSetup(!setup)} className="flex min-h-12 w-12 items-center justify-center rounded-xl border border-white/20 text-gray-300">
            <Settings2 size={20} />
          </button>
        </div>
      </div>
      {setup && <Setup s={s} onClose={() => setSetup(false)} />}
      {tab === "enter" ? <Enter s={s} /> : <Compare s={s} />}
    </LabPage>
  );
}

function Setup({ s, onClose }: { s: Session; onClose: () => void }) {
  const router = useRouter();
  const [ask, setAsk] = useState(false);
  const field = "min-h-12 w-full rounded-xl border border-white/20 bg-[#161616] px-3 text-base";
  const set = (p: Partial<Session>) => void saveSession({ ...s, ...p });
  return (
    <section className="glass-card flex flex-col gap-3 p-4 text-[13px] text-gray-400">
      <label className="flex flex-col gap-1">
        이름
        <input className={`${field} text-white`} defaultValue={s.title} onBlur={(e) => e.target.value.trim() && e.target.value !== s.title && set({ title: e.target.value.trim() })} />
      </label>
      <label className="flex flex-col gap-1">
        스피드건 기종
        <input className={`${field} text-white`} defaultValue={s.gun} placeholder="예: Bushnell, Pocket Radar" onBlur={(e) => e.target.value !== s.gun && set({ gun: e.target.value.trim() })} />
      </label>
      <label className="flex flex-col gap-1">
        스피드건 위치
        <select className={`${field} text-white`} value={s.aim} onChange={(e) => set({ aim: e.target.value as Session["aim"] })}>
          <option value="line">공 바로 뒤나 골대 쪽 (나란히)</option>
          <option value="side">옆에서 비스듬히</option>
        </select>
        {s.aim === "side" && <span className="text-[#ffc53d]">비스듬히 재면 실제보다 낮게 나와요(20도면 약 6%). 전체 정확도에는 넣지 않아요.</span>}
      </label>
      <label className="flex flex-col gap-1">
        기록 종류
        <select className={`${field} text-white`} value={s.practice ? "practice" : "real"} onChange={(e) => set({ practice: e.target.value === "practice" })}>
          <option value="real">실제 기록</option>
          <option value="practice">연습 (정확도에 넣지 않음)</option>
        </select>
      </label>
      <div className="grid grid-cols-3 gap-2">
        <label className="flex flex-col gap-1">
          단위
          <select className={`${field} text-white`} value={s.unit} onChange={(e) => set({ unit: e.target.value as Session["unit"] })}>
            <option value="kmh">km/h</option>
            <option value="mph">mph</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          골대
          <select className={`${field} text-white`} value={s.goalKind} onChange={(e) => set({ goalKind: e.target.value as Session["goalKind"] })}>
            <option value="adult">성인</option>
            <option value="youth">유소년</option>
            <option value="futsal">풋살</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          공
          <select className={`${field} text-white`} value={s.ball} onChange={(e) => set({ ball: e.target.value as Session["ball"] })}>
            <option value="5">5호</option>
            <option value="4">4호</option>
            <option value="3">3호</option>
          </select>
        </label>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => {
            if (!ask) return setAsk(true);
            set({ del: true });
            router.push(fieldHome(s.practice).href);
          }}
          className="min-h-12 flex-1 rounded-xl border border-red-300/40 text-sm font-bold text-red-300"
        >
          {ask ? "정말 지우기" : s.practice ? "이 연습 지우기" : "이 현장 지우기"}
        </button>
        <button type="button" onClick={onClose} className="min-h-12 flex-1 rounded-xl bg-white text-sm font-bold text-black">
          닫기
        </button>
      </div>
    </section>
  );
}

function Enter({ s }: { s: Session }) {
  const [v, setV] = useState("");
  const [error, setError] = useState<string | null>(null);
  const kicks = liveKicks(s);
  const last = kicks.at(-1);
  const save = (gun: number | null) => {
    if (gun !== null && (gun < 15 || gun > 200)) return setError("15~200 km/h 사이인지 확인해 주세요.");
    setError(addKick(s.id, gun) ? null : "저장하지 못했어요. 폰 저장 공간을 확인해 주세요.");
    setV("");
    navigator.vibrate?.(30);
  };
  const press = (k: string) => {
    setError(null);
    setV((o) => (k === "del" ? o.slice(0, -1) : o.length >= 3 ? o : o === "0" ? k : o + k));
  };
  const key = "flex h-[min(4.25rem,9dvh)] items-center justify-center rounded-2xl bg-white/10 text-2xl font-bold active:bg-white/25";
  return (
    <section className="flex flex-col gap-3">
      <div className="flex min-h-11 items-center justify-between gap-3">
        {last ? (
          <>
            <p className="text-sm text-gray-300" aria-live="polite">
              킥 {kicks.length}: <b className="text-white">{last.gun === null ? "못 읽음" : `${inUnit(last.gun, s)} ${unitName(s)}`}</b> 저장됨 <span className="text-gray-400">{time(last.at)}</span>
            </p>
            <button type="button" onClick={() => patchKick(s.id, last.id, { del: true })} className="min-h-11 shrink-0 px-2 text-sm text-gray-300 underline">
              지우기
            </button>
          </>
        ) : (
          <p className="text-sm text-gray-400">찰 때마다 스피드건 숫자를 넣고 저장해요.</p>
        )}
      </div>
      <div className="flex items-baseline justify-center gap-2 rounded-2xl border border-white/15 bg-black/40 py-3">
        <span className="text-sm text-gray-400">킥 {kicks.length + 1}</span>
        <span className={`font-mono text-6xl font-black leading-none ${v ? "text-[#39FF14]" : "text-gray-600"}`}>{v || "0"}</span>
        <span className="text-gray-400">{unitName(s)}</span>
      </div>
      {error && <p className="text-center text-[13px] text-red-300">{error}</p>}
      <div className="grid grid-cols-3 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((k) => (
          <button key={k} type="button" className={key} onClick={() => press(k)}>
            {k}
          </button>
        ))}
        <button type="button" className={`${key} text-base`} onClick={() => save(null)}>
          못 읽음
        </button>
        <button type="button" className={key} onClick={() => press("0")}>
          0
        </button>
        <button type="button" className={key} aria-label="한 글자 지우기" onClick={() => press("del")}>
          <Delete size={24} />
        </button>
      </div>
      <button type="button" disabled={!v} onClick={() => save(Math.round(Number(v) * (s.unit === "mph" ? MPH : 1) * 10) / 10)} className="min-h-16 rounded-2xl bg-[var(--color-neon-green)] text-lg font-extrabold text-black active:scale-[0.98] disabled:opacity-40">
        저장
      </button>
    </section>
  );
}

function Compare({ s }: { s: Session }) {
  const kicks = liveKicks(s);
  const st = statsOf(s.kicks);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const no = (id: string) => `킥 ${kicks.findIndex((k) => k.id === id) + 1}`;

  const pickMany = async (list: File[]) => {
    if (!list.length) return;
    setBusy(true);
    const infos = await Promise.all(list.map((f) => readCaptureInfo(f).then((c) => c.shotAt, () => null)));
    const want = kicks.filter((k) => !k.app);
    // 이미 잰 킥도 시각 순서를 정하는 데는 쓴다 (그 영상을 다음 킥 것으로 보지 않게)
    const m = matchVideos(kicks, infos.flatMap((at, i) => (at === null ? [] : [{ i, at }])));
    let n = 0;
    for (const k of want) {
      const i = m.get(k.id);
      if (i === undefined) continue;
      holdVideo(k.id, list[i]);
      patchKick(s.id, k.id, { video: { name: list[i].name, at: new Date(infos[i]!).toISOString() } });
      n++;
    }
    const used = new Set(m.values());
    const left = list.length - used.size;
    setNote(`${n}개를 킥과 짝지었어요.${left ? ` ${left}개는 찍은 시각이 없거나 안 맞아서, 킥을 눌러 영상을 직접 골라 주세요.` : ""}`);
    setBusy(false);
  };
  const next = kicks.find((k) => !k.app && !k.out && heldVideo(k.id));
  if (!kicks.length) return <p className="glass-card p-4 text-sm text-gray-400">먼저 숫자를 넣어 주세요. 킥이 생기면 여기서 영상과 견줘요.</p>;
  return (
    <>
      <section className="glass-card flex flex-col gap-3 p-4">
        <FieldSummary s={st} />
        <ErrorPlot s={st} label={no} />
        <MethodCompare m={methodStats(s.kicks)} />
      </section>
      {next && (
        <Link href={`/analyze/freekick?field=${s.id}&kick=${next.id}`} className="flex min-h-16 items-center justify-center gap-2 rounded-2xl bg-[var(--color-neon-green)] text-lg font-extrabold text-black active:scale-[0.98]">
          <Play size={20} /> {no(next.id)}부터 이어서 재기
        </Link>
      )}
      {(st.waiting > 0 || kicks.some((k) => !k.app)) && (
        <label className={`flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-2xl text-[15px] font-bold active:scale-[0.98] ${next ? "border border-white/20" : "bg-[var(--color-neon-green)] text-black"}`}>
          {busy ? <Loader2 size={18} className="animate-spin" /> : <Film size={18} />} 영상 한꺼번에 고르기
          <input
            type="file"
            accept="video/*"
            multiple
            className="sr-only"
            onChange={(e) => {
              const l = [...(e.target.files ?? [])];
              e.target.value = "";
              void pickMany(l);
            }}
          />
        </label>
      )}
      {note && <p className="-mt-2 text-[13px] text-gray-300">{note}</p>}
      <section className="flex flex-col gap-2.5">
        <h2 className="font-semibold">킥 {kicks.length}개</h2>
        <div className="glass-card divide-y divide-white/10 overflow-hidden">
          {kicks.map((k, i) => (
            <Row key={k.id} s={s} k={k} n={i + 1} open={open === k.id} onOpen={() => setOpen(open === k.id ? null : k.id)} />
          ))}
        </div>
      </section>
      {st.n >= 3 && (
        <section className="flex flex-col gap-2.5">
          <h2 className="font-semibold">오차의 원인을 다른 AI에게 묻기</h2>
          <AskAI prompt={reviewPrompt(s)} />
        </section>
      )}
    </>
  );
}

function Row({ s, k, n, open, onOpen }: { s: Session; k: Kick; n: number; open: boolean; onOpen: () => void }) {
  const router = useRouter();
  const e = errOf(k);
  const [who, setWho] = useState("ChatGPT");
  const [ask, setAsk] = useState(false);
  const small = "flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-white/20 px-3 text-sm font-semibold";
  const measure = (f: File) => {
    holdVideo(k.id, f);
    router.push(`/analyze/freekick?field=${s.id}&kick=${k.id}`);
  };
  const app = k.app;
  return (
    <div className={k.out ? "opacity-60" : ""}>
      <button type="button" aria-expanded={open} onClick={onOpen} className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left hover:bg-white/5">
        <span className="w-6 shrink-0 text-center font-mono text-sm text-gray-400">{n}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">
            스피드건 {k.gun === null ? "못 읽음" : inUnit(k.gun, s)}
            {app && <span className="text-gray-300">, 앱 {app.kmh ? `${app.grade === "rough" ? "약 " : ""}${inUnit(app.kmh, s)}` : "못 잼"}</span>}
          </span>
          <span className="block truncate text-[13px] text-gray-400">{k.out ? "비교에서 뺌" : app ? (app.kmh ? time(k.at) : app.why) : heldVideo(k.id) ? `영상 준비됨${k.video?.at ? `, ${time(k.video.at)}에 찍음` : ""}` : `${time(k.at)}, 영상을 골라 주세요`}</span>
        </span>
        {e !== null && <span className={`font-mono text-[17px] font-bold ${errColor(e)}`}>{signed(e)}</span>}
        <ChevronDown size={16} className={`shrink-0 text-gray-400 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="flex flex-col gap-3 px-4 pb-4">
          <div className="grid grid-cols-2 gap-2">
            {heldVideo(k.id) ? (
              <button type="button" onClick={() => router.push(`/analyze/freekick?field=${s.id}&kick=${k.id}`)} className={`${small} bg-white text-black`}>
                <Play size={15} /> {app ? "다시 재기" : "재기"}
              </button>
            ) : (
              <label className={`${small} cursor-pointer bg-white text-black`}>
                <Film size={15} /> {app ? "다시 재기" : "영상 고르기"}
                <input type="file" accept="video/*" className="sr-only" onChange={(ev) => ev.target.files?.[0] && measure(ev.target.files[0])} />
              </label>
            )}
            <label className={`${small} text-gray-300`}>
              스피드건
              <input
                key={k.gun}
                type="number"
                inputMode="decimal"
                defaultValue={k.gun === null ? "" : inUnit(k.gun, s)}
                onBlur={(ev) => {
                  const raw = Number(ev.target.value);
                  const g = raw * (s.unit === "mph" ? MPH : 1);
                  if (ev.target.value && g >= 15 && g <= 200 && raw !== (k.gun === null ? NaN : inUnit(k.gun, s))) patchKick(s.id, k.id, { gun: Math.round(g * 10) / 10 });
                }}
                className="w-14 bg-transparent text-center font-mono text-base text-white underline"
              />
            </label>
            <button type="button" onClick={() => patchKick(s.id, k.id, { out: !k.out })} className={`${small} text-gray-300`}>
              {k.out ? "비교에 넣기" : "비교에서 빼기"}
            </button>
            <button type="button" onClick={() => (ask ? patchKick(s.id, k.id, { del: true }) : setAsk(true))} className={`${small} text-red-300`}>
              {ask ? "정말 지우기" : "킥 지우기"}
            </button>
          </div>
          {app?.kmh && (
            <div className="flex flex-col gap-2 rounded-xl bg-white/5 p-3">
              <h3 className="text-sm font-semibold">교차 검증</h3>
              <dl className="grid grid-cols-[1fr_auto_auto] gap-x-3 gap-y-1 text-sm">
                <Line label={`앱 (${app.lo && app.hi ? `${inUnit(app.lo, s)}~${inUnit(app.hi, s)}` : "범위 없음"})`} v={app.kmh} gun={k.gun} s={s} />
                {app.by?.arrival && <Line label={`앱, ${METHOD_KO[app.by.used === "arrival" ? "flight" : "arrival"]}`} v={app.by.used === "arrival" ? app.by.flight : app.by.arrival} gun={k.gun} s={s} />}
                {k.alt && <Line label="앱, 골대 없이 계산" v={k.alt} gun={k.gun} s={s} />}
                {k.ai && <Line label={k.ai.who} v={k.ai.kmh} gun={k.gun} s={s} />}
              </dl>
              {k.shot && (
                <>
                  <p className="text-[13px] text-gray-400">같은 공 좌표를 다른 AI가 따로 계산하게 해요. 앱과 스피드건의 답은 알려 주지 않아요.</p>
                  <AskAI prompt={blindPrompt(k.shot)} onAsk={setWho} />
                  <PasteSpeed onSpeed={(kmh) => patchKick(s.id, k.id, { ai: { who, kmh } })} />
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Line({ label, v, gun, s }: { label: string; v: number; gun: number | null; s: Session }) {
  const e = gun ? v / gun - 1 : null;
  return (
    <>
      <dt className="text-gray-300">{label}</dt>
      <dd className="text-right font-mono font-bold">{inUnit(v, s)}</dd>
      <dd className={`text-right font-mono ${e === null ? "text-gray-400" : errColor(e)}`}>{signed(e)}</dd>
    </>
  );
}
