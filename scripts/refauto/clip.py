"""관리자 수정 화면용 짧은 영상과, 그 영상의 다른 장면에 찍은 점을 기준 장면 좌표로 옮기기.

기준 장면 한 장에서는 공이 발에 가려 보이지 않을 때가 많다 (손으로 든 영상은 킥 직전 한 장을 쓴다).
그래서 킥마다 킥 약 5초 전 ~ 2초 뒤를 작은 영상(가로 640)으로 만들어 올리고,
화면에서 공이 잘 보이는 장면을 골라 찍게 한다.
- 삼각대 영상: 모든 장면의 좌표가 기준 장면과 같다 → 그대로 쓴다
- 손으로 든 영상: 찍은 장면 → 기준 장면 호모그래피(track.Stabilizer)로 옮긴다
"""
from pathlib import Path

import cv2
import numpy as np

CLIP_W = 640
# 뒤쪽은 공이 골대에 닿는 것까지 보이게 (보통 킥 뒤 1.0~1.7초)
BEFORE_S, AFTER_S = 5.0, 2.0
# 영상 길이·크기 종류: (킥 몇 초 전, 몇 초 뒤, 가로). 제외한 킥은 보기만 하므로 작게 만든다 (DB 용량)
KINDS = {"full": (BEFORE_S, AFTER_S, CLIP_W), "short": (2.0, AFTER_S, CLIP_W), "small": (2.0, AFTER_S, 480)}
EXCLUDED = ("auto_excluded", "rejected")
# 프리킥 장면을 못 찾은 영상: 앞부분만 통째로 (초, 가로)
PREVIEW_S, PREVIEW_W = 20.0, 480
# 서버가 받는 한 파일 크기 한도(1.5MB)보다 넉넉히 작게
MAX_BYTES = 1_100_000


def _write(video, start, stop, step, width, path):
    cap = cv2.VideoCapture(str(video))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    cap.set(cv2.CAP_PROP_POS_FRAMES, start)
    wr = None
    count = 0
    i = start
    while i < stop:
        ok, f = cap.read()
        if not ok:
            break
        if (i - start) % step == 0:
            if wr is None:
                h0, w0 = f.shape[:2]
                w = min(width, w0) // 2 * 2
                h = int(round(h0 * w / w0 / 2)) * 2
                wr = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"avc1"), fps / step, (w, h))
                if not wr.isOpened():
                    cap.release()
                    return 0, fps
            if f.shape[1] != w or f.shape[0] != h:
                f = cv2.resize(f, (w, h), interpolation=cv2.INTER_AREA)
            wr.write(f)
            count += 1
        i += 1
    cap.release()
    if wr is not None:
        wr.release()
    return count, fps


def kind_of(k):
    """이 킥에 맞는 짧은 영상 종류. 제외한 킥은 짧게, 그중 속도도 없는 킥은 더 작게."""
    if k.get("status") not in EXCLUDED:
        return "full"
    return "short" if (k.get("fit") or {}).get("speed_kmh") is not None else "small"


def made_kind(c):
    """이미 만든 짧은 영상의 종류 (없거나 옛 길이면 None)."""
    if not c or c.get("after") != AFTER_S:
        return None
    return c.get("kind", "full")


def write_clip(video, kick_no, frame, clip_dir, kind="full"):
    """킥 순간 frame 앞뒤를 짧은 H.264 영상으로. 성공하면 {file, start, step, count, fps, after, kind}, 못 만들면 None
    (그때 전에 만든 영상은 그대로 둔다).
    start + i*step = 영상 i 번째 장면의 원본 프레임 번호."""
    before, after, width = KINDS[kind]
    video = Path(video)
    cap = cv2.VideoCapture(str(video))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    cap.release()
    start = max(0, int(frame - round(before * fps)))
    stop = int(frame + round(after * fps))
    if n:
        stop = min(stop, n)
    r = _fit(video, start, stop, fps, width, Path(clip_dir), f"{video.stem}_k{kick_no}.mp4")
    return {**r, "after": after, "kind": kind} if r else None


def write_preview(video, clip_dir):
    """프리킥 장면을 못 찾은 영상의 앞부분. 모양은 write_clip 과 같고, 원본이 더 길면 part=True."""
    video = Path(video)
    cap = cv2.VideoCapture(str(video))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    cap.release()
    stop = round(PREVIEW_S * fps)
    r = _fit(video, 0, min(stop, n) if n else stop, fps, PREVIEW_W, Path(clip_dir), f"{video.stem}_all.mp4")
    return {**r, "part": bool(n and n > stop + fps)} if r else None


def _fit(video, start, stop, fps, width, clip_dir, name):
    """[start, stop) 장면을 MAX_BYTES 안으로. 성공하면 {file, start, step, count, fps}."""
    clip_dir.mkdir(parents=True, exist_ok=True)
    path, tmp = clip_dir / name, clip_dir / f"tmp_{name}"
    step = 2 if fps > 45 else 1
    # 너무 크면 장면 수·크기를 줄여 다시 (세로 영상은 가로 480 도 커서 360 까지)
    for st, w in ((step, width), (step * 2, width), (step * 2, min(width, 480)), (step * 2, 360), (step * 3, 270)):
        try:
            count, fps = _write(video, start, stop, st, w, tmp)
        except cv2.error:
            count = 0
        if count and tmp.exists() and 0 < tmp.stat().st_size <= MAX_BYTES:
            tmp.replace(path)
            return {"file": path.name, "start": start, "step": st, "count": count, "fps": round(fps / st, 3)}
    try:
        tmp.unlink()
    except OSError:
        pass
    return None


def _map(H, pts):
    a = np.float32(pts).reshape(-1, 1, 2)
    return cv2.perspectiveTransform(a, H).reshape(-1, 2).tolist()


def clicks_to_ref(mk, rd, stab, ref_frame):
    """관리자 화면에서 기준 장면이 아닌 장면(frames: {도구: 원본 프레임 번호})에 찍은 점을 기준 장면 좌표로.
    삼각대 영상(stab None)은 좌표가 같아 그대로 둔다."""
    frames = mk.get("frames") or {}
    if stab is None or not frames:
        return mk
    mk = dict(mk)
    cache = {}

    def H_of(n):
        if n not in cache:
            f = rd.frame(int(n))
            cache[n] = None if f is None else stab.H(f)
        return cache[n]

    for tool, n in frames.items():
        if n is None or int(n) == int(ref_frame):
            continue
        H = H_of(n)
        if H is None:
            continue
        if tool == "ball" and "ball" in mk:
            x, y, d = mk["ball"]
            (x2, y2), (x3, _) = _map(H, [[x, y], [x + d / 2, y]])
            mk["ball"] = [x2, y2, 2 * abs(x3 - x2)]
        elif tool == "kicker" and "kicker" in mk:
            mk["kicker"] = _map(H, mk["kicker"])
        elif tool == "goal" and "goal" in mk:
            mk["goal"] = _map(H, mk["goal"])
        elif tool == "goal" and "goal_partial" in mk:
            gp = dict(mk["goal_partial"])
            gp["corners"] = [None if p is None else _map(H, [p])[0] for p in gp.get("corners") or []]
            gp["lines"] = {k: _map(H, v) for k, v in (gp.get("lines") or {}).items() if v}
            mk["goal_partial"] = gp
    return mk
