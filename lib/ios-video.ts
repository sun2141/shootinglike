"use client";

/**
 * 아이폰(특히 홈 화면에 추가한 앱 모드)에서 사진첩 영상이 검은 화면으로 남는 문제 보정.
 *
 * iOS 는 파일에서 만든 blob 주소 영상의 메타데이터·첫 장면을 늦게 올리거나 아예 안 올릴 때가 있다
 * (WebKit 버그 여러 건). 그래서
 *  1) 잠시 기다려도 첫 장면이 없으면 load() 로 다시 읽게 하고,
 *  2) 그래도 없으면 소리 없이 잠깐 재생했다 멈춰 첫 장면을 그리게 하고,
 *  3) 영상 요소가 오류를 내면 파일을 video/mp4 형식으로 다시 감싸 한 번 더 시도한다 (.mov 대응).
 */
import { useEffect, useRef, type RefObject } from "react";

/** 파일 → 영상 주소. retry 면 형식을 video/mp4 로 바꿔 감싼다 (iOS 가 quicktime·빈 형식을 거부할 때) */
export function videoUrlFor(file: File, retry = false): string {
  if (!retry) return URL.createObjectURL(file);
  return URL.createObjectURL(new Blob([file], { type: "video/mp4" }));
}

/** 첫 장면이 늦으면 다시 읽기 → 짧은 재생·정지로 깨운다. url 이 바뀔 때마다 새로 시작 */
export function useVideoWakeup(ref: RefObject<HTMLVideoElement | null>, url: string | null | undefined) {
  useEffect(() => {
    if (!url) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      const v = ref.current;
      if (!v || v.readyState >= 2 || tries >= 3) {
        window.clearInterval(timer);
        return;
      }
      tries++;
      if (tries === 1) {
        v.load();
      } else {
        const t = v.currentTime;
        v.play()
          .then(() => {
            v.pause();
            v.currentTime = t;
          })
          .catch(() => {});
      }
    }, 1200);
    return () => window.clearInterval(timer);
  }, [ref, url]);
}

/** 영상 오류 때 한 번만 형식을 바꿔 다시 시도. 성공한 새 주소를 넘기면 true */
export function useVideoErrorRetry() {
  const retried = useRef<File | null>(null);
  return (file: File | null, setUrl: (u: string) => void): boolean => {
    if (!file || retried.current === file) return false;
    retried.current = file;
    setUrl(videoUrlFor(file, true));
    return true;
  };
}
