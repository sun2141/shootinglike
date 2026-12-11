"use client";

import { useVideoErrorRetry, useVideoWakeup, videoUrlFor } from "@/lib/ios-video";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ChevronRight,
  ImageIcon,
  Loader2,
  Play,
  RefreshCw,
  Settings2,
  Share2,
} from "lucide-react";
import Link from "next/link";
import { drawLandmarks, drawConnectors } from "@/lib/canvas-utils";
import { type ReferenceCalibrationSummary } from "@/lib/analysis/reference-calibration";
import { getAnalysisFrameSize } from "@/lib/analysis/frame-size";
import { runVideoAnalysis, DEFAULT_PLAYER_HEIGHT_CM } from "@/lib/analysis/pipeline/run-analysis";
import {
  BALL_SPECS,
  DEFAULT_BALL_SIZE_ID,
  type BallSizeId,
} from "@/lib/analysis/scale-reference";
import { VisionWorkers } from "@/lib/analysis/pipeline/vision-workers";
import type { PipelineResult } from "@/lib/analysis/pipeline/types";
import { analyzeVideo } from "@/lib/ballspeed";
import type { Measurement } from "@/lib/ballspeed/types";
import { mergeMeasurement, measurementNotes, speedOnlyResult } from "@/lib/analysis/merge-measurement";
import { ShareCard } from "@/components/ShareCard";
import { ShotDiagram, ShotTips } from "@/components/ShootingGuide";
import { FpsBadge } from "@/components/FpsBadge";
import { readCaptureInfo } from "@/lib/capture-info";
import { ThumbScreen, DockRow, btnLight, btnSecondary, btnTall } from "@/components/thumb/ThumbScreen";
import { DeckCard, SwipeDeck } from "@/components/thumb/SwipeDeck";
import { chunk } from "@/lib/chunk";
import { FitBox } from "@/components/thumb/FitBox";
import html2canvas from "html2canvas";

const MAX_CLIENT_VIDEO_SIZE_BYTES = 100 * 1024 * 1024;
const OPT_IN_STORAGE_KEY = "freekickDataOptIn";
/** 영상 원본 업로드(학습 데이터 동의). 서버 비용·한도 때문에 기본은 꺼 둔다 — app/api/dataset/upload 참고 */
const DATASET_UPLOAD_ENABLED = process.env.NEXT_PUBLIC_DATASET_UPLOAD === "1";
const PLAYER_HEIGHT_STORAGE_KEY = "freekickPlayerHeightCm";
const DEFAULT_VIDEO_PREVIEW_ASPECT_RATIO = 16 / 9;
const MOBILE_VIDEO_EXTENSION_PATTERN = /\.(mp4|m4v|mov|webm|avi|mkv)$/i;

const POSE_CONNECTIONS: Array<{ start: number; end: number }> = [
  { start: 0, end: 1 },
  { start: 1, end: 2 },
  { start: 2, end: 3 },
  { start: 3, end: 7 },
  { start: 0, end: 4 },
  { start: 4, end: 5 },
  { start: 5, end: 6 },
  { start: 6, end: 8 },
  { start: 9, end: 10 },
  { start: 11, end: 12 },
  { start: 11, end: 13 },
  { start: 13, end: 15 },
  { start: 15, end: 17 },
  { start: 15, end: 19 },
  { start: 15, end: 21 },
  { start: 17, end: 19 },
  { start: 12, end: 14 },
  { start: 14, end: 16 },
  { start: 16, end: 18 },
  { start: 16, end: 20 },
  { start: 16, end: 22 },
  { start: 18, end: 20 },
  { start: 11, end: 23 },
  { start: 12, end: 24 },
  { start: 23, end: 24 },
  { start: 23, end: 25 },
  { start: 24, end: 26 },
  { start: 25, end: 27 },
  { start: 26, end: 28 },
  { start: 27, end: 29 },
  { start: 28, end: 30 },
  { start: 29, end: 31 },
  { start: 30, end: 32 },
  { start: 27, end: 31 },
  { start: 28, end: 32 },
];

const GRADE_LABEL: Record<string, string> = {
  high: "높음",
  medium: "보통",
  low: "낮음",
};

function getOrCreateDeviceId(): string {
  const existing = localStorage.getItem("deviceId");
  if (existing) return existing;

  const suffix =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  const deviceId = `device_${suffix}`;
  localStorage.setItem("deviceId", deviceId);
  return deviceId;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Canvas to Blob failed"));
    }, "image/png");
  });
}

