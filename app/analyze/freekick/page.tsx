"use client";

/**
 * 대각선 뒤에서 찍은 프리킥 측정 (베타).
 * 영상은 이 기기에서만 분석한다 — 서버로 보내는 것은 없다 (트래픽·서버 비용 0).
 * 사용자가 장면을 고르면 골대는 자동으로 찾는다(lib/rearview/goal-detect). 못 찾을 때만 네 모서리를 직접 찍는다.
 * 공을 찍으면 나머지(킥 순간·공 추적·3D 궤적)는 자동.
 * 점 찍기: 누른 곳에 점이 생기고, 누른 채 움직이면 점이 손가락보다 느리게(FINE) 따라온다 — 확대경을 보며 맞춘다.
 * 영상은 두 손가락 또는 확대 버튼으로 키울 수 있고, 키운 상태에서 빈 곳을 끌면 화면이 움직인다.
 * 골대가 화면 밖으로 잘리거나 가려졌으면 그 모서리는 '보이는 끝'을 찍거나 건너뛴다 —
 * 기둥 하나가 땅부터 꼭대기까지 보이고 크로스바가 조금 보이면 계산한다 (범위가 넓어진다).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, EyeOff, ImageIcon, Info, Loader2, Pencil, RotateCcw, Scissors, Share2, Trophy, Undo2, X, ZoomIn, ZoomOut } from "lucide-react";
import { GoalMap } from "@/components/GoalMap";
import { ShotTips } from "@/components/ShootingGuide";
import { RearGuideDiagram } from "@/components/RearGuideDiagram";
import { QuickRow } from "@/components/QuickRow";
import { useBest, useMember } from "@/components/useMember";
import { AdviceLine } from "@/components/AdviceLine";
import { ThumbScreen, DockRow, btnPrimary, btnSecondary, btnTall } from "@/components/thumb/ThumbScreen";
import { FitBox } from "@/components/thumb/FitBox";
import { analyzeRearview, type RearviewResult } from "@/lib/rearview/analyze";
import { CORNER_STEPS, EDGE_STEPS, GOAL_TOO_LITTLE, goalHeightPx, goalInput, goalSides, goalTapsOk, type GoalMode } from "@/lib/rearview/goal-taps";
import { VideoFrameSource, processingSize, seekFrame } from "@/lib/rearview/browser";
import { GOALS, type GoalKind } from "@/lib/rearview/camera";
import { fitTappedBall } from "@/lib/rearview/track";
import { detectGoalOnCanvas } from "@/lib/rearview/goal-detect";
import { drawResult, resultCrop, shareImage } from "@/lib/rearview/result-image";
import { captureLabel, readCaptureInfo, type CaptureInfo } from "@/lib/capture-info";
import { chooseLens, lensKey, loadProfiles, type LensChoice } from "@/lib/lens/profile";
import { useVideoErrorRetry, useVideoWakeup, videoUrlFor } from "@/lib/ios-video";
import { adviceOf, type Look } from "@/lib/precheck";
import { lookAtUrl } from "@/lib/precheck/browser";
import { byMethod, fieldHome, MPH, type Kick, type Session, type Shot } from "@/lib/field";
import { dropVideo, heldVideo, patchKick, readField, saveMeasured } from "@/lib/field-client";
import { askToSave, dropFreekickRecord, dropLocalBest, keepLocalBest, memberMark, newRecordKey, saveFreekickRecord, saveLater, syncMyRecords, type Attempt, type FreekickRecord, type SaveState } from "@/lib/my-records";
import { SaveStrip } from "./SaveStrip";

const BALLS = [
  { id: "5", label: "5호 (중학생 이상)", m: 0.22 },
  { id: "4", label: "4호 (초등 고학년)", m: 0.205 },
  { id: "3", label: "3호 (초등 저학년)", m: 0.185 },
] as const;
/** 결과 '참고' — 폰 화각을 무엇으로 정했나 */
const LENS_NOTE: Record<LensChoice["basis"], string> = {
  measured: "내 폰에서 잰 화각으로 계산했어요.",
  near: "내 폰에서 잰 화각을 썼지만, 잴 때와 해상도나 fps 설정이 달라서 범위를 넓게 잡았어요. 같은 설정으로 다시 재면 더 정확해져요.",
  meta: "영상에 적힌 렌즈 배율로 화각을 어림했어요. 1배로 찍으면 더 정확해요.",
  crop: "옆이 잘린 영상이라 잘린 만큼 맞춰 계산했어요. 자르지 않은 원본으로 재면 더 정확해요.",
  default: "‘추정’은 폰 카메라의 화각을 몰라 보통 폰 값으로 계산했다는 뜻이에요. 폰에 따라 10%쯤 다를 수 있어요. A4 종이를 한 번 찍어 재 두면 줄어들어요.",
};
const LENS_ASK = "이 영상에는 폰 기종이 없어서 보통 폰 화각으로 계산했어요. 내 폰으로 찍었다면 아래를 눌러 주세요. 재 둔 화각으로 다시 계산해요.";
const GOAL_LABEL: Record<GoalKind, string> = {
  adult: "성인 골대 (가로 7.32 m)",
  youth: "유소년 골대 (가로 5 m)",
  futsal: "풋살 골대 (가로 3 m)",
};

type Phase = "pick" | "mark" | "running" | "result";
/** 점 찍기 단계: 장면 고르기 → 골대 → 공 → 확인 */
type Stage = "scene" | "goal" | "ball" | "check";
const STAGES: { id: Stage; label: string }[] = [
  { id: "scene", label: "장면" },
  { id: "goal", label: "골대" },
  { id: "ball", label: "공" },
  { id: "check", label: "확인" },
];
/** 한 장면씩 넘길 때의 간격 (초) — 영상 fps 를 몰라도 30fps 한 장면 */
const FRAME_STEP = 1 / 30;
type Pt = [number, number];
type Mode = GoalMode;
/** 점 옮기기 감도: 손가락이 1 움직이면 점은 이만큼 (작을수록 정밀) */
const FINE = 0.35;
/** 이미 찍은 점을 잡는 거리 (화면 px) */
const GRAB_PX = 34;
const ZOOMS = [1, 2, 3, 4];
type View = { z: number; tx: number; ty: number };

const MAX_FILE = 300 * 1024 * 1024;
/** 내 최고 기록 (이 기기에만) */

/** 결과 그림용: 영상을 t 로 옮겨 처리 해상도로 한 장 뜬다 */
async function snapAt(v: HTMLVideoElement, t: number): Promise<HTMLCanvasElement | null> {
  const p = processingSize(v);
  // 탐색 뒤 새 그림이 올라올 때까지 기다린다 (안드로이드는 'seeked' 직후엔 앞 장면이 그려지기도 한다)
  await seekFrame(v, t);
  const c = document.createElement("canvas");
  c.width = p.width;
  c.height = p.height;
  c.getContext("2d")?.drawImage(v, 0, 0, p.width, p.height);
  return c;
}

/** 점을 고쳐 다시 재니 기록으로 칠 수 없게 된 킥 */
type Dropped = { drop: true; clientKey: string };

