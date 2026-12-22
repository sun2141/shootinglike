"""속도를 확정한 삼각대 영상에 변형 하나를 입힌다. 골대·공을 찍은 좌표도 같이 옮긴다.

기준 좌표·장면 시각은 회귀 케이스(scripts/rearview-app/cases.json) 것을 쓴다.
"""
import json
import math
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from render import encoder  # noqa: E402
from world import F_RATIO, Shake, look  # noqa: E402

HERE = Path(__file__).resolve().parent
CASES = HERE.parent / "rearview-app" / "cases.json"
LEAD = 0.2                      # 고른 장면 이만큼 앞부터 자른다


def case_of(cid):
    return next(c for c in json.loads(CASES.read_text(encoding="utf-8"))["cases"] if c["id"] == cid)


def warp_at(shake, t, w, h):
    q = shake.at(t)
    f = F_RATIO * w
    K = np.array([[f, 0, w / 2], [0, f, h / 2], [0, 0, 1.0]])
    M = K @ look(q[0], q[1], q[2]) @ look(0, 0).T @ np.linalg.inv(K)
    return M


def degrade(src, cid, kind, step, out):
    """kind: orig | shake | res | fps | dark | kakao"""
    c = case_of(cid)
    p = json.loads(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate",
                                   "-of", "json", str(src)], capture_output=True, text=True, check=True).stdout)["streams"][0]
    w, h, rate = int(p["width"]), int(p["height"]), p["r_frame_rate"]
    a, b = rate.split("/")
    fps = int(a) / int(b)
    k = min(1.0, 1920 / max(w, h))
    w1, h1 = (int(round(x * k / 2)) * 2 for x in (w, h))
    i0 = max(0, int(round((c["tap"] - LEAD) * fps)))
    t0 = i0 / fps
    M0 = np.eye(3)
    scale = 1.0
    ow, oh = w1, h1
    base = ["ffmpeg", "-v", "error", "-y", "-ss", f"{t0:.5f}", "-i", str(src), "-t", "8"]
    if kind == "shake":
        sh = Shake(step, sum(map(ord, cid)))
        rd = subprocess.Popen([*base, "-an", "-vf", f"scale={w1}:{h1}", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], stdout=subprocess.PIPE)
        enc = encoder(out, w1, h1, rate, 16)
        i, n = 0, w1 * h1 * 3
        while len(buf := rd.stdout.read(n)) == n:
            im = np.frombuffer(buf, np.uint8).reshape(h1, w1, 3)
            enc.stdin.write(cv2.warpPerspective(im, warp_at(sh, i / fps, w1, h1), (w1, h1), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT).tobytes())
            i += 1
        enc.stdin.close()
        rd.wait()
        if enc.wait() != 0:
            raise RuntimeError("흔들림을 입히지 못했습니다")
        M0 = warp_at(sh, round((c["tap"] - t0) * fps) / fps, w1, h1)
    else:
        vf, crf = [f"scale={w1}:{h1}"], 16
        extra = []
        if kind in ("res", "kakao"):
            oh = int(step)
            ow = int(round(w1 * oh / h1 / 2)) * 2
            scale = ow / w1
            vf = [f"scale={ow}:{oh}:flags=area"]
            crf = 22
            if kind == "kakao":
                extra = ["-b:v", "1600k", "-maxrate", "2000k", "-bufsize", "3000k"]
        elif kind == "fps":
            vf.append(f"fps={step}")
        elif kind == "dark":
            g, nz = {"weak": (0.6, 6), "strong": (0.36, 12)}[step]
            vf += [f"colorchannelmixer=rr={g}:gg={g}:bb={g}", f"noise=alls={nz}:allf=t"]
        q = extra or ["-crf", str(crf)]
        subprocess.run([*base, "-an", "-vf", ",".join(vf), "-c:v", "libx264", "-preset", "veryfast", *q, "-pix_fmt", "yuv420p", str(out)], check=True)

    def mv(x, y):
        z = M0 @ np.array([x, y, 1.0])
        return [round(float(z[0] / z[2] * scale), 2), round(float(z[1] / z[2] * scale), 2)]

    bu = c["ball"]
    truth = {"speedKmh": c["truth"]["speedKmh"], "elevDeg": None, "distanceM": None, "crossZ": None, "crossX": None, "bounced": False,
             "tap": round(c["tap"] - t0, 4), "width": ow, "height": oh, "goalKind": c.get("goalKind") or "adult", "ballM": 0.22,
             "goal": [mv(*q) for q in c["goal"]["pts"]], "modes": c["goal"]["modes"], "ball": [*mv(bu[0], bu[1]), round(bu[2] * scale, 2)],
             "track": None, "M": (np.diag([scale, scale, 1.0]) @ M0).tolist()}
    Path(str(out) + ".json").write_text(json.dumps(truth, ensure_ascii=False), encoding="utf-8")
    return truth


if __name__ == "__main__":
    degrade(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5])
