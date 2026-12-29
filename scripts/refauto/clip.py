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


def write_clip(video, kick_no, frame, clip_dir):
    """킥 순간 frame 앞뒤를 짧은 H.264 영상으로. 성공하면 {file, start, step, count, fps, after}, 못 만들면 None
    (그때 전에 만든 영상은 그대로 둔다).
    start + i*step = 영상 i 번째 장면의 원본 프레임 번호."""
    video = Path(video)
    clip_dir = Path(clip_dir)
    clip_dir.mkdir(parents=True, exist_ok=True)
    cap = cv2.VideoCapture(str(video))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    cap.release()
    start = max(0, int(frame - round(BEFORE_S * fps)))
    stop = int(frame + round(AFTER_S * fps))
    if n:
        stop = min(stop, n)
    path = clip_dir / f"{video.stem}_k{kick_no}.mp4"
    tmp = clip_dir / f"tmp_{video.stem}_k{kick_no}.mp4"
    step = 2 if fps > 45 else 1
    # 너무 크면 장면 수·크기를 줄여 다시
    for st, w in ((step, CLIP_W), (step * 2, CLIP_W), (step * 2, 480)):
        try:
            count, fps = _write(video, start, stop, st, w, tmp)
        except cv2.error:
            count = 0
        if count and tmp.exists() and 0 < tmp.stat().st_size <= MAX_BYTES:
            tmp.replace(path)
            return {"file": path.name, "start": start, "step": st, "count": count, "fps": round(fps / st, 3), "after": AFTER_S}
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