export default function FreekickPage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const loupeRef = useRef<HTMLCanvasElement>(null);
  const resultRef = useRef<HTMLCanvasElement>(null);
  const frameCanvas = useRef<HTMLCanvasElement | null>(null);
  /** 측정 시작 때의 장면 (결과 그림용) — 분석 중 탐색으로 frameCanvas 가 바뀌므로 따로 둔다 */
  const tapCanvas = useRef<HTMLCanvasElement | null>(null);
  /** 결과: 내 최고 기록 (이번 결과 전 값)과 이번이 새 기록인지 */
  const [best, setBest] = useState<{ prev: number | null; isNew: boolean } | null>(null);
  /** 결과의 '참고' 펼침 */
  const [showNote, setShowNote] = useState(false);
  const [sharing, setSharing] = useState(false);
  const phaseRef = useRef<Phase>("pick");
  // 회원이면 다른 기기에서 세운 최고 기록도 '내 최고' 비교에 쓰도록 폰 기록을 맞춘다
  const attempt = useRef<Attempt | null>(null);
  const openedAs = useRef<string | null>(null);
  /** 기록 맞추기·저장·지우기를 차례로 보낸다 — 먼저 보낸 것이 늦게 닿아 지운 기록을 되살리지 않게 */
  const sending = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    openedAs.current = memberMark();
    sending.current = syncMyRecords(() => attempt.current);
  }, []);
  /** 이번 결과를 '내 기록' 에 저장한 상태 (ask: 비회원에게 가입을 권할 때의 이 폰 최고 기록) */
  const [saving, setSaving] = useState<{ rec: FreekickRecord | Dropped; state: SaveState | "saving"; ask: number | null } | null>(null);
  const save = async (rec: FreekickRecord | Dropped, ask: number | null) => {
    setSaving({ rec, state: "saving", ask });
    const job = sending.current.then(() => ("drop" in rec ? dropFreekickRecord(openedAs.current, rec.clientKey) : saveFreekickRecord(openedAs.current, rec)));
    // 지웠으면 남은 서버 최고로 이 폰의 최고를 다시 맞춘다
    sending.current = "drop" in rec ? job.then((state) => (state === "saved" ? syncMyRecords(() => attempt.current) : null)) : job;
    const state = await job;
    setSaving((s) => (s?.rec === rec ? { rec, state, ask } : s));
  };

  const [phase, setPhase] = useState<Phase>("pick");
  // 회원에게는 볼 때마다 같은 촬영 안내를 접어 두고, 누르면 펼친다
  const member = useMember();
  const myBest = useBest();
  const [guideOpen, setGuideOpen] = useState(false);
  const showGuide = member === null || guideOpen;
  const [url, setUrl] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [tapTime, setTapTime] = useState(0);
  /** 0~3 골대 차례(안 보이면 null), 4 공 */
  const [pts, setPts] = useState<(Pt | null)[]>([]);
  const [modes, setModes] = useState<Mode[]>([]);
  /** 지금 찍을 골대 차례를 모서리로 찍는지, 보이는 끝으로 찍는지 */
  const [stepMode, setStepMode] = useState<"corner" | "edge">("corner");
  const [stage, setStage] = useState<Stage>("scene");
  /** 골대 차례에서 '이 모서리가 안 보여요' 를 눌러 고르는 중 */
  const [hiddenAsk, setHiddenAsk] = useState(false);
  /** 골대가 안 보인다고 했다 → 골대 대신 '공이 날아간 쪽'(aim) 하나만 받는다 */
  const [noGoal, setNoGoal] = useState(false);
  const [aim, setAim] = useState<Pt | null>(null);
  const [ballD, setBallD] = useState<number | null>(null);
  const [ballScale, setBallScale] = useState(1);
  const [goalKind, setGoalKind] = useState<GoalKind>("adult");
  const [ballId, setBallId] = useState<(typeof BALLS)[number]["id"]>("5");
  /** 점 옮기는 중: 누른 손가락 위치(sx,sy)와 그때 점 위치(px,py)에서 FINE 배로 따라간다 */
  const [drag, setDrag] = useState<{ idx: number; x: number; y: number; sx: number; sy: number; px: number; py: number } | null>(null);
  /** 확대경에 보일 곳 (처리 좌표). 점을 옮기는 동안 + 찍은 뒤 잠깐 */
  const [loupe, setLoupe] = useState<Pt | null>(null);
  /** 확대경을 왼쪽 위에 (점이 화면 오른쪽 반이면). 손가락에 안 가리게 */
  const [loupeLeft, setLoupeLeft] = useState(false);
  const loupeTimer = useRef<number | null>(null);
  /** 영상 확대·이동 (상자 안 px) */
  const [view, setView] = useState<View>({ z: 1, tx: 0, ty: 0 });
  const boxRef = useRef<HTMLDivElement>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<
    | { kind: "pinch"; d0: number; z0: number; cx: number; cy: number; tx0: number; ty0: number }
    | { kind: "press"; sx: number; sy: number; tx0: number; ty0: number; p: Pt; moved: boolean }
    | { kind: "done" }
    | null
  >(null);
  /** 골대 자동 찾기: sure 확실(묻지 않고 넘어감) · ask 찾았지만 맞는지 묻는 중 · ok 사용자가 맞다고 함 · failed 못 찾음 · manual 직접 찍기로 함 */
  const [autoGoal, setAutoGoal] = useState<"sure" | "ask" | "ok" | "failed" | "manual" | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [progress, setProgress] = useState<{ stage: string; p: number }>({ stage: "", p: 0 });
  const [result, setResult] = useState<RearviewResult | null>(null);
  /** 기기마다 결과가 다를 때 비교용 진단 (참고 → '진단 정보 복사') */
  const [diag, setDiag] = useState("");
  const [diagCopied, setDiagCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 어떤 폰·렌즈로 찍었나 (파일 머리만 읽음). 재 둔 화각(/phone-check)을 이 영상에 써도 되는지 정한다 */
  const [capture, setCapture] = useState<CaptureInfo | null>(null);
  const captureFor = useRef<File | null>(null);
  /** 고르자마자 하는 검사: undefined 보는 중 · null 못 봄 */
  const [look, setLook] = useState<Look | null | undefined>(undefined);
  /** 현장 기록(/admin/field)에서 온 킥이면 결과를 그 킥에 적고 스피드건과 견준다 */
  const [field, setField] = useState<{ s: Session; k: Kick } | null>(null);
  /** 골대 없이 한 번 더 잰 값 (교차 검증) */
  const [alt, setAlt] = useState<number | "running" | "none" | null>(null);
  /** 이번 계산에 쓴 화각의 근거 */
  const [lens, setLens] = useState<LensChoice | null>(null);

  // 아이폰: 길게 누르면 뜨는 선택·복사 메뉴, 사진 속 물체 들어올리기(장애물이 선택됨)를 막는다.
  // React 의 터치 이벤트는 passive 라 preventDefault 가 안 먹으므로 직접 단다.
  useEffect(() => {
    const el = boxRef.current;
    if (!el || phase !== "mark") return;
    const stop = (e: Event) => {
      if (e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchstart", stop, { passive: false });
    el.addEventListener("touchmove", stop, { passive: false });
    el.addEventListener("contextmenu", stop);
    el.addEventListener("selectstart", stop);
    return () => {
      el.removeEventListener("touchstart", stop);
      el.removeEventListener("touchmove", stop);
      el.removeEventListener("contextmenu", stop);
      el.removeEventListener("selectstart", stop);
    };
  }, [phase, url]);

  /** 단계를 옮길 때마다 영상 확대는 원래대로 (골대 보던 확대로 공을 찾지 않게) */
  const goStage = (st: Stage) => {
    setStage(st);
    setView({ z: 1, tx: 0, ty: 0 });
  };

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  // 아이폰에서 사진첩 영상이 검게 남을 때 깨우기 · 오류면 형식 바꿔 한 번 더
  useVideoWakeup(videoRef, url);
  const retryVideo = useVideoErrorRetry();
  const onVideoError = () => {
    const ok = retryVideo(captureFor.current, (u) =>
      setUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return u;
      }),
    );
    if (!ok) setError("이 영상을 열지 못했어요. 사진첩에서 다른 영상을 고르거나, 사파리에서 열어 다시 시도해 주세요.");
  };

  useEffect(() => {
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [url]);

  // 영상이 바뀌면 다른 <video> 로 몇 장면을 미리 본다. 그동안에도 장면을 고르고 넘어갈 수 있다
  useEffect(() => {
    if (!url) return;
    const stop = new AbortController();
    void lookAtUrl(url, stop.signal).then((l) => {
      if (!stop.signal.aborted) setLook(l);
    });
    return () => stop.abort();
  }, [url]);

  const openFile = useCallback((f: File) => {
    if (f.size > MAX_FILE) {
      setError("300MB 이하의 짧은 영상을 골라 주세요 (킥 앞뒤 몇 초면 충분합니다).");
      return;
    }
    attempt.current = null;
    setError(null);
    setResult(null);
    setCapture(null);
    setLook(undefined);
    setAlt(null);
    captureFor.current = f;
    readCaptureInfo(f)
      .then((c) => {
        if (captureFor.current === f) setCapture(c);
      })
      .catch(() => {
        // 촬영 정보를 못 읽어도 측정은 그대로
      });
    setPts([]);
    setModes([]);
    setStepMode("corner");
    goStage("scene");
    setHiddenAsk(false);
    setBallD(null);
    setBallScale(1);
    setAutoGoal(null);
    setView({ z: 1, tx: 0, ty: 0 });
    setUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return videoUrlFor(f);
    });
    setPhase("mark");
  }, []);
  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) openFile(f);
  };

  /** 현장 기록의 킥 열기: 골대·공 크기는 현장 설정대로, 골라 둔 영상이 있으면 바로 연다 */
  const openKick = useCallback(
    (sid: string | null, kid: string | null) => {
      const s = readField().find((x) => x.id === sid);
      const k = s?.kicks.find((x) => x.id === kid);
      if (!s || !k) return;
      setField({ s, k });
      setGoalKind(s.goalKind);
      setBallId(s.ball);
      const f = heldVideo(k.id);
      if (f) openFile(f);
    },
    [openFile],
  );
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    // 첫 그리기가 끝난 뒤에 연다 (이펙트 안에서 바로 상태를 바꾸지 않게)
    if (q.get("field")) queueMicrotask(() => openKick(q.get("field"), q.get("kick")));
  }, [openKick]);

  // 현재 장면을 처리 해상도 캔버스로 (공 원 맞춤용)
  const grabFrame = useCallback(() => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const p = processingSize(v);
    const c = frameCanvas.current ?? document.createElement("canvas");
    frameCanvas.current = c;
    c.width = p.width;
    c.height = p.height;
    c.getContext("2d", { willReadFrequently: true })?.drawImage(v, 0, 0, p.width, p.height);
  }, []);

  const onLoaded = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    setDuration(Number.isFinite(v.duration) ? v.duration : 0);
    const p = processingSize(v);
    setSize({ width: p.width, height: p.height });
    const t = Math.min(0.3, (v.duration || 1) / 4);
    v.currentTime = t;
    setTapTime(t);
  }, []);

  const onSeeked = useCallback(() => {
    grabFrame();
    // 안드로이드는 'seeked' 직후엔 앞 장면이 그려지기도 한다 → 새 그림이 실제로 올라오면 한 번 더 뜬다
    const v = videoRef.current as (HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }) | null;
    v?.requestVideoFrameCallback?.(() => {
      if (phaseRef.current === "mark") grabFrame();
    });
    // 장면을 바꿨으면 공 크기를 새 장면에서 다시 잰다 (분석 중 탐색은 무시)
    if (phaseRef.current === "mark") setBallD(null);
  }, [grabFrame]);

  const seekTo = (t: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    v.currentTime = t;
    setTapTime(t);
  };

  // 공 원 맞춤 (공을 찍었을 때, 장면이 바뀌었을 때)
  const measureBall = useCallback(
    (ball: Pt, goalPts: (Pt | null)[], goalModes: Mode[]) => {
      const c = frameCanvas.current;
      if (!c) return;
      const gh = goalHeightPx(goalPts, goalModes, c.height * 0.15) || c.height * 0.15;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      const fit = fitTappedBall((x, y, n) => ctx.getImageData(x, y, n, n).data, ball, gh, [c.width, c.height]);
      if (fit) {
        setPts((p) => [...p.slice(0, 4), [fit.u, fit.v]]);
        setBallD(fit.d);
      } else {
        setBallD(0.2 * gh); // 못 찾으면 대략값 — 사용자가 크기를 맞춘다
      }
      setBallScale(1);
    },
    [],
  );

  useEffect(() => {
    if (pts.length === 5 && pts[4] && ballD === null) measureBall(pts[4], pts.slice(0, 4), modes);
  }, [pts, modes, ballD, measureBall]);

  // 표시 좌표 ↔ 처리 좌표 (확대해도 겹친 캔버스의 화면 위치로 계산하므로 그대로 맞다)
  const toProc = (clientX: number, clientY: number): Pt | null => {
    const c = overlayRef.current;
    if (!c || !size) return null;
    const r = c.getBoundingClientRect();
    return [((clientX - r.left) / r.width) * size.width, ((clientY - r.top) / r.height) * size.height];
  };
  /** 화면 1px 이 처리 좌표로 몇 px 인지 (확대하면 작아진다) */
  const procPerScreenPx = () => {
    const c = overlayRef.current;
    if (!c || !size) return 1;
    return size.width / Math.max(1, c.getBoundingClientRect().width);
  };

  /** 확대·이동 범위 안으로 */
  const clampView = (v: View): View => {
    const b = boxRef.current;
    if (!b) return v;
    const w = b.clientWidth;
    const h = b.clientHeight;
    const z = Math.min(ZOOMS[ZOOMS.length - 1], Math.max(1, v.z));
    return { z, tx: Math.min(0, Math.max(w - w * z, v.tx)), ty: Math.min(0, Math.max(h - h * z, v.ty)) };
  };
  /** 처리 좌표 한 점(없으면 가운데)을 상자 가운데에 두고 z 배로 */
  const zoomTo = (z: number, at?: Pt | null) => {
    const b = boxRef.current;
    if (!b || !size) return;
    const w = b.clientWidth;
    const h = b.clientHeight;
    const cx = at ? (at[0] / size.width) * w : w / 2;
    const cy = at ? (at[1] / size.height) * h : h / 2;
    setView(clampView({ z, tx: w / 2 - cx * z, ty: h / 2 - cy * z }));
  };
  /** 확대 버튼이 가운데로 둘 곳: 마지막에 찍은 점 → 찍은 골대 가운데 → 화면 가운데 */
  const zoomFocus = (): Pt | null => {
    const known = pts.filter((q): q is Pt => !!q);
    if (stage === "ball" && pts[4]) return pts[4];
    if (!known.length) return null;
    if (stage === "goal" && pts.length < 4) return known[known.length - 1];
    const xs = known.map((q) => q[0]);
    const ys = known.map((q) => q[1]);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  };
  const stepZoom = (dir: 1 | -1) => {
    const i = ZOOMS.findIndex((z) => z >= view.z - 0.01);
    const next = ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, (i < 0 ? 0 : i) + dir))];
    zoomTo(next, next > 1 ? zoomFocus() : null);
  };

  /** 확대경 위치 정하기: 점이 상자 오른쪽 반이면 왼쪽 위에 */
  const placeLoupe = (p: Pt) => {
    const c = overlayRef.current;
    const b = boxRef.current;
    if (!size || !c || !b) return;
    const r = c.getBoundingClientRect();
    const br = b.getBoundingClientRect();
    setLoupeLeft(r.left + (p[0] / size.width) * r.width > br.left + br.width / 2);
    setLoupe(p);
  };
  const showLoupe = (p: Pt | null, holdMs = 0) => {
    if (loupeTimer.current) window.clearTimeout(loupeTimer.current);
    loupeTimer.current = null;
    if (p) placeLoupe(p);
    else setLoupe(null);
    if (p && holdMs) loupeTimer.current = window.setTimeout(() => setLoupe(null), holdMs);
  };

  /** 이 단계에서 잡아 옮길 수 있는 점 */
  const grabbable = (i: number) => (stage === "goal" ? i < 4 : stage === "ball" ? i === 4 : false);

  /** 새 점 찍기. 찍을 차례가 아니면 -1 */
  const placePoint = (p: Pt): number => {
    if (stage === "goal" && noGoal) {
      setAim(p);
      goStage("ball");
      return -1;
    }
    if (stage === "goal" ? pts.length >= 4 : stage === "ball" ? pts.length !== 4 : true) return -1;
    const idx = pts.length;
    setHiddenAsk(false);
    if (idx < 4) {
      setModes((old) => [...old, stepMode]);
      setStepMode("corner");
      advanceIfGoalDone([...pts, p], [...modes, stepMode]);
    }
    setPts((old) => [...old, p]);
    return idx;
  };

  const startDrag = (idx: number, p: Pt, e: { clientX: number; clientY: number }) => {
    setDrag({ idx, x: p[0], y: p[1], sx: e.clientX, sy: e.clientY, px: p[0], py: p[1] });
    showLoupe(p);
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = overlayRef.current;
    if (!c || !size || stage === "scene") return;
    try {
      c.setPointerCapture(e.pointerId);
    } catch {
      // 잡을 수 없는 포인터여도 그대로 진행
    }
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // 두 손가락: 확대·이동 (찍던 점은 그 자리에 둔다)
    if (touches.current.size === 2) {
      const [a, b] = [...touches.current.values()];
      const box = boxRef.current?.getBoundingClientRect();
      setDrag(null);
      showLoupe(null);
      gesture.current = {
        kind: "pinch",
        d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        z0: view.z,
        cx: (a.x + b.x) / 2 - (box?.left ?? 0),
        cy: (a.y + b.y) / 2 - (box?.top ?? 0),
        tx0: view.tx,
        ty0: view.ty,
      };
      return;
    }
    if (touches.current.size > 2) return;
    // 이 장면의 픽셀이 확대경에 쓰인다 — 혹시 못 읽어 뒀으면 지금 읽는다
    if (!frameCanvas.current) grabFrame();
    const p = toProc(e.clientX, e.clientY);
    if (!p) return;
    // 이미 찍은 점 근처면 그 점을 (느리게) 옮기기
    const perPx = procPerScreenPx();
    let idx = -1;
    let best = GRAB_PX * perPx;
    pts.forEach((q, i) => {
      if (!q || !grabbable(i)) return;
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d < best) {
        best = d;
        idx = i;
      }
    });
    if (idx >= 0) {
      const q = pts[idx] as Pt;
      startDrag(idx, q, e);
      gesture.current = null;
      return;
    }
    if (view.z > 1.01) {
      // 확대 중: 톡 누르면 점, 끌면 화면 이동 (손을 뗄 때 정한다)
      gesture.current = { kind: "press", sx: e.clientX, sy: e.clientY, tx0: view.tx, ty0: view.ty, p, moved: false };
      return;
    }
    // 원래 크기: 누른 곳에 점을 찍고, 누른 채 움직이면 느리게 맞춘다
    const ni = placePoint(p);
    if (ni >= 0) startDrag(ni, p, e);
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!touches.current.has(e.pointerId)) return;
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (g?.kind === "pinch") {
      if (touches.current.size < 2) return;
      const [a, b] = [...touches.current.values()];
      const box = boxRef.current?.getBoundingClientRect();
      const z = Math.min(ZOOMS[ZOOMS.length - 1], Math.max(1, (g.z0 * Math.hypot(a.x - b.x, a.y - b.y)) / g.d0));
      const mx = (a.x + b.x) / 2 - (box?.left ?? 0);
      const my = (a.y + b.y) / 2 - (box?.top ?? 0);
      // 손가락 사이에 있던 영상 지점이 손가락 사이에 그대로 남게
      const ux = (g.cx - g.tx0) / g.z0;
      const uy = (g.cy - g.ty0) / g.z0;
      setView(clampView({ z, tx: mx - ux * z, ty: my - uy * z }));
      return;
    }
    if (g?.kind === "press") {
      const dx = e.clientX - g.sx;
      const dy = e.clientY - g.sy;
      if (!g.moved && Math.hypot(dx, dy) < 8) return;
      g.moved = true;
      setView(clampView({ z: view.z, tx: g.tx0 + dx, ty: g.ty0 + dy }));
      return;
    }
    if (!drag || !size) return;
    const k = procPerScreenPx() * FINE;
    const p: Pt = [
      Math.min(size.width - 1, Math.max(0, drag.px + (e.clientX - drag.sx) * k)),
      Math.min(size.height - 1, Math.max(0, drag.py + (e.clientY - drag.sy) * k)),
    ];
    setPts((old) => old.map((q, i) => (i === drag.idx ? p : q)));
    setDrag({ ...drag, x: p[0], y: p[1] });
    placeLoupe(p);
  };
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    touches.current.delete(e.pointerId);
    const g = gesture.current;
    if (g?.kind === "pinch") {
      // 한 손가락이 남아 있어도 손을 다 뗄 때까지는 아무것도 하지 않는다
      gesture.current = touches.current.size ? { kind: "done" } : null;
      return;
    }
    if (g?.kind === "done") {
      if (!touches.current.size) gesture.current = null;
      return;
    }
    if (g?.kind === "press") {
      gesture.current = null;
      if (!g.moved) {
        const ni = placePoint(g.p);
        if (ni >= 0) showLoupe(g.p, 1500);
      }
      return;
    }
    if (drag) {
      if (drag.idx === 4) setBallD(null); // 공을 옮겼으면 다시 잰다
      showLoupe([drag.x, drag.y], 1200);
    }
    setDrag(null);
  };

  /** 지금 골대 차례가 아예 안 보임 → 건너뛰기 */
  /** 골대 네 차례를 다 정했고 계산할 만큼 보이면 공 단계로 넘어간다 */
  const advanceIfGoalDone = (nextPts: (Pt | null)[], nextModes: Mode[]) => {
    if (nextPts.length === 4 && goalTapsOk(nextPts, nextModes)) goStage("ball");
  };
  const skipStep = () => {
    if (pts.length >= 4) return;
    setPts((old) => [...old, null]);
    setModes((old) => [...old, "none"]);
    setStepMode("corner");
    setHiddenAsk(false);
    advanceIfGoalDone([...pts, null], [...modes, "none"]);
  };
  /** 마지막에 찍은 것 하나 지우기 — 공 단계에서는 공만 */
  const undo = () => {
    if (!pts.length) return;
    if (stage === "ball" && pts.length <= 4) return;
    if (pts.length <= 4) setModes((m) => m.slice(0, pts.length - 1));
    setPts((p) => p.slice(0, -1));
    setStepMode("corner");
    setHiddenAsk(false);
    setBallD(null);
  };
  /** 골대가 안 보인다 → 골대 네 점을 비우고 공이 날아간 쪽만 묻는다 */
  const goWithoutGoal = () => {
    setNoGoal(true);
    setAim(null);
    setPts([null, null, null, null]);
    setModes(["none", "none", "none", "none"]);
    setStepMode("corner");
    setHiddenAsk(false);
    setBallD(null);
    setAutoGoal("manual");
    setView({ z: 1, tx: 0, ty: 0 });
  };
  /** 장면을 다시 고르면 찍은 점은 지운다 (장면마다 골대·공 위치가 다를 수 있다) */
  const backToScene = () => {
    setNoGoal(false);
    setAim(null);
    setAutoGoal(null);
    setView({ z: 1, tx: 0, ty: 0 });
    showLoupe(null);
    setPts([]);
    setModes([]);
    setStepMode("corner");
    setHiddenAsk(false);
    setBallD(null);
    goStage("scene");
  };

  /** 자동으로 찾은 골대가 틀렸다 → 지우고 직접 찍기 */
  const manualGoal = () => {
    setNoGoal(false);
    setAim(null);
    setPts([]);
    setModes([]);
    setStepMode("corner");
    setHiddenAsk(false);
    setBallD(null);
    setAutoGoal("manual");
  };

  /** 고른 장면에서 골대를 자동으로 찾는다. 찾으면 바로 공 단계, 못 찾으면 직접 찍기 */
  const pickScene = () => {
    grabFrame();
    const c = frameCanvas.current;
    setDetecting(true);
    // 버튼의 '찾는 중' 이 먼저 그려지게 한 박자 쉰다
    window.setTimeout(() => {
      let found: ReturnType<typeof detectGoalOnCanvas> = null;
      try {
        found = c ? detectGoalOnCanvas(c) : null;
      } catch {
        found = null;
      }
      setDetecting(false);
      setHiddenAsk(false);
      setNoGoal(false);
      setAim(null);
      setStepMode("corner");
      setBallD(null);
      if (found && goalTapsOk(found.pts, found.modes)) {
        setPts(found.pts);
        setModes(found.modes);
        // 확실하면 바로 공 단계, 덜 확실하면(골대 일부·가려짐) 한 번만 맞는지 묻는다
        setAutoGoal(found.sure ? "sure" : "ask");
        goStage(found.sure ? "ball" : "goal");
      } else {
        setPts([]);
        setModes([]);
        setAutoGoal("failed");
        goStage("goal");
      }
    }, 40);
  };

  // 겹쳐 그리기 + 돋보기
  useEffect(() => {
    const c = overlayRef.current;
    if (!c || !size || phase !== "mark") return;
    c.width = size.width;
    c.height = size.height;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const u = size.width / 640;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.lineWidth = 2 * u;
    // 골대 변: 양 끝이 같은 선 위에 있을 때만 잇는다 (골라인은 두 아래 모서리를 다 찍었을 때)
    ctx.strokeStyle = "#39FF14";
    for (const [pa, pb] of goalSides(pts, modes)) {
      ctx.beginPath();
      ctx.moveTo(pa[0], pa[1]);
      ctx.lineTo(pb[0], pb[1]);
      ctx.stroke();
    }
    pts.forEach((p, i) => {
      if (!p) return;
      ctx.fillStyle = i === 4 ? "#04d9ff" : modes[i] === "edge" ? "#FFD400" : "#39FF14";
      ctx.beginPath();
      ctx.arc(p[0], p[1], 4 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#000";
      ctx.font = `${10 * u}px sans-serif`;
      ctx.fillText(String(i + 1), p[0] + 5 * u, p[1] - 5 * u);
    });
    if (noGoal && aim) {
      // 공이 날아간 쪽
      ctx.strokeStyle = "#FFD400";
      ctx.beginPath();
      ctx.arc(aim[0], aim[1], 7 * u, 0, Math.PI * 2);
      ctx.moveTo(aim[0] - 11 * u, aim[1]);
      ctx.lineTo(aim[0] + 11 * u, aim[1]);
      ctx.moveTo(aim[0], aim[1] - 11 * u);
      ctx.lineTo(aim[0], aim[1] + 11 * u);
      ctx.stroke();
    }
    const bp = pts[4];
    if (pts.length === 5 && bp && ballD) {
      ctx.strokeStyle = "#04d9ff";
      ctx.beginPath();
      ctx.arc(bp[0], bp[1], (ballD * ballScale) / 2, 0, Math.PI * 2);
      ctx.stroke();
    }
    const L = loupeRef.current;
    const v = videoRef.current;
    if (L && loupe) {
      const lc = L.getContext("2d");
      if (lc) {
        lc.fillStyle = "#000";
        lc.fillRect(0, 0, L.width, L.height);
        // 확대경 범위: 화면에서 약 30px 정도를 키워 보여 준다 (확대 중이면 그만큼 더 좁게)
        const half = Math.max(10, 15 * procPerScreenPx());
        const sc = L.width / (half * 2);
        lc.imageSmoothingEnabled = false;
        // 영상 요소에서 바로 그린다 (장면 캔버스를 못 만든 영상에서도 보이게). 안 되면 장면 캔버스로.
        let drawn = false;
        if (v && v.videoWidth && v.readyState >= 2) {
          const s0 = v.videoWidth / size.width;
          try {
            lc.drawImage(v, (loupe[0] - half) * s0, (loupe[1] - half) * s0, half * 2 * s0, half * 2 * s0, 0, 0, L.width, L.height);
            drawn = true;
          } catch {
            drawn = false;
          }
        }
        const src = frameCanvas.current;
        if (!drawn && src) lc.drawImage(src, loupe[0] - half, loupe[1] - half, half * 2, half * 2, 0, 0, L.width, L.height);
        // 찍은 골대 선도 함께 (지금 점 위치를 가늠하기 쉽게)
        lc.save();
        lc.translate(L.width / 2, L.height / 2);
        lc.scale(sc, sc);
        lc.translate(-loupe[0], -loupe[1]);
        lc.strokeStyle = "rgba(57,255,20,0.7)";
        lc.lineWidth = 1 / sc;
        for (const [pa, pb] of goalSides(pts, modes)) {
          lc.beginPath();
          lc.moveTo(pa[0], pa[1]);
          lc.lineTo(pb[0], pb[1]);
          lc.stroke();
        }
        lc.restore();
        // 가운데 십자 = 점이 놓이는 곳
        const m = L.width / 2;
        lc.strokeStyle = "#39FF14";
        lc.lineWidth = 2;
        lc.beginPath();
        lc.moveTo(m, 0);
        lc.lineTo(m, m - 6);
        lc.moveTo(m, m + 6);
        lc.lineTo(m, L.height);
        lc.moveTo(0, m);
        lc.lineTo(m - 6, m);
        lc.moveTo(m + 6, m);
        lc.lineTo(L.width, m);
        lc.stroke();
        lc.fillStyle = "#39FF14";
        lc.fillRect(m - 1.5, m - 1.5, 3, 3);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- procPerScreenPx 는 화면 크기·확대에 따라 매번 읽는다
  }, [pts, modes, noGoal, aim, drag, size, ballD, ballScale, phase, loupe, view]);

  const ballM = BALLS.find((b) => b.id === ballId)?.m ?? 0.22;

  /** mine: 사용자가 "이 폰으로 찍었어요" 라고 했다 → 재 둔 화각을 쓴다 */
  const run = async (mine = false) => {
    const v = videoRef.current;
    const ballPt = pts[4];
    if (!v || pts.length < 5 || !ballPt || !ballD) return;
    const gi = goalInput(pts.slice(0, 4), modes);
    const snap = document.createElement("canvas");
    const fc = frameCanvas.current;
    if (fc) {
      snap.width = fc.width;
      snap.height = fc.height;
      snap.getContext("2d")?.drawImage(fc, 0, 0);
      tapCanvas.current = snap;
    }
    setPhase("running");
    setError(null);
    try {
      const src = new VideoFrameSource(v);
      const found = chooseLens(lensKey(capture, v.videoWidth, v.videoHeight), loadProfiles());
      const used: LensChoice = mine && found.ask ? { basis: "measured", prior: found.ask } : found;
      setLens(used);
      const r = await analyzeRearview(src, {
        tapTime,
        goal: gi.goal,
        goalLines: gi.lines,
        aim: (noGoal && aim) || undefined,
        goalKind,
        ball: { u: ballPt[0], v: ballPt[1], d: ballD * ballScale },
        ballM,
        heights: [],
        focalPrior: used.prior,
        onProgress: (stage, p) => setProgress({ stage, p }),
      });
      if (process.env.NODE_ENV !== "production") {
        console.debug("[rearview]", JSON.stringify({ grade: r.grade, speed: r.speedKmh, range: r.speedRange, reasons: r.reasons, timings: r.timings, debug: r.debug && { ...r.debug, raw: r.debug.raw.slice(0, 40).map((q) => [+q.t.toFixed(3), Math.round(q.u), Math.round(q.v), q.dia]) }, n: r.track.length, anchor: r.anchor, cross: r.goalCross, ball: pts[4], ballD: ballD * ballScale, f: r.calib?.cam.f, capture: capture && { ...capture, tags: undefined } }));
      }
      // 차기 직전 장면으로 다시 맞춰 계산했으면 결과 그림도 그 장면으로
      if (r.anchor) {
        const sn = await snapAt(v, r.anchor.t);
        if (sn) tapCanvas.current = sn;
      }
      // 내 최고 기록 (대략 계산한 값은 넓은 범위의 가운데일 뿐이라 기록으로 치지 않는다)
      if (field) {
        const sh = r.anchor?.shift ?? [0, 0];
        const t0 = r.tKick ?? r.track[0]?.t ?? 0;
        const px = (x: number) => Math.round(x * 10) / 10;
        const shot: Shot | null = r.track.length
          ? {
              w: src.width,
              h: src.height,
              fps: capture?.container.fps ?? null,
              focal: used.prior ?? { ratio: 0.74, sigma: 0.08 },
              ballM,
              ball: [px(ballPt[0]), px(ballPt[1]), px(ballD * ballScale)],
              goalKind,
              goal: pts.slice(0, 4).map((q, i) => (q && modes[i] === "corner" ? [px(q[0]), px(q[1])] : null)),
              // 손에 든 폰은 앱이 점마다 흔들림을 되돌렸다. 고른 장면에서 본 자리로 맞춘다
              track: r.track.slice(0, 120).map((q) => [Math.round((q.t - t0) * 1e4) / 1e4, px(q.u - sh[0]), px(q.v - sh[1])]),
            }
          : null;
        const ok = r.grade !== "failed" && r.speedKmh;
        saveMeasured(
          field.s.id,
          field.k.id,
          { kmh: ok ? px(r.speedKmh!) : null, lo: ok && r.speedRange ? px(r.speedRange[0]) : null, hi: ok && r.speedRange ? px(r.speedRange[1]) : null, grade: r.grade, distM: r.distanceM, elevDeg: r.elevDeg, noGoal: !!r.noGoal, why: ok ? null : (r.reasons[0] ?? null), at: new Date().toISOString(), by: byMethod(r.methods, r.tKick) },
          shot,
        );
        if (ok) dropVideo(field.k.id);
      }
      setAlt(null);
      setSaving(null);
      if (field) setBest(null); // 현장 기록은 다른 사람의 킥일 수 있어 내 최고 기록에 넣지 않는다
      else if (r.grade !== "failed" && r.grade !== "rough" && r.speedKmh && r.speedKmh > 20 && r.speedKmh < 160) {
        const kick = attempt.current ??= { clientKey: newRecordKey(), measuredAt: Date.now(), prior: null };
        const { prev, isNew } = keepLocalBest(openedAs.current, kick, Math.round(r.speedKmh));
        setBest({ prev, isNew });
        // 회원이면 서버 '내 기록'에도 (비회원은 아무것도 보내지 않음)
        const top = Math.max(prev ?? 0, Math.round(r.speedKmh));
        void save(
          { speedKmh: r.speedKmh, speedRange: r.speedRange, distanceM: r.distanceM, elevDeg: r.elevDeg, grade: r.grade, clientKey: kick.clientKey, measuredAt: kick.measuredAt },
          !openedAs.current && askToSave(top) ? top : null,
        );
      } else {
        setBest(null);
        // 같은 영상으로 먼저 저장한 값이 있으면 뺀다 (고치기 전의 틀린 속도가 최고·평균에 남지 않게)
        const kick = attempt.current;
        if (kick) {
          dropLocalBest(openedAs.current, kick);
          void save({ drop: true, clientKey: kick.clientKey }, null);
        }
      }
      setShowNote(false);
      let dj = "";
      try {
        dj = JSON.stringify({
          v: 1,
          ua: navigator.userAgent,
          read: src.lastMode,
          video: { w: v.videoWidth, h: v.videoHeight, dur: +v.duration.toFixed(3) },
          tap: +tapTime.toFixed(3),
          goal: pts.slice(0, 4).map((q) => (q ? [Math.round(q[0]), Math.round(q[1])] : null)),
          modes,
          aim: noGoal ? aim?.map(Math.round) : undefined,
          ball: [Math.round(ballPt[0]), Math.round(ballPt[1]), +(ballD * ballScale).toFixed(1)],
          grade: r.grade,
          speed: r.speedKmh && +r.speedKmh.toFixed(1),
          range: r.speedRange?.map((x) => +x.toFixed(1)),
          methods: r.methods && { used: r.methods.used, flight: +r.methods.flight.kmh.toFixed(1), arrival: r.methods.arrival && +r.methods.arrival.kmh.toFixed(1), hit: r.methods.hit },
          elev: r.elevDeg && +r.elevDeg.toFixed(1),
          dist: r.distanceM && +r.distanceM.toFixed(2),
          tKick: r.tKick && +r.tKick.toFixed(3),
          anchor: r.anchor,
          timings: r.timings,
          f: r.calib && Math.round(r.calib.cam.f),
          lens: used,
          debug: r.debug && { tStart: r.debug.tStart, stop: r.debug.stop, raw: r.debug.raw.slice(0, 60).map((q) => [+q.t.toFixed(4), Math.round(q.u), Math.round(q.v)]) },
          n: r.track.length,
        });
      } catch {
        dj = "";
      }
      setDiag(dj);
      setDiagCopied(false);
      setResult(r);
      setPhase("result");
      v.pause();
      v.currentTime = tapTime;
    } catch (e) {
      setError(e instanceof Error ? e.message : "분석 중 오류가 났습니다.");
      setPhase("mark");
    }
  };

  /** 교차 검증: 같은 영상을 골대 좌표 없이(공 크기와 떨어지는 모양만으로) 다시 잰다 */
  const runAlt = async () => {
    const v = videoRef.current;
    const ballPt = pts[4];
    const known = pts.slice(0, 4).filter((q): q is Pt => !!q);
    if (!v || !field || !ballPt || !ballD || !known.length) return;
    setAlt("running");
    try {
      const mid = (k: 0 | 1) => known.reduce((a, q) => a + q[k], 0) / known.length;
      const r = await analyzeRearview(new VideoFrameSource(v), {
        tapTime,
        goal: [null, null, null, null],
        aim: [mid(0), mid(1)],
        goalKind,
        ball: { u: ballPt[0], v: ballPt[1], d: ballD * ballScale },
        ballM,
        heights: [],
        focalPrior: lens?.prior,
        onProgress: (stage, p) => setProgress({ stage, p }),
      });
      const kmh = r.grade !== "failed" && r.speedKmh ? Math.round(r.speedKmh * 10) / 10 : null;
      setAlt(kmh ?? "none");
      if (kmh) patchKick(field.s.id, field.k.id, { alt: kmh });
    } catch {
      setAlt("none");
    }
  };

  // 결과 그림: 장면 + 계산한 골대 + 궤적. 궤적 둘레만 잘라 칸을 꽉 채운다
  useEffect(() => {
    if (phase !== "result" || !result?.calib) return;
    const c = resultRef.current;
    const src = tapCanvas.current;
    const box = c?.parentElement;
    if (!c || !src || !box) return;
    const draw = () => {
      const r = box.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) return;
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
      const ctx = c.getContext("2d");
      if (!ctx) return;
      drawResult(ctx, src, result, goalKind, resultCrop(result, goalKind, src.width, src.height, r.width / r.height), [0, 0, c.width, c.height]);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(box);
    return () => ro.disconnect();
  }, [phase, result, goalKind]);

  const share = async () => {
    const src = tapCanvas.current;
    if (!result || result.grade === "failed" || !result.speedKmh || !src) return;
    setSharing(true);
    try {
      const blob = await shareImage(src, result, goalKind, src.width, src.height, {
        speed: result.speedKmh,
        range: result.speedRange,
        grade: result.grade,
        distanceM: result.distanceM,
        heightM: result.goalCross?.z ?? null,
        elevDeg: result.elevDeg,
        best: !!best?.isNew,
      });
      const file = new File([blob], "kickguru-freekick.png", { type: "image/png" });
      const text = `프리킥 ${result.grade === "rough" ? "약 " : ""}${Math.round(result.speedKmh)} km/h ⚽ 킥도사로 쟀어요`;
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], text, title: "킥도사 Kick Guru" });
          return;
        } catch (e) {
          if (e instanceof DOMException && e.name === "AbortError") return;
        }
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch {
      setError("공유 이미지를 만들지 못했어요. 다시 눌러 주세요.");
    } finally {
      setSharing(false);
    }
  };

  const reset = () => {
    setPhase("mark");
    goStage("check");
    setResult(null);
  };

  const goalOk = noGoal ? !!aim : goalTapsOk(pts.slice(0, 4), modes);
  const canRun = pts.length === 5 && !!ballD && goalOk;
  const goalN = Math.min(pts.length, 4);
  const goalText = goalN < 4 ? (stepMode === "edge" ? EDGE_STEPS[goalN] : CORNER_STEPS[goalN]) : "";
  const partialGoal = !noGoal && modes.some((m) => m !== "corner");

  const cross = result?.goalCross;
  const crossbar = GOALS[goalKind].h;

  /* ── 결과: 그림 아래에 속도를 크게, 버튼 아래에 나머지 값을 카드로 ── */
  const statCls = "panel flex min-w-0 flex-col justify-center rounded-xl px-3 py-2";
  let resultSide: React.ReactNode = null;
  let resultSpeed: React.ReactNode = null;
  if (phase === "result" && result) {
    if (result.grade === "failed")
      resultSide = (
        <div className="flex max-h-[34dvh] shrink-0 flex-col gap-2 overflow-y-auto rounded-2xl border border-yellow-300/30 bg-yellow-300/10 p-3 text-sm text-yellow-100">
          <p className="font-bold">이유</p>
          <ul className="list-disc space-y-1 pl-4 text-[13px]">
            {result.reasons.map((r) => (
              <li key={r} className="break-keep">
                {r}
              </li>
            ))}
          </ul>
        </div>
      );
    else {
      resultSpeed = (
        <div className="flex shrink-0 items-end justify-between gap-3">
          <div className="flex shrink-0 flex-col">
            <span className="flex items-center gap-1.5 text-[13px] text-gray-300">
              속도
              <span className={`rounded-full px-1.5 py-px text-[11px] font-bold ${result.grade === "measured" ? "bg-ok text-pitch" : "bg-white/15 text-chalk"}`}>
                {result.grade === "measured" ? "측정" : result.grade === "rough" ? "대략" : "추정"}
              </span>
              {best?.isNew && (
                <span className="flex items-center gap-0.5 rounded-full gold-fill px-1.5 py-px text-[11px] font-bold">
                  <Trophy size={10} /> 최고
                </span>
              )}
            </span>
            <span className="flex items-baseline gap-1">
              {result.grade === "rough" && <span className="text-lg font-bold text-gray-300">약</span>}
              <span className="gold-text font-num text-[clamp(3.2rem,10.5dvh,6rem)] leading-[1.12]">{result.speedKmh?.toFixed(0)}</span>
              <span className="text-lg text-gray-200">km/h</span>
            </span>
            {result.speedRange && (
              <span className={`mt-0.5 ${result.grade === "rough" ? "text-[13px] font-semibold text-gray-200" : "text-xs text-gray-400"}`}>
                예상 범위 {result.speedRange[0].toFixed(0)} ~ {result.speedRange[1].toFixed(0)} km/h
              </span>
            )}
          </div>
          {/* 길게 읽는 설명 — 아래 칸 위로 펼친다 */}
          <button type="button" onClick={() => setShowNote(true)} className="panel flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 active:scale-[0.98] lefty:flex-row-reverse">
            <span className="text-[13px] text-gray-300">참고{result.reasons.length ? ` ${result.reasons.length}` : ""}</span>
            <Info size={16} className="text-gray-400" />
          </button>
        </div>
      );
      resultSide = (
        <div className="grid shrink-0 grid-cols-2 gap-2">
          {/* 참고: 아래 칸에서 위로 펼쳐 속도 칸까지 덮는다 (불투명, 길면 스크롤) */}
          {showNote && (
            <div className="note-up absolute inset-x-0 bottom-0 z-20 h-[max(100%,17rem)] flex flex-col overflow-hidden rounded-2xl bg-[#0f3425]">
              <div className="flex shrink-0 items-center justify-between px-3 pt-2 lefty:flex-row-reverse">
                <p className="text-sm font-bold">참고</p>
                <button type="button" onClick={() => setShowNote(false)} className="-mr-1 flex h-10 w-10 items-center justify-center rounded-full bg-white/10" aria-label="닫기">
                  <X size={16} />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3 pt-1">
                {result.reasons.length > 0 && (
                  <ul className="mb-2 list-disc space-y-1 pl-4 text-[13px] text-gray-200">
                    {result.reasons.map((r) => (
                      <li key={r} className="break-keep">
                        {r}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="break-keep text-xs leading-relaxed text-gray-400">{lens?.ask ? LENS_ASK : LENS_NOTE[lens?.basis ?? "default"]}</p>
                {lens?.ask && (
                  <button type="button" onClick={() => void run(true)} className={`${btnSecondary} mt-2 w-full`}>
                    내 폰으로 찍었어요 · 다시 계산
                  </button>
                )}
                {lens?.basis !== "measured" && lens?.basis !== "crop" && !lens?.ask && (
                  <Link href="/phone-check" className={`${btnSecondary} mt-2 w-full`}>
                    내 폰 화각 재기
                  </Link>
                )}
                <p className="mt-2 break-keep text-xs leading-relaxed text-gray-400">
                  {result.noGoal
                    ? "그림의 금색 선은 계산한 공 궤적 — 영상 속 공(흰 점)과 잘 겹칠수록 믿을 만해요."
                    : "그림의 분홍 선은 계산한 골대, 금색 선은 계산한 공 궤적 — 영상 속 골대·공과 잘 겹칠수록 믿을 만해요."}
                </p>
                {captureLabel(capture) && <p className="mt-1 text-xs text-gray-500">촬영: {captureLabel(capture)}</p>}
                {diag && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard
                        ?.writeText(diag)
                        .then(() => setDiagCopied(true))
                        .catch(() => setDiagCopied(false));
                    }}
                    className="mt-2 text-[11px] text-gray-500 underline"
                  >
                    {diagCopied ? "진단 정보를 복사했어요" : "진단 정보 복사"}
                  </button>
                )}
              </div>
            </div>
          )}
          <div className={statCls}>
            <span className="text-xs text-gray-400">골라인까지 거리{result.noGoal ? " · 골대가 안 보임" : ""}</span>
            <span className="text-lg font-bold tabular-nums text-ball">{result.distanceM !== null ? `${result.distanceM.toFixed(1)} m` : "-"}</span>
          </div>
          <div className={statCls}>
            <span className="text-xs text-gray-400">골라인 높이{result.elevDeg !== null ? ` · 발사각 ${result.elevDeg.toFixed(0)}°` : ""}</span>
            <span className="text-lg font-bold tabular-nums text-ball">
              {cross ? `${cross.z.toFixed(1)} m` : "-"}
              {cross && (
                <span className="ml-1 text-xs font-normal text-gray-400">
                  {result.crossSeen === false ? "예상" : cross.z > crossbar ? "크로스바 위" : Math.abs(cross.x) > GOALS[goalKind].w / 2 ? "골대 옆" : "골대 안"}
                </span>
              )}
            </span>
          </div>
        </div>
      );
    }
  }

  const otherVideo = (cls: string, text: React.ReactNode) => (
    <label className={`${cls} cursor-pointer`}>
      {text}
      <input type="file" accept="video/*" className="hidden" onChange={onFile} />
    </label>
  );

  /* ── 위: 반대편 위 구석 = 안내·결과 (보기만) ── */
  const errorBox = error && (
    <div className="mb-2 flex w-full items-start gap-2 rounded-xl border border-yellow-300/30 bg-yellow-300/10 px-3 py-2 text-left text-xs text-yellow-100">
      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
      <span className="break-keep">{error}</span>
    </div>
  );
  const stageIdx = STAGES.findIndex((x) => x.id === stage);
  let top: React.ReactNode;
  if (phase === "pick")
    top = (
      <div key="t-pick" className="diag-in">
        <h1 className="text-[26px] font-bold leading-tight">프리킥 측정</h1>
        <p className="mt-1 break-keep text-sm text-gray-400">
          공 뒤 대각선에서 찍은 영상 · 베타
          {member === null && (
            <>
              <br />
              영상은 이 폰 안에서만 분석해요. 어디에도 올라가지 않아요.
            </>
          )}
        </p>
      </div>
    );
  else if (phase === "mark")
    top = (
      <div className="w-full">
        {/* 단계 표시: 장면 → 골대 → 공 → 확인 */}
        <ol className="mb-2 grid grid-cols-4 gap-1 text-center text-xs">
          {STAGES.map((st, i) => (
            <li
              key={st.id}
              className={`rounded-lg py-1 ${i === stageIdx ? "gold-fill font-bold" : i < stageIdx ? "bg-ball/15 text-ball" : "bg-white/[0.06] text-gray-400"}`}
            >
              {st.label}
            </li>
          ))}
        </ol>
        <div key={`t-${stage}`} className="diag-in text-sm">
          {stage === "scene" && (
            <>
              <p className="break-keep">
                <strong className="text-ball">공이 바닥에 멈춰 있고 아직 차기 전</strong>인 장면이면 돼요. 차기 직전 장면은 앱이 알아서 맞춰요.
                {!member && <span className="text-gray-400"> 골대가 잘 보일수록 좋아요.</span>}
              </p>
              <AdviceLine look={look} advice={look ? adviceOf(look, capture && { fps: capture.container.fps, focal35mm: capture.focal35mm, reencoded: capture.reencoded }) : null} fps={capture?.container.fps} />
            </>
          )}
          {stage === "goal" && noGoal && (
            <p className="break-keep">
              영상에서 <strong className="text-[#FFD400]">공이 날아간 쪽</strong>을 한 번 눌러 주세요. 대충이면 돼요.
              <span className="mt-0.5 block text-[11px] leading-snug text-gray-500">골대 대신 공 크기와 떨어지는 모양으로 재요. 속도와 발사각만 나와요.</span>
            </p>
          )}
          {stage === "goal" && !noGoal && (
            <div className="flex items-center gap-3 lefty:flex-row-reverse">
              <div className="w-[34%] max-w-[140px] shrink-0">
                <GoalMap modes={modes} current={goalN} edge={stepMode === "edge"} />
              </div>
              <div className="min-w-0">
                <div className="text-xs text-gray-400">골대 {Math.min(goalN + 1, 4)}/4</div>
                {autoGoal === "failed" && pts.length === 0 && (
                  <p className="mb-0.5 break-keep text-[11px] text-yellow-200">골대를 자동으로 찾지 못했어요. 직접 눌러 주세요.</p>
                )}
                {goalN < 4 ? (
                  <>
                    <p className="break-keep">
                      영상에서 <strong className={stepMode === "edge" ? "text-[#FFD400]" : "text-ball"}>{goalText}</strong>을(를) 눌러 주세요
                    </p>
                    <p className={member ? "hidden" : "mt-0.5 break-keep text-xs leading-snug text-gray-400"}>
                      {view.z > 1.01
                        ? "톡 누르면 점이 찍혀요. 빈 곳을 끌면 화면이 움직여요. 찍은 점은 눌러서 천천히 옮겨요."
                        : "흰 파이프 한가운데. 누른 채 움직이면 점이 천천히 따라와요 — 확대 창을 보고 맞추세요."}
                    </p>
                  </>
                ) : autoGoal === "ask" ? (
                  <p className="break-keep">
                    골대를 이렇게 찾았어요. <strong className="text-ok">초록 선이 골대와 겹치나요?</strong>
                    <span className="mt-0.5 block text-[11px] leading-snug text-gray-500">조금 어긋난 점은 눌러서 천천히 옮길 수 있어요.</span>
                  </p>
                ) : goalOk ? (
                  <p className="break-keep">
                    초록 점을 눌러 <strong className="text-ok">골대 모서리에 맞춰</strong> 주세요. 점은 손가락보다 천천히 움직여요.
                  </p>
                ) : (
                  <p className="break-keep text-yellow-200">{GOAL_TOO_LITTLE}</p>
                )}
              </div>
            </div>
          )}
          {stage === "ball" && (autoGoal === "sure" || autoGoal === "ok") && (
            <p className="mb-1 flex items-center gap-1.5 break-keep text-xs text-ok lefty:flex-row-reverse">
              <CheckCircle2 size={14} className="shrink-0" />
              골대는 자동으로 맞췄어요 (초록 선) · 틀리면 &lsquo;골대 고치기&rsquo;
            </p>
          )}
          {stage === "ball" &&
            (pts.length < 5 ? (
              <p className="break-keep">
                영상에서 <strong className="text-sky">멈춰 있는 공의 한가운데</strong>를 눌러 주세요.
              </p>
            ) : (
              <p className="break-keep">
                <strong className="text-sky">파란 원</strong>이 공 테두리에 딱 맞나요? 안 맞으면 아래 막대로 크기를 맞춰 주세요.
              </p>
            ))}
          {stage === "check" && (
            <>
              <p className="break-keep text-gray-300">
                {noGoal ? "마지막으로 공 크기를 확인해 주세요. 골대 없이 잴 때는 공 크기가 기준이에요." : "마지막으로 골대와 공 크기를 확인해 주세요. 잘 모르겠으면 그대로 두세요."}
              </p>
              {partialGoal && (
                <p className="mt-1.5 break-keep rounded-lg bg-[#FFD400]/10 px-3 py-1.5 text-xs text-yellow-100">
                  골대가 일부만 보여서 결과가 범위로 넓게 나올 수 있어요. 골대 크기를 꼭 맞게 골라 주세요.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    );
  else if (phase === "running")
    top = (
      <div className="w-full">
        <h1 className="flex items-center gap-2 text-xl font-bold lefty:flex-row-reverse">
          <Loader2 size={18} className="animate-spin text-ball" />
          {progress.stage || "준비 중"}
        </h1>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-white/10">
          <div className="h-full gold-fill transition-all" style={{ width: `${Math.round(progress.p * 100)}%` }} />
        </div>
        <p className="mt-1.5 text-xs text-gray-500">영상을 천천히 재생하며 공을 따라가요. 화면을 끄지 말고 기다려 주세요.</p>
      </div>
    );
  else
    top = (
      <div key="t-result" className="diag-in">
        <h1 className="text-[26px] font-bold leading-tight">{result?.grade === "failed" ? "측정하지 못했어요" : "프리킥 결과"}</h1>
        {field && <FieldLine practice={!!field.s.practice} kick={field.k} unit={field.s.unit} app={result?.grade === "failed" ? null : (result?.speedKmh ?? null)} alt={alt} progress={progress.p} />}
        <p className={field && result?.grade !== "failed" ? "hidden" : "mt-1 break-keep text-sm text-gray-400"}>
          {result?.grade === "failed"
            ? "아래 이유를 보고 점을 고치거나 다시 찍어 주세요"
            : result?.grade === "rough"
              ? `${result.reasons[0] ?? "대략 계산했어요"} (최고 기록에는 넣지 않아요)`
            : !field && !best
              ? "속도가 기록 범위를 벗어나 저장하지 않았어요"
            : best?.isNew
              ? best.prev
                ? `내 최고 기록이에요! (전 ${best.prev} km/h)`
                : "첫 기록이에요!"
              : best?.prev
                ? `내 최고 ${best.prev} km/h`
                : ""}
        </p>
      </div>
    );

  /* ── 엄지 구석: 누르는 것 ── */
  let dock: React.ReactNode = null;
  if (phase === "pick")
    dock = otherVideo(
      btnTall,
      <>
        <ImageIcon size={21} />
        <span className="leading-tight">
          영상 고르기 촬영하기
          {showGuide && <span className="block text-xs font-medium opacity-80">촬영은 60fps로</span>}
        </span>
      </>,
    );
  else if (phase === "mark" && stage === "scene")
    dock = (
      <>
        <input
          type="range"
          min={0}
          max={Math.max(0.01, duration)}
          step={0.01}
          value={tapTime}
          onChange={(e) => seekTo(Number(e.target.value))}
          className="h-8 w-full accent-ball"
          aria-label="장면 고르기"
        />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => seekTo(Math.max(0, tapTime - FRAME_STEP))}
            className={`${btnSecondary} px-3`}
            aria-label="한 장면 앞으로"
          >
            <ChevronLeft size={16} /> 한 장면
          </button>
          <span className="flex-1 text-center text-[13px] tabular-nums text-gray-400">{tapTime.toFixed(2)}초</span>
          <button
            type="button"
            onClick={() => seekTo(Math.min(duration, tapTime + FRAME_STEP))}
            className={`${btnSecondary} px-3`}
            aria-label="한 장면 뒤로"
          >
            한 장면 <ChevronRight size={16} />
          </button>
        </div>
        <button type="button" onClick={pickScene} disabled={detecting} className={btnPrimary}>
          {detecting ? (
            <>
              <Loader2 size={18} className="animate-spin" /> 골대 찾는 중…
            </>
          ) : (
            "이 장면으로 다음"
          )}
        </button>
      </>
    );
  else if (phase === "mark" && stage === "goal")
    dock = (
      <>
        {goalN < 4 && !hiddenAsk && stepMode === "corner" && (
          <DockRow>
            <button type="button" onClick={goWithoutGoal} className={`${btnSecondary} break-keep`}>
              골대 없이
            </button>
            <button type="button" onClick={() => setHiddenAsk(true)} className={btnSecondary}>
              <EyeOff size={16} className="shrink-0" /> 이 모서리만 안 보여요
            </button>
          </DockRow>
        )}
        {goalN >= 4 && !noGoal && !goalOk && (
          <button type="button" onClick={goWithoutGoal} className={btnSecondary}>
            골대 없이 잴게요
          </button>
        )}
        {goalN < 4 && hiddenAsk && (
          <div className="flex flex-col gap-1.5 rounded-2xl border border-[#FFD400]/40 bg-[#FFD400]/5 p-2.5 text-sm">
            <p className="px-1 text-xs text-gray-300 break-keep">가려졌거나 화면 밖이군요. 둘 중 하나를 골라 주세요.</p>
            <button
              type="button"
              onClick={() => {
                setStepMode("edge");
                setHiddenAsk(false);
              }}
              className="flex min-h-11 items-center gap-2 rounded-xl border border-[#FFD400]/60 px-3 py-2 text-left text-[#FFD400]"
            >
              <Scissors size={15} className="shrink-0" />
              <span>
                {goalN < 2 ? "기둥은 조금 보여요" : "크로스바는 조금 보여요"} → <strong>보이는 끝</strong> 찍기
              </span>
            </button>
            <div className="flex gap-1.5 lefty:flex-row-reverse">
              <button type="button" onClick={() => setHiddenAsk(false)} className="min-h-11 rounded-xl px-3 text-xs text-gray-400 underline">
                아니요, 보여요
              </button>
              <button type="button" onClick={skipStep} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-white/20 px-3 text-gray-200">
                <EyeOff size={15} className="shrink-0" /> 아예 안 보여요 → 건너뛰기
              </button>
            </div>
          </div>
        )}
        {goalN < 4 && stepMode === "edge" && (
          <button type="button" onClick={() => setStepMode("corner")} className="min-h-10 text-xs text-gray-400 underline">
            모서리가 보여요 — 모서리를 찍을게요
          </button>
        )}
        <ZoomRow hint={!member} z={view.z} onIn={() => stepZoom(1)} onOut={() => stepZoom(-1)} />
        {noGoal ? (
          <DockRow>
            <button type="button" onClick={manualGoal} className={btnSecondary}>
              골대가 보여요
            </button>
            <button type="button" onClick={() => goStage("ball")} disabled={!aim} className={btnPrimary}>
              다음
            </button>
          </DockRow>
        ) : pts.length >= 4 && autoGoal === "ask" ? (
          <DockRow>
            <button type="button" onClick={manualGoal} className={btnSecondary}>
              아니요, 직접
            </button>
            <button
              type="button"
              onClick={() => {
                setAutoGoal("ok");
                goStage("ball");
              }}
              className={btnPrimary}
            >
              맞아요
            </button>
          </DockRow>
        ) : pts.length >= 4 ? (
          <DockRow>
            <button type="button" onClick={undo} className={btnSecondary}>
              <Undo2 size={16} /> 되돌리기
            </button>
            <button type="button" onClick={() => goStage("ball")} disabled={!goalOk} className={btnPrimary}>
              골대 됐어요
            </button>
          </DockRow>
        ) : (
          <DockRow>
            <button type="button" onClick={backToScene} className={btnSecondary}>
              장면 다시
            </button>
            <button type="button" onClick={undo} disabled={!pts.length} className={btnSecondary}>
              <Undo2 size={16} /> 되돌리기
            </button>
          </DockRow>
        )}
      </>
    );
  else if (phase === "mark" && stage === "ball")
    dock = (
      <>
        {pts.length >= 5 && ballD && (
          <label className="flex items-center gap-3 text-sm">
            <span className="shrink-0 text-gray-400">원 크기</span>
            <input
              type="range"
              min={0.6}
              max={1.6}
              step={0.01}
              value={ballScale}
              onChange={(e) => setBallScale(Number(e.target.value))}
              className="h-8 w-full accent-sky"
              aria-label="공 원 크기 맞추기"
            />
          </label>
        )}
        <ZoomRow hint={!member} z={view.z} onIn={() => stepZoom(1)} onOut={() => stepZoom(-1)} />
        <DockRow>
          {pts.length >= 5 ? (
            <button type="button" onClick={undo} className={btnSecondary}>
              <Undo2 size={16} /> 공 다시
            </button>
          ) : (
            <button type="button" onClick={() => goStage("goal")} className={btnSecondary}>
              <Pencil size={15} /> {noGoal ? "방향 고치기" : "골대 고치기"}
            </button>
          )}
          <button type="button" onClick={() => goStage("check")} disabled={pts.length < 5 || !ballD} className={btnPrimary}>
            다음
          </button>
        </DockRow>
      </>
    );
  else if (phase === "mark" && stage === "check")
    dock = (
      <>
        <div className={noGoal ? "grid gap-2" : "grid grid-cols-2 gap-2"}>
          <label className={noGoal ? "hidden" : "flex flex-col gap-1 text-xs text-gray-400"}>
            골대 크기
            <select
              value={goalKind}
              onChange={(e) => setGoalKind(e.target.value as GoalKind)}
              className="h-11 rounded-xl bg-white/[0.09] px-3 text-base font-bold text-chalk"
            >
              {(Object.keys(GOALS) as GoalKind[]).map((k) => (
                <option key={k} value={k} className="bg-pitch">
                  {GOAL_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-gray-400">
            공 크기
            <select
              value={ballId}
              onChange={(e) => setBallId(e.target.value as (typeof BALLS)[number]["id"])}
              className="h-11 rounded-xl bg-white/[0.09] px-3 text-base font-bold text-chalk"
            >
              {BALLS.map((b) => (
                <option key={b.id} value={b.id} className="bg-pitch">
                  {b.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <DockRow>
          <button type="button" onClick={() => goStage("ball")} className={btnSecondary}>
            뒤로
          </button>
          <button type="button" onClick={() => void run()} disabled={!canRun} className={btnPrimary}>
            측정하기
          </button>
        </DockRow>
      </>
    );
  else if (phase === "running")
    dock = (
      <button disabled className={btnSecondary}>
        <Loader2 size={18} className="animate-spin" /> 분석 중…
      </button>
    );
  else if (phase === "result" && field) {
    const live = readField().find((x) => x.id === field.s.id);
    const next = live?.kicks.find((k) => k.id !== field.k.id && !k.del && !k.out && !k.app && heldVideo(k.id));
    const failed = !result || result.grade === "failed";
    dock = (
      <>
        {next ? (
          <button
            type="button"
            disabled={alt === "running"}
            onClick={() => {
              window.history.replaceState(null, "", `/analyze/freekick?field=${field.s.id}&kick=${next.id}`);
              openKick(field.s.id, next.id);
            }}
            className={btnTall}
          >
            <ChevronRight size={21} /> 다음 킥 재기
          </button>
        ) : (
          <Link href={`/admin/field/${field.s.id}`} className={btnTall}>
            <CheckCircle2 size={21} /> 비교 보기
          </Link>
        )}
        {!failed && !result?.noGoal && alt === null && (
          <button type="button" onClick={() => void runAlt()} className={`${btnSecondary} break-keep`}>
            골대 없이도 재 보기
          </button>
        )}
        <button type="button" disabled={alt === "running"} onClick={reset} className={btnSecondary}>
          <RotateCcw size={16} /> 점 고치기
        </button>
      </>
    );
  } else if (phase === "result")
    dock =
      result && result.grade !== "failed" ? (
        <div className="flex flex-col gap-2.5 short:flex-row short:lefty:flex-row-reverse">
          <button type="button" onClick={share} disabled={sharing} className={`${btnTall} short:order-last short:w-auto short:flex-[1.3] short:px-2 short:text-base`}>
            {sharing ? <Loader2 size={21} className="animate-spin" /> : <Share2 size={21} />}
            자랑하기
          </button>
          <div className="grid grid-cols-2 gap-2.5 short:flex-[2]">
            <button type="button" disabled={saving?.state === "saving"} onClick={reset} className={`${btnSecondary} px-2 short:whitespace-nowrap short:text-sm`}>
              <RotateCcw size={16} className="short:hidden" /> 점 고치기
            </button>
            {otherVideo(`${btnSecondary} px-2 short:whitespace-nowrap short:text-sm`, "다른 영상")}
          </div>
        </div>
      ) : (
        <>
          <button type="button" onClick={reset} className={btnTall}>
            <RotateCcw size={21} />
            점 고치기
          </button>
          {otherVideo(btnSecondary, "다른 영상")}
        </>
      );

  return (
    <ThumbScreen
      className={phase === "mark" ? "no-callout" : undefined}
      back={field ? { label: fieldHome(field.s.practice).back, href: `/admin/field/${field.s.id}` } : member ? { label: "홈", href: "/" } : { label: "측정 고르기", href: "/start" }}
      extra={
        phase === "mark"
          ? otherVideo("flex h-11 items-center rounded-full px-2 text-xs text-gray-400 underline", "다른 영상")
          : phase === "pick" && member && guideOpen
            ? <button type="button" onClick={() => setGuideOpen(false)} className="flex h-11 items-center rounded-full px-2 text-xs text-gray-400 underline">안내 접기</button>
          : phase === "pick" && member === null
            ? <Link href="/phone-check" className="flex h-11 items-center rounded-full px-2 text-xs text-gray-400 underline">내 폰 확인</Link>
            : undefined
      }
      top={
        <>
          {errorBox}
          {top}
        </>
      }
      dock={dock}
      upper={phase === "mark" ? (size && size.height > size.width ? "full" : "high") : "mid"}
      below={
        phase === "pick" ? (
          showGuide ? (
            <ShotTips kind="rear" />
          ) : (
            member && (
            <div className="flex shrink-0 flex-col gap-2">
              <QuickRow title="찍는 방법" onClick={() => setGuideOpen(true)} />
              <QuickRow title="내 폰 확인" href="/phone-check" />
              <QuickRow title="옆에서 찍은 슛" href="/analyze" />
            </div>
            )
          )
        ) : phase === "result" ? (
          <div className="relative flex min-h-full flex-col gap-2.5">
        {!field && saving && (
          <SaveStrip
            state={saving.state}
            dropped={"drop" in saving.rec}
            ask={saving.ask}
            isBest={!!best?.isNew}
            onRetry={() => void save(saving.rec, saving.ask)}
            onLater={() => {
              if (saving.ask) saveLater(saving.ask);
              setSaving({ ...saving, ask: null });
            }}
          />
        )}
            {resultSide}
          </div>
        ) : undefined
      }
    >
      {phase === "pick" && (
        <div key="m-pick" className="diag-in flex min-h-0 flex-1 flex-col gap-3">
          {showGuide ? (
            <RearGuideDiagram />
          ) : member && (
            <>
            <div className="flex min-h-0 flex-1 flex-col justify-center lefty:items-end">
              {!myBest && <p className="text-[28px] font-bold leading-tight tracking-tight">첫 프리킥을 재 볼까요?</p>}
              {myBest && <p className="text-sm text-gray-400">넘어야 할 기록</p>}
              {myBest && (
                <p className="mt-1 font-num text-[clamp(5rem,20dvh,10rem)] leading-tight">
                  <span className="gold-text">{myBest}</span>
                  <span className="ml-2 font-sans text-xl font-bold text-gray-400">km/h</span>
                </p>
              )}
            </div>
            </>
          )}
        </div>
      )}

      {/* 영상 — 표시와 분석에 함께 쓴다. 단계가 바뀌어도 같은 요소 (결과에선 높이만 줄인다) */}
      <div className={phase === "pick" ? "hidden" : "flex min-h-0 flex-1 flex-col gap-3"}>
        {/* 점 찍는 동안은 화면 가로를 끝까지 쓴다 (세로 폰에서 가로 영상이 조금이라도 크게) */}
        <FitBox
          aspect={size ? size.width / size.height : 16 / 9}
          className={phase === "result" ? "hidden" : phase === "mark" ? "-mx-4 w-[calc(100%+2rem)]" : ""}
          boxClassName={phase === "mark" ? "bg-black" : "rounded-2xl bg-black"}
        >
          <div ref={boxRef} className="no-callout absolute inset-0 overflow-hidden" onContextMenu={(e) => e.preventDefault()}>
          <div
            className="absolute inset-0 origin-top-left"
            style={phase === "mark" && view.z > 1 ? { transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.z})` } : undefined}
          >
          {url && (
            <video
              ref={videoRef}
              src={url}
              playsInline
              muted
              preload="auto"
              disablePictureInPicture
              disableRemotePlayback
              onLoadedMetadata={onLoaded}
              onSeeked={onSeeked}
              onLoadedData={grabFrame}
              onError={onVideoError}
              className={phase === "result" ? "hidden" : "pointer-events-none absolute inset-0 h-full w-full object-contain"}
            />
          )}
          {phase === "mark" && (
            <canvas
              ref={overlayRef}
              className={`absolute inset-0 h-full w-full ${stage === "scene" ? "pointer-events-none" : "touch-none cursor-crosshair"}`}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              onContextMenu={(e) => e.preventDefault()}
            />
          )}
          </div>
          </div>
          {phase === "mark" && (
            <canvas
              ref={loupeRef}
              width={240}
              height={240}
              className={`pointer-events-none absolute top-2 z-10 ${loupeLeft ? "left-2" : "right-2"} h-32 w-32 rounded-full border-2 border-white/70 shadow-lg shadow-black/60 ${loupe ? "" : "hidden"}`}
            />
          )}
        </FitBox>

        {/* 결과 그림: 궤적 둘레만 잘라 남는 높이를 꽉 채운다 */}
        {phase === "result" && (
          <div className="relative -mx-4 min-h-0 flex-1 overflow-hidden bg-black">
            <canvas ref={resultRef} className="absolute inset-0 h-full w-full" />
            {result?.calib && (
              <div className="pointer-events-none absolute bottom-1.5 left-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-white">
                {!result.noGoal && (
                  <>
                    <span className="text-[#ff3df5]">■</span>골대{" "}
                  </>
                )}
                <span className="ml-1 text-[#ffd34d]">━</span>공 궤적
              </div>
            )}
          </div>
        )}
        {phase === "result" && resultSpeed}
      </div>
    </ThumbScreen>
  );
}

/** 현장 기록의 킥: 스피드건과 견준 한 줄 */
function FieldLine({ practice, kick, unit, app, alt, progress }: { practice: boolean; kick: Kick; unit: Session["unit"]; app: number | null; alt: number | "running" | "none" | null; progress: number }) {
  const k = unit === "mph" ? MPH : 1;
  const e = app && kick.gun ? app / kick.gun - 1 : null;
  return (
    <div className="mt-1 break-keep text-sm text-gray-200">
      <p>
        {practice && <span className="mr-1.5 rounded bg-[#ffc53d] px-1.5 py-0.5 text-xs font-bold text-black">연습</span>}
        스피드건 {kick.gun === null ? "못 읽음" : `${Math.round(kick.gun / k)} ${unit === "mph" ? "mph" : "km/h"}`}
        {e !== null && (
          <b className={Math.abs(e) <= 0.07 ? "text-ok" : "text-[#ffc53d]"}>
            , 앱이 {Math.abs(e * 100).toFixed(1)}% {e >= 0 ? "빠르게" : "느리게"}
          </b>
        )}
      </p>
      {alt !== null && (
        <p className="text-gray-400">{alt === "running" ? `골대 없이 다시 재는 중 ${Math.round(progress * 100)}%` : alt === "none" ? "골대 없이는 못 쟀어요." : `골대 없이 재면 ${Math.round(alt / k)} ${unit === "mph" ? "mph" : "km/h"}`}</p>
      )}
    </div>
  );
}

/** 영상 확대 버튼 (한 손으로도 쓰게 엄지 구석에) */
function ZoomRow({ hint, z, onIn, onOut }: { hint: boolean; z: number; onIn: () => void; onOut: () => void }) {
  return (
    <div className="flex items-center gap-2 lefty:flex-row-reverse">
      <span className="flex-1 break-keep text-xs leading-snug text-gray-400">{hint && "영상이 작으면 키워 보세요 (두 손가락으로도 돼요)"}</span>
      <button type="button" onClick={onOut} disabled={z <= 1.01} className={`${btnSecondary} min-h-11 px-3`} aria-label="영상 작게">
        <ZoomOut size={18} />
      </button>
      <span className="w-8 text-center text-[13px] tabular-nums text-gray-300">{z.toFixed(z % 1 ? 1 : 0)}×</span>
      <button type="button" onClick={onIn} disabled={z >= ZOOMS[ZOOMS.length - 1] - 0.01} className={`${btnSecondary} min-h-11 px-3`} aria-label="영상 크게">
        <ZoomIn size={18} />
      </button>
    </div>
  );
}