export default function AnalyzePage() {
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoPreviewAspectRatio, setVideoPreviewAspectRatio] = useState(DEFAULT_VIDEO_PREVIEW_ASPECT_RATIO);
  const [videoPreviewError, setVideoPreviewError] = useState<string | null>(null);
  const [isModelLoading, setIsModelLoading] = useState(true);
  const [modelError, setModelError] = useState<string | null>(null);
  // 고른 영상의 fps (파일 머리에서 읽음) — 권장 60fps 인지 바로 보여 준다
  const [videoFps, setVideoFps] = useState<number | null>(null);
  const fpsFor = useRef<File | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState(0);
  const [analysisResult, setAnalysisResult] = useState<PipelineResult | null>(null);
  // 속도 측정은 ballspeed(중력 검산) 모듈이 맡는다. 포즈 파이프라인은 자세 피드백·오버레이용.
  const [measurement, setMeasurement] = useState<Measurement | null>(null);
  const [impactDetected, setImpactDetected] = useState(false);
  const [isPersistingAnalysis, setIsPersistingAnalysis] = useState(false);
  const [referenceCalibration, setReferenceCalibration] = useState<ReferenceCalibrationSummary | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const workersRef = useRef<VisionWorkers | null>(null);
  const shareCardRef = useRef<HTMLDivElement>(null);
  const videoUrlRef = useRef<string | null>(null);
  const referenceCalibrationRef = useRef<ReferenceCalibrationSummary | null>(null);
  const analysisRunIdRef = useRef(0);

  const [isSharing, setIsSharing] = useState(false);
  const [optIn, setOptIn] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem(OPT_IN_STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [playerHeightCm, setPlayerHeightCm] = useState(() => {
    if (typeof window === "undefined") return DEFAULT_PLAYER_HEIGHT_CM.toString();
    try {
      return localStorage.getItem(PLAYER_HEIGHT_STORAGE_KEY) ?? DEFAULT_PLAYER_HEIGHT_CM.toString();
    } catch {
      return DEFAULT_PLAYER_HEIGHT_CM.toString();
    }
  });
  const [playerHeightProvided, setPlayerHeightProvided] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem(PLAYER_HEIGHT_STORAGE_KEY) !== null;
    } catch {
      return false;
    }
  });
  const [ballSizeId, setBallSizeId] = useState<BallSizeId>(DEFAULT_BALL_SIZE_ID);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  // 아이폰에서 사진첩 영상이 검게 남을 때 깨우기 · 오류면 형식 바꿔 한 번 더
  useVideoWakeup(videoRef, videoUrl);
  const retryVideo = useVideoErrorRetry();

  const revokeCurrentVideoUrl = useCallback(() => {
    if (videoUrlRef.current) {
      URL.revokeObjectURL(videoUrlRef.current);
      videoUrlRef.current = null;
    }
  }, []);

  const syncVideoPreview = useCallback((video: HTMLVideoElement) => {
    const width = video.videoWidth;
    const height = video.videoHeight;

    if (width > 0 && height > 0) {
      setVideoPreviewAspectRatio(width / height);
    }

    if (canvasRef.current) {
      const frameSize = getAnalysisFrameSize(video);
      canvasRef.current.width = frameSize.width || width || canvasRef.current.clientWidth || 1;
      canvasRef.current.height = frameSize.height || height || canvasRef.current.clientHeight || 1;
    }

    setVideoPreviewError(null);
  }, []);

  useEffect(() => {
    let disposed = false;
    let workers: VisionWorkers | null = null;

    try {
      workers = new VisionWorkers();
      workersRef.current = workers;
    } catch (error) {
      console.error("Worker creation failed", error);
      queueMicrotask(() => {
        if (disposed) return;
        setModelError("자세 분석 모델을 시작하지 못했습니다. 구속 측정은 그대로 됩니다.");
        setIsModelLoading(false);
      });
      return () => {
        disposed = true;
      };
    }

    workers.ready
      .then(() => {
        if (!disposed) setIsModelLoading(false);
      })
      .catch((error: Error) => {
        if (disposed) return;
        console.error("Model init failed", error);
        setModelError("자세 분석 모델을 불러오지 못했습니다(네트워크 확인). 구속 측정은 그대로 됩니다.");
        setIsModelLoading(false);
      });

    return () => {
      disposed = true;
      analysisRunIdRef.current += 1;
      workers?.terminate();
      workersRef.current = null;
    };
  }, []);

  useEffect(() => {
    return () => {
      analysisRunIdRef.current += 1;
      revokeCurrentVideoUrl();
    };
  }, [revokeCurrentVideoUrl]);

  useEffect(() => {
    try {
      localStorage.setItem(OPT_IN_STORAGE_KEY, String(optIn));
    } catch {
      // Ignore storage failures; opt-in still works for the current page session.
    }
  }, [optIn]);

  useEffect(() => {
    try {
      localStorage.setItem(PLAYER_HEIGHT_STORAGE_KEY, playerHeightCm);
    } catch {
      // Ignore storage failures; the current state remains usable.
    }
  }, [playerHeightCm]);

  useEffect(() => {
    referenceCalibrationRef.current = referenceCalibration;
  }, [referenceCalibration]);

  useEffect(() => {
    let disposed = false;

    fetch("/api/reference-calibration", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { calibration?: ReferenceCalibrationSummary } | null) => {
        if (disposed) return;
        setReferenceCalibration(data?.calibration ?? null);
      })
      .catch(() => {
        if (!disposed) setReferenceCalibration(null);
      });

    return () => {
      disposed = true;
    };
  }, []);

  const persistAnalysis = useCallback(
    async (result: PipelineResult) => {
      if (result.estimatedSpeedKmh <= 0 || result.confidence === "failed") return;

      try {
        const deviceId = getOrCreateDeviceId();

        await fetch("/api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deviceId,
            nickname: "Guest Player",
            estimatedSpeedKmh: result.estimatedSpeedKmh,
            formScore: result.formResult.score,
            kickType: result.kickType,
            ballDisplacementPx: result.ballDisplacementPx,
            kickerHeightPx: result.kickerHeightPx,
          }),
        });

        if (DATASET_UPLOAD_ENABLED && optIn && videoFile) {
          const formData = new FormData();
          formData.append("video", videoFile);
          formData.append("deviceId", deviceId);
          formData.append("speed", result.estimatedSpeedKmh.toString());

          await fetch("/api/dataset/upload", {
            method: "POST",
            body: formData,
          });
        }
      } catch (error) {
        console.error("Failed to persist analysis", error);
      }
    },
    [optIn, videoFile]
  );

  const acceptVideoFile = useCallback(
    (file: File) => {
      const isVideoFile =
        file.type.startsWith("video/") ||
        (!file.type && MOBILE_VIDEO_EXTENSION_PATTERN.test(file.name));

      if (!isVideoFile) {
        alert("영상 파일만 업로드할 수 있습니다.");
        return;
      }

      if (file.size > MAX_CLIENT_VIDEO_SIZE_BYTES) {
        alert("100MB 이하의 짧은 영상을 업로드해 주세요.");
        return;
      }

      analysisRunIdRef.current += 1;
      revokeCurrentVideoUrl();

      const nextUrl = videoUrlFor(file);
      videoUrlRef.current = nextUrl;
      setVideoFps(null);
      fpsFor.current = file;
      readCaptureInfo(file)
        .then((c) => {
          if (fpsFor.current === file) setVideoFps(c.container.fps);
        })
        .catch(() => {
          // fps 를 못 읽어도 측정은 그대로
        });
      setVideoFile(file);
      setVideoUrl(nextUrl);
      setAnalysisResult(null);
      setMeasurement(null);
      setImpactDetected(false);
      setAnalysisProgress(0);
      setVideoPreviewAspectRatio(DEFAULT_VIDEO_PREVIEW_ASPECT_RATIO);
      setVideoPreviewError(null);
      setIsAnalyzing(false);
      setIsPersistingAnalysis(false);
      workersRef.current?.reset();
    },
    [revokeCurrentVideoUrl]
  );

  const handleFileUpload = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (file) acceptVideoFile(file);
    },
    [acceptVideoFile]
  );

  const resetVideo = useCallback(() => {
    analysisRunIdRef.current += 1;
    videoRef.current?.pause();
    revokeCurrentVideoUrl();
    setVideoFile(null);
    setVideoUrl(null);
    setVideoPreviewAspectRatio(DEFAULT_VIDEO_PREVIEW_ASPECT_RATIO);
    setVideoPreviewError(null);
    setAnalysisResult(null);
    setMeasurement(null);
    setImpactDetected(false);
    setAnalysisProgress(0);
    setIsAnalyzing(false);
    setIsPersistingAnalysis(false);
    workersRef.current?.reset();
  }, [revokeCurrentVideoUrl]);

  const reloadForAnotherVideo = useCallback(() => {
    if (isPersistingAnalysis) return;
    analysisRunIdRef.current += 1;
    videoRef.current?.pause();
    workersRef.current?.reset();
    revokeCurrentVideoUrl();
    window.location.reload();
  }, [isPersistingAnalysis, revokeCurrentVideoUrl]);

  const startAnalysis = useCallback(async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const workers = workersRef.current;

    // 자세 모델이 없어도 구속은 잴 수 있다. 모델 로딩 중일 때만 막는다.
    if (!video || !canvas || isModelLoading) return;
    const poseAvailable = Boolean(workers) && !modelError;

    const runId = analysisRunIdRef.current + 1;
    analysisRunIdRef.current = runId;

    setAnalysisResult(null);
    setMeasurement(null);
    setImpactDetected(false);
    setAnalysisProgress(0);
    setIsAnalyzing(true);

    try {
      const result = poseAvailable
        ? await runVideoAnalysis({
        video,
        workers: workers!,
        playerHeightCm: Number.parseFloat(playerHeightCm),
        playerHeightProvided,
        ballSizeId,
        calibration: referenceCalibrationRef.current,
        isCancelled: () => analysisRunIdRef.current !== runId,
        onProgress: ({ progress }) => {
          if (analysisRunIdRef.current === runId) setAnalysisProgress(Math.round(progress * 0.5));
        },
        onFrame: ({ observation, snapshot, frameWidth, frameHeight }) => {
          if (analysisRunIdRef.current !== runId) return;

          if (canvas.width !== frameWidth) canvas.width = frameWidth;
          if (canvas.height !== frameHeight) canvas.height = frameHeight;

          const ctx = canvas.getContext("2d");
          if (!ctx) return;

          ctx.clearRect(0, 0, canvas.width, canvas.height);

          for (const landmarks of observation.landmarks) {
            drawLandmarks(ctx, landmarks);
            drawConnectors(ctx, landmarks, POSE_CONNECTIONS, {
              color: "rgba(0, 255, 0, 0.7)",
              lineWidth: 3,
            });
          }

          if (snapshot.ball) {
            const [x, y, width, height] = snapshot.ball.bbox;
            ctx.strokeStyle = "rgba(4, 217, 255, 0.9)";
            ctx.lineWidth = 3;
            ctx.strokeRect(x, y, width, height);
          }

          if (snapshot.trail.length > 1) {
            ctx.beginPath();
            ctx.strokeStyle = "rgba(255, 165, 0, 0.5)";
            ctx.lineWidth = 2;
            snapshot.trail.forEach((point, index) => {
              if (index === 0) ctx.moveTo(point.x, point.y);
              else ctx.lineTo(point.x, point.y);
            });
            ctx.stroke();
          }

          if (snapshot.impactJustDetected) setImpactDetected(true);
        },
          })
        : null;

      if (analysisRunIdRef.current !== runId) return;

      // 속도는 ballspeed 로 다시 잰다. 중력 검산을 통과한 값만 기록·공유된다.
      let measured: Measurement | null = null;
      if (videoFile) {
        try {
          measured = await analyzeVideo(videoFile, {
            ballSize: ballSizeId,
            onProgress: (p) => {
              if (analysisRunIdRef.current === runId) setAnalysisProgress(50 + Math.round(p * 50));
            },
          });
        } catch (error) {
          console.error("ballspeed measurement failed", error);
        }
      }
      if (analysisRunIdRef.current !== runId) return;

      if (!measured && !result) throw new Error("영상을 분석하지 못했습니다.");
      const finalResult = result
        ? (measured ? mergeMeasurement(result, measured) : result)
        : speedOnlyResult(measured!);
      setMeasurement(measured);
      setIsAnalyzing(false);
      setImpactDetected(finalResult.impactDetected);
      setAnalysisResult(finalResult);
      setIsPersistingAnalysis(true);
      persistAnalysis(finalResult).finally(() => {
        if (analysisRunIdRef.current === runId) setIsPersistingAnalysis(false);
      });
    } catch (error) {
      console.error("Analysis failed", error);
      if (analysisRunIdRef.current !== runId) return;
      setIsAnalyzing(false);
      alert("분석 중 오류가 발생했습니다. 다른 영상으로 다시 시도해 주세요.");
    }
  }, [ballSizeId, isModelLoading, modelError, persistAnalysis, playerHeightCm, playerHeightProvided, videoFile]);

  const triggerDownload = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "freekick-result.png";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleShare = async () => {
    if (!shareCardRef.current || !analysisResult || analysisResult.confidence === "failed") return;
    setIsSharing(true);

    try {
      const canvas = await html2canvas(shareCardRef.current, {
        backgroundColor: "#000000",
        scale: 2,
      });
      const blob = await canvasToBlob(canvas);
      const file = new File([blob], "freekick-result.png", { type: "image/png" });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            title: "킥도사 Kick Guru",
            text: `I just hit ${analysisResult.estimatedSpeedKmh}km/h with a form score of ${analysisResult.formResult.score}!`,
            files: [file],
          });
        } catch (shareError) {
          const isAbort = shareError instanceof DOMException && shareError.name === "AbortError";
          if (!isAbort) triggerDownload(blob);
        }
      } else {
        triggerDownload(blob);
      }
    } catch (error) {
      console.error("Failed to generate share image", error);
      alert("결과 이미지를 만들지 못했습니다. 다시 시도해 주세요.");
    } finally {
      setIsSharing(false);
    }
  };

  // 자세 분석 모델 상태 — 구속 측정은 모델 없이도 되므로, 사용자에게는 준비 중일 때만 짧게 알린다
  /** 첫 화면 가운데를 촬영 요령 대신 추가 설정(키·공 규격)으로 바꿔 보기 */
  const [settingsOpen, setSettingsOpen] = useState(false);
  const modelStatusText = isModelLoading ? "준비 중…" : modelError ? "자세 분석 없이 측정" : "";
  const uncertainty = analysisResult?.speedUncertainty ?? null;

  const shareCardHost = (
    <div className="absolute -left-[9999px] -top-[9999px]">
      {analysisResult && (
        <ShareCard
          ref={shareCardRef}
          speed={analysisResult.estimatedSpeedKmh}
          formScore={analysisResult.formResult.score}
          kickType={analysisResult.kickType}
        />
      )}
    </div>
  );

  const failed = analysisResult?.confidence === "failed";
  const ballLabel = BALL_SPECS.find((b) => b.id === ballSizeId)?.label ?? "공 규격";
  const modelLine = modelStatusText ? (
    <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--color-neon-green)] lefty:flex-row-reverse">
      {isModelLoading && <Loader2 size={13} className="animate-spin" />}
      {modelError && <AlertTriangle size={13} className="text-yellow-300" />}
      {modelStatusText}
    </p>
  ) : null;

  /* ── 결과 카드 (좌우로 넘김) ── */
  const resultCards: { label: string; node: React.ReactNode }[] = [];
  if (analysisResult) {
    resultCards.push({
      label: "구속",
      node: (
        <DeckCard className="items-center justify-center border-t-4 border-t-[var(--color-neon-green)] text-center">
          <div className="text-sm text-gray-400">구속</div>
          {failed ? (
            <>
              <div className="mt-1 text-3xl font-black text-yellow-300">판정 보류</div>
              <div className="mt-2 break-keep text-xs text-gray-300">스케일을 검증하지 못해 속도를 기록하지 않았어요. 옆으로 넘겨 이유를 보세요.</div>
            </>
          ) : (
            <>
              <div className="flex items-baseline gap-2">
                <span className="text-6xl font-black leading-none">{analysisResult.estimatedSpeedKmh}</span>
                <span className="font-mono text-sm font-bold text-[var(--color-neon-green)]">km/h</span>
              </div>
              {uncertainty && (
                <div className="mt-2 text-xs text-gray-300">
                  실제는 {uncertainty.lowKmh}~{uncertainty.highKmh} km/h 사이 · 믿을 만한 정도 {GRADE_LABEL[uncertainty.grade]}
                </div>
              )}
              <div className="mt-1 text-xs text-gray-500">
                {measurement?.gravityCheck ? "중력 검산 통과" : `공 위치 ${analysisResult.trajectoryPoints}곳으로 계산`}
              </div>
            </>
          )}
          {analysisResult.referenceDistance && analysisResult.estimatedDistanceMeters !== undefined && (
            <div className="mt-1 text-xs text-[var(--color-neon-blue)]">날아간 거리 {analysisResult.estimatedDistanceMeters.toFixed(1)} m</div>
          )}
          {uncertainty?.grade === "low" && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-yellow-300/30 bg-yellow-300/10 px-3 py-2 text-left text-xs text-yellow-100">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              <span className="break-keep">촬영 조건이 좋지 않아 참고용이에요. 다음 카드의 안내대로 다시 찍으면 정확해져요.</span>
            </div>
          )}
        </DeckCard>
      ),
    });
    if (measurement)
      resultCards.push({
        label: "검증",
        node: (
          <DeckCard className={`justify-center border-t-4 ${measurement.verified ? "border-t-[var(--color-neon-blue)]/60" : "border-t-yellow-400/70"}`}>
            <h3 className="mb-3 flex items-center gap-2 text-base font-bold">
              <Activity size={18} className={measurement.verified ? "text-[var(--color-neon-blue)]" : "text-yellow-400"} />
              {measurement.verified ? "측정 검증 통과" : "속도 판정 보류 — 이유"}
            </h3>
            {measurement.verified ? (
              <>
                <div className="grid grid-cols-2 gap-3 text-center">
                  {[
                    ["발사각", measurement.launchAngleDeg !== null ? `${measurement.launchAngleDeg.toFixed(0)}°` : "—"],
                    ["체공시간", measurement.flightTimeS !== null ? `${measurement.flightTimeS.toFixed(2)}초` : "—"],
                    ["비행거리", measurement.straightDistanceM !== null ? `${measurement.straightDistanceM.toFixed(1)}m` : "—"],
                    ["잰 중력 (9.8 정상)", measurement.gravityCheck ? measurement.gravityCheck.measuredVerticalAccel.toFixed(1) : "—"],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-xl bg-black/30 py-2">
                      <div className="text-[11px] text-gray-500">{k}</div>
                      <div className="text-xl font-bold">{v}</div>
                    </div>
                  ))}
                </div>
                <p className="mt-3 break-keep text-xs leading-snug text-gray-400">
                  날아가는 공은 중력대로(9.8 m/s²) 떨어져요. 영상에서 잰 값이 여기에 맞아야 거리 계산이 맞은 것이라, 통과한 기록만 저장·공유돼요.
                </p>
              </>
            ) : (
              <>
                <ul className="space-y-1.5">
                  {measurementNotes(measurement)
                    .slice(0, 4)
                    .map((note, index) => (
                      <li key={index} className="flex items-start gap-2 text-[13px] leading-snug text-yellow-100/90">
                        <span className="text-yellow-400">!</span>
                        <span className="break-keep">{note}</span>
                      </li>
                    ))}
                </ul>
                <p className="mt-3 text-[11px] text-gray-400">잘 나오는 조건: 옆에서 직각 · 60fps · 공이 너무 작지 않게 · 폰 고정 · 킥 앞뒤 2~3초</p>
              </>
            )}
          </DeckCard>
        ),
      });
    resultCards.push({
      label: "자세",
      node: (
        <DeckCard className="relative justify-center gap-4 border-t-4 border-t-[var(--color-neon-blue)] text-center">
          <div>
            <div className="text-sm text-gray-400">자세 점수</div>
            <div className="text-5xl font-black leading-tight">{analysisResult.formResult.score}</div>
            <div className="font-mono text-sm font-bold text-[var(--color-neon-blue)]">/ 100점</div>
            <div className="mt-1 text-xs text-gray-500">차는 자세를 본 점수예요</div>
          </div>
          <div className="mx-auto w-full max-w-[16rem] rounded-xl bg-black/30 py-2.5">
            <div className="text-xs text-gray-400">킥 유형</div>
            <div className="text-xl font-bold">{analysisResult.kickType}</div>
          </div>
        </DeckCard>
      ),
    });
    chunk(analysisResult.feedbacks, 3).forEach((group, gi, all) =>
      resultCards.push({
        label: all.length > 1 ? `피드백 ${gi + 1}` : "피드백",
        node: (
          <DeckCard className="justify-center border-t-4 border-t-[var(--color-neon-green)]/50">
            <h3 className="mb-3 flex items-center gap-2 text-base font-bold">
              <Activity size={18} className="text-[var(--color-neon-green)]" />
              자세 피드백
            </h3>
            <ul className="space-y-2.5">
              {group.map((feedback, index) => (
                <li key={index} className="flex items-start gap-2.5 text-sm leading-snug text-gray-300">
                  <span className="text-[var(--color-neon-green)]">✓</span>
                  <span className="break-keep">{feedback}</span>
                </li>
              ))}
            </ul>
          </DeckCard>
        ),
      }),
    );
  }

  /* ── 위: 반대편 위 구석 (보기만) ── */
  const top = !videoUrl ? (
    <div key="t-start" className="diag-in">
      <h1 className="text-2xl font-bold">구속 측정</h1>
      <p className="mt-1 break-keep text-sm text-gray-400">옆에서 찍은 영상 · 조건이 안 맞으면 속도 대신 이유를 알려드려요</p>
      {modelLine}
    </div>
  ) : analysisResult ? (
    <div key="t-result" className="diag-in">
      <h1 className="text-2xl font-bold">측정 결과</h1>
      <p className="mt-1 text-sm text-gray-400">옆으로 넘겨 검증 · 자세 · 피드백</p>
    </div>
  ) : isAnalyzing ? (
    <div key="t-run" className="w-full">
      <h1 className="flex items-center gap-2 text-2xl font-bold lefty:flex-row-reverse">
        <Activity size={20} className="animate-pulse text-[var(--color-neon-green)]" />
        분석 중 {analysisProgress}%
      </h1>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-white/10">
        <div className="h-full bg-[var(--color-neon-green)] transition-all" style={{ width: `${analysisProgress}%` }} />
      </div>
      <p className="mt-1.5 text-xs text-gray-500">화면을 끄지 말고 기다려 주세요</p>
    </div>
  ) : (
    <div key="t-ready" className="diag-in">
      <h1 className="text-2xl font-bold">이 영상으로 잴까요?</h1>
      <p className="mt-1 break-keep text-sm text-gray-400">킥 앞뒤 2~3초만 있으면 충분해요</p>
      <FpsBadge fps={videoFps} className="mt-1.5" />
      {modelLine}
    </div>
  );

  /* ── 엄지 구석: 누르는 것 ── */
  // 처음 화면: 프리킥 측정과 같은 버튼 하나 — 폰이 앨범/카메라 중 고르게 해 준다
  const dock = !videoUrl ? (
    <>
      <label className={`${btnTall} cursor-pointer`}>
        <input type="file" accept="video/*" className="hidden" onChange={handleFileUpload} />
        <ImageIcon size={26} />
        <span className="leading-tight">
          영상 고르기
          <br />
          촬영하기
        </span>
        <span className="text-[11px] font-medium leading-snug opacity-70">촬영은 60fps 로 맞추고</span>
      </label>
      <button
        type="button"
        onClick={() => setSettingsOpen((o) => !o)}
        aria-pressed={settingsOpen}
        className="flex min-h-10 w-full items-center gap-1.5 rounded-2xl border border-white/15 bg-white/5 px-3 py-1.5 text-left text-xs leading-snug text-gray-300"
      >
        <Settings2 size={14} className="shrink-0" />
        <span className="min-w-0 break-keep">
          {settingsOpen ? (
            "설정 닫기"
          ) : (
            <>
              추가 설정
              <span className="block text-[11px] text-gray-500">
                {ballLabel.split(" (")[0]} · 키 {playerHeightCm || "-"}cm
              </span>
            </>
          )}
        </span>
      </button>
      <Link
        href="/analyze/freekick"
        className="flex w-full items-center justify-between gap-1 rounded-2xl border border-[var(--color-neon-blue)]/40 bg-[var(--color-neon-blue)]/10 px-3 py-1.5 text-xs leading-snug"
      >
        <span className="min-w-0 break-keep text-gray-300">
          공 뒤 대각선? <strong className="text-[var(--color-neon-blue)]">프리킥 측정</strong>
        </span>
        <ChevronRight size={14} className="shrink-0 text-[var(--color-neon-blue)]" />
      </Link>
    </>
  ) : analysisResult ? (
    <DockRow>
      <button
        onClick={handleShare}
        disabled={isSharing || failed}
        className={btnSecondary}
        aria-label="결과 공유"
      >
        {isSharing ? <Loader2 size={18} className="animate-spin" /> : <Share2 size={18} />}
        공유
      </button>
      <button onClick={reloadForAnotherVideo} disabled={isPersistingAnalysis} className={btnLight}>
        {isPersistingAnalysis ? <Loader2 size={18} className="animate-spin" /> : <RefreshCw size={18} />}
        {isPersistingAnalysis ? "결과 저장 중" : "다른 영상 분석"}
      </button>
    </DockRow>
  ) : isAnalyzing ? (
    <button disabled className={btnSecondary}>
      <Loader2 size={18} className="animate-spin" />
      분석 중…
    </button>
  ) : (
    <DockRow>
      <button onClick={resetVideo} className={btnSecondary}>
        <RefreshCw size={18} />
        다른 영상
      </button>
      <button onClick={startAnalysis} disabled={isModelLoading} className={btnLight}>
        {isModelLoading ? <Loader2 className="animate-spin" size={18} /> : <Play size={18} />}
        {isModelLoading ? "준비 중" : "측정 시작"}
      </button>
    </DockRow>
  );

  return (
    <>
      <ThumbScreen back={{ label: "측정 고르기", href: "/start" }} top={top} dock={dock} side={!videoUrl ? <ShotTips kind="side" /> : undefined}>
        {!videoUrl ? (
          <div key={settingsOpen ? "m-settings" : "m-guide"} className="diag-in flex min-h-0 flex-1 flex-col gap-2">
            {modelError && (
              <div className="flex shrink-0 items-start gap-2 rounded-xl border border-yellow-300/30 bg-yellow-300/10 px-3 py-2 text-xs text-yellow-100">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span className="break-keep">{modelError}</span>
              </div>
            )}
            {settingsOpen ? (
              /* 꼭 필요하지 않은 입력: 공 규격(기본 5호)·키(자세 분석용) */
              <div className="flex min-h-0 flex-1 flex-col justify-center gap-2">
                <label className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-black/20 px-4 py-3">
                  <span className="text-sm font-bold text-white">차는 사람 키</span>
                  <span className="flex items-center gap-2">
                    <input
                      type="number"
                      min="120"
                      max="220"
                      inputMode="decimal"
                      value={playerHeightCm}
                      onChange={(e) => {
                        setPlayerHeightCm(e.target.value);
                        setPlayerHeightProvided(true);
                      }}
                      className="w-24 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-right text-base font-bold text-white outline-none focus:border-[var(--color-neon-green)]"
                      aria-label="Player height in centimeters"
                    />
                    <span className="font-mono text-xs text-gray-400">cm</span>
                  </span>
                </label>
                {/* The ball is a ruler of known size, so the height is optional. */}
                <label className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-black/20 px-4 py-3">
                  <span className="text-sm font-bold text-white">공 규격</span>
                  <select
                    value={ballSizeId}
                    onChange={(e) => setBallSizeId(e.target.value as BallSizeId)}
                    className="rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-base font-bold text-white outline-none focus:border-[var(--color-neon-green)]"
                    aria-label="Ball size"
                  >
                    {BALL_SPECS.map((spec) => (
                      <option key={spec.id} value={spec.id} className="bg-black">
                        {spec.label}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="break-keep px-1 text-xs leading-snug text-gray-500">
                  구속은 크기가 정해진 <strong className="text-gray-300">공</strong>을 자로 삼아 계산하고, 날아가는 공이 중력대로 떨어지는지 한 번 더
                  확인해요. 키는 자세 분석에만 쓰여 구속에는 영향이 없어요.
                </p>
                {DATASET_UPLOAD_ENABLED && (
                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-5 w-5 cursor-pointer accent-[var(--color-neon-green)]"
                      checked={optIn}
                      onChange={(e) => setOptIn(e.target.checked)}
                    />
                    <span className="flex flex-col">
                      <span className="text-sm font-bold text-white">AI 학습 데이터 제공 동의 (선택)</span>
                      <span className="mt-0.5 text-xs text-gray-400">동의하면 영상이 안전하게 저장되어 프리킥 전용 AI 모델 학습에 쓰여요.</span>
                    </span>
                  </label>
                )}
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 items-center justify-center">
                <ShotDiagram kind="side" className="h-full max-h-[220px] w-full" />
              </div>
            )}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            {/* 영상은 단계가 바뀌어도 같은 요소 — 결과가 나오면 높이만 줄인다 (그려 둔 궤적 유지) */}
            <FitBox
              aspect={videoPreviewAspectRatio}
              className={analysisResult ? "h-[34%] flex-none" : ""}
              boxClassName="rounded-xl border border-white/10 bg-black"
            >
              <video
                key={videoUrl}
                ref={videoRef}
                src={videoUrl}
                className="absolute inset-0 h-full w-full object-contain"
                controls
                playsInline
                muted
                preload="auto"
                onError={() => {
                  const ok = retryVideo(videoFile, (u) => {
                    if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
                    videoUrlRef.current = u;
                    setVideoUrl(u);
                  });
                  if (!ok) setVideoPreviewError("이 영상을 열지 못했어요. 다른 영상을 고르거나 사파리에서 열어 다시 시도해 주세요.");
                }}
                onLoadedMetadata={(e) => {
                  syncVideoPreview(e.currentTarget);
                }}
                onLoadedData={(e) => {
                  syncVideoPreview(e.currentTarget);
                }}
                onCanPlay={(e) => {
                  syncVideoPreview(e.currentTarget);
                }}
              >
                브라우저가 영상 미리보기를 지원하지 않습니다.
              </video>
              <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full object-contain" />

              {videoPreviewError && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/80 px-6 text-center text-sm text-yellow-100">
                  {videoPreviewError}
                </div>
              )}

              {impactDetected && !analysisResult && (
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 animate-bounce whitespace-nowrap rounded-full border border-[var(--color-neon-green)] bg-[var(--color-neon-green)]/20 px-5 py-1.5 font-mono text-sm font-bold text-[var(--color-neon-green)]">
                  킥 순간을 찾았어요
                </div>
              )}
            </FitBox>

            {analysisResult && (
              <SwipeDeck labels={resultCards.map((c) => c.label)}>
                {resultCards.map((c) => (
                  <div key={c.label} className="h-full">
                    {c.node}
                  </div>
                ))}
              </SwipeDeck>
            )}
          </div>
        )}
      </ThumbScreen>
      {shareCardHost}
    </>
  );
}
