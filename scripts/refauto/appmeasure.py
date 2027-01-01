"""레퍼런스 킥을 앱의 측정 코드(lib/rearview)로도 잰다.

refauto 의 계산(calib·track·physics.py)은 앱과 따로라서, 앱 측정을 고쳐도 레퍼런스에는 반영되지 않았다 (2026-12-27 사용자 지적).
이제 실행할 때마다:
  - 측정 불가·확인 필요 킥: 앱 코드로 다시 잰다. 값이 나오면 '추정'(B), 덜 확실하면 '확인 필요'
  - 확정(A·수동) 킥: 값은 그대로 두고 앱 값을 옆에 적어 견준다
직접 찍었는데 자동 제외된 킥도 다시 재서, 확실할 때만 되살린다. 유튜브·이어 붙인 영상은 렌즈 화각을 몰라 재지 않는다.
앱 측정 코드가 바뀌면(git 의 lib/rearview 지문) 알아서 다시 잰다. 한 번에 몇 개씩만 해서 실행이 길어지지 않는다.

원장의 킥마다 app = {code, speed_kmh, range, how, was, …}. was 는 앱으로 재기 전의 판정·이유 (다시 잴 때 여기서 시작).
"""
import json
import subprocess
import sys
import tempfile
import time
import traceback
from pathlib import Path

import cv2
import numpy as np

import detect
import library as lib
import pipeline
import scan
import track as trk
from video import Reader

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "virtual-lab"))

REPO = Path(__file__).resolve().parents[2]
SCRIPT = REPO / "scripts" / "refauto" / "measure-kick.mts"
RULE = "3"                      # 이 파일·measure-kick.mts 의 판정 규칙이 바뀌면 올린다 → 전부 다시 잰다
BEFORE_S, AFTER_S = 2.2, 3.6    # 잘라 낼 구간 (킥 앞뒤, 초)
BUDGET_S = 240                  # 한 번 실행에 쓰는 시간 (launchd 가 5분마다 부른다)
MARK = "앱 측정"                 # 이유 문장 앞머리
OPEN = ("not_measurable", "review")
SURE = ("A", "manual")


def code_id():
    import lab
    c = lab.code_id()
    return f"{c}/{RULE}" if c else None


def cut(video, t0, t1, fps, out):
    """킥 앞뒤만 잘라 긴 변 1920 이하·고정 프레임 간격으로. 회전도 적용된다. 앞부분은 정확한 시각부터 (다시 인코딩)."""
    vf = "scale='if(gte(iw,ih),min(1920,iw),-2)':'if(gte(iw,ih),-2,min(1920,ih))',setsar=1" + f",fps={fps:.6f}"
    p = subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t0:.4f}", "-i", str(video), "-t", f"{t1 - t0:.4f}", "-an", "-sn", "-dn",
                        "-vf", vf, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "8", "-pix_fmt", "yuv420p", str(out)],
                       capture_output=True, text=True, timeout=300)
    if p.returncode or not out.exists():
        raise RuntimeError("영상을 자르지 못함: " + (p.stderr.strip().splitlines() or ["?"])[-1][:160])


def any_ball(ref, afters, p, d, dmax, reach=500):
    """흰색이 아닌 공(무늬 많은 공·주황 공·저녁): 킥 전에 있고 킥 뒤 두 장면에서 모두 사라진 원. 되짚은 광선 근처에서. [(x, y, 지름)] 좋은 순.
    공 그림자는 공에 붙어 함께 사라지므로 덩어리 모양이 아니라 원 테두리로 찾는다."""
    H, W = ref.shape[:2]
    q = p + d * reach
    x0, x1 = int(max(0, min(p[0], q[0]) - 100)), int(min(W, max(p[0], q[0]) + 100))
    y0, y1 = int(max(0, min(p[1], q[1]) - 100)), int(min(H, max(p[1], q[1]) + 100))
    if x1 - x0 < 30 or y1 - y0 < 30:
        return []
    box = ref[y0:y1, x0:x1]
    gone = np.min([np.abs(box.astype(np.int16) - a[y0:y1, x0:x1].astype(np.int16)).max(2) for a in afters], axis=0) > 25
    g = cv2.GaussianBlur(cv2.cvtColor(box, cv2.COLOR_BGR2GRAY), (5, 5), 1.2)
    cs = cv2.HoughCircles(g, cv2.HOUGH_GRADIENT, 1.2, 8, param1=120, param2=14, minRadius=4, maxRadius=int(dmax / 2))
    out = []
    for x, y, r in (cs[0][:150] if cs is not None else []):
        yy, xx = np.ogrid[: box.shape[0], : box.shape[1]]
        inside = (xx - x) ** 2 + (yy - y) ** 2 <= (0.9 * r) ** 2
        ring = ((xx - x) ** 2 + (yy - y) ** 2 <= (1.7 * r) ** 2) & ((xx - x) ** 2 + (yy - y) ** 2 >= (1.25 * r) ** 2)
        fill, spill = gone[inside].mean(), gone[ring].mean()
        rel = np.array([x + x0, y + y0]) - p
        along, perp = rel @ d, abs(rel[0] * d[1] - rel[1] * d[0])
        if fill > 0.7 and spill < 0.55 and -20 <= along <= reach and perp <= 40 + 0.15 * max(0, along):
            out.append((fill - spill, float(x + x0), float(y + y0), float(2 * r)))
    return [o[1:] for o in sorted(out, reverse=True)[:2]]


def ball_candidates(clip, i0, g0, moving):
    """멈춘 공 후보 [(프레임, x, y, 지름)]. clip = 잘라 낸 영상, i0 = 그 안에서 공이 움직이기 시작한 프레임, g0 = 훑은 궤적 [(프레임, x, y)]."""
    rd = Reader(clip)
    fps = cv2.VideoCapture(str(clip)).get(cv2.CAP_PROP_FPS) or 30.0
    n = min(3, len(g0) - 1)
    p = np.array(g0[0][1:], float)
    v = (np.array(g0[n][1:], float) - p) / max(1, g0[n][0] - g0[0][0])
    back = -v / (np.linalg.norm(v) + 1e-9)
    idx = sorted({max(0, int(round(i0 - b * fps))) for b in ((0.15, 0.3, 0.5, 0.9, 1.4) if moving else (0.3, 0.5, 0.8, 1.2, 1.7))})
    late = [i0 + int(0.35 * fps), i0 + int(0.7 * fps)]
    fr = {i: f for i, _, f in rd.frames(0, late[-1] + 1) if i in idx or i in late}
    out, extra = [], []
    for i in reversed(idx):
        if i not in fr:
            continue
        ref = fr[i]
        afters = [fr[j] for j in late if j in fr]
        if moving:
            stab = trk.Stabilizer(ref)
            try:
                afters = [cv2.warpPerspective(a, stab.H(a), (ref.shape[1], ref.shape[0])) for a in afters]
            except Exception:  # noqa: BLE001 — 맞출 무늬가 없으면 그대로 견준다
                pass
        dmax = 0.08 * max(ref.shape[:2])
        for a in afters:
            b = detect.rest_ball(ref, a, p, v, dmin=5, dmax=dmax)
            if b is not None:
                out.append((i, b[0], b[1], b[2]))
                break
        if afters:
            extra += [(i, *q) for q in any_ball(ref, afters, p, back, dmax)]
    # 흰 공으로 찾은 것과 같은 자리는 한 번만
    extra = [e for e in extra if not any(e[0] == o[0] and np.hypot(e[1] - o[1], e[2] - o[2]) < o[3] for o in out)]
    return out + extra, fps


def manual_goal(k, mk, s):
    """사람이 찍은 골대(또는 확정 킥에서 쓴 골대) → 앱 입력 모양. s = 원장 좌표 → 잘라 낸 영상 좌표."""
    g = mk.get("goal") or (k.get("goal") if k.get("status") in SURE and not k.get("goal_partial") else None)
    if g and all(g):
        return {"pts": [[p[0] * s, p[1] * s] for p in g], "modes": ["corner"] * 4}
    return None


def given_job(gk, k, mk, moving, s, fps, t0, size):
    """킥별로 나눈 영상: 옆 .json 의 kick 에 적어 둔 공·골대로 (킥 찾기를 건너뛴다)."""
    ball = mk["ball"][:3] if "ball" in mk and moving <= 4 else gk["ball"][:3]
    q = s if "ball" in mk and moving <= 4 else size / gk["w"]
    pts = [[p[0] * size / gk["w"], p[1] * size / gk["w"]] for p in gk["goal"]]
    return {"balls": [{"t": max(0.0, gk["tap"] - t0), "u": ball[0] * q, "v": ball[1] * q, "d": ball[2] * q}],
            "tKick": gk["t"] - t0 if gk.get("t") is not None else None,
            "aim": [sum(p[0] for p in pts) / 4, sum(p[1] for p in pts) / 4],
            "given": {"pts": pts, "modes": ["corner"] * 4}}


def measure(video, k, meta, tmp, lens=None):
    """킥 하나 → (measure-kick 결과, 잘라 낸 영상 정보). lens: 렌즈 화각을 모르는 이유 (있으면 재지 않는다). 프로그램이 안 돌면 RuntimeError."""
    video = Path(video)
    # 영상 전체를 다시 훑지 않고(긴 영상은 몇 분), 원장에 적힌 킥 앞뒤만 잘라 그 안에서 킥을 찾는다
    src = cv2.VideoCapture(str(video))
    w0, fps0 = src.get(cv2.CAP_PROP_FRAME_WIDTH), src.get(cv2.CAP_PROP_FPS) or 30.0
    src.set(cv2.CAP_PROP_POS_FRAMES, k["frame"])
    t_k = src.get(cv2.CAP_PROP_POS_MSEC) / 1000.0 if src.read()[0] else k["frame"] / fps0
    src.release()
    t0 = max(0.0, t_k - BEFORE_S)
    clip = Path(tmp) / "kick.mp4"
    cut(video, t0, t_k + AFTER_S, fps0, clip)
    cap = cv2.VideoCapture(str(clip))
    W, fps = cap.get(cv2.CAP_PROP_FRAME_WIDTH), cap.get(cv2.CAP_PROP_FPS) or 30.0
    cap.release()
    want = (t_k - t0) * fps
    if lens:                                            # 재도 쓸 수 없다 — 중계 영상을 가리는 움직임(exclude.py)만 남긴다
        moving = trk.camera_moves(Reader(clip), max(0, int(want - 0.75 * fps)), int(want + 1.0 * fps))
        return {"error": lens, "stage": "lens"}, {"motion": round(float(moving), 1)}
    mk = (meta.get("clicks") or {}).get(str(k.get("kick")), {})
    s = W / (k.get("coord_w") or min(1920, w0))
    gk = meta.get("kick")
    if gk:
        moving = trk.camera_moves(Reader(clip), max(0, int(want - 0.75 * fps)), int(want + 1.0 * fps))
        return run_job(clip, tmp, given_job(gk, k, mk, moving, s, fps, t0, W), k, meta, mk, s, moving, t0, W)
    kicks, _, _, _ = scan.find_kicks(clip)
    m = min(kicks, key=lambda q: abs(q["start"] - want), default=None)
    if m is None or abs(m["start"] - want) > fps:        # 같은 비행의 다른 토막이 잡히기도 한다
        return {"error": "킥 장면을 다시 찾지 못함", "stage": "scan"}, None
    g0 = m["track"]
    i0 = g0[0][0]
    moving = trk.camera_moves(Reader(clip), max(0, i0 - int(0.75 * fps)), i0 + int(1.0 * fps))
    cands, fps = ball_candidates(clip, i0, g0, moving > 4)
    if "ball" in mk and moving <= 4:
        x, y, d = mk["ball"][:3]
        cands = [(max(0, i0 - int(b * fps)), x * s, y * s, d * s) for b in (0.3, 0.8)] + cands
    if not cands:
        return {"error": "멈춘 공을 찾지 못함", "stage": "ball"}, {"motion": round(float(moving), 1), "t0": t0, "scale": s, "size": W}
    end = g0[min(len(g0) - 1, int(0.6 * fps))]
    job = {"balls": [{"t": i / fps, "u": x, "v": y, "d": d} for i, x, y, d in cands], "tKick": i0 / fps, "aim": [end[1], end[2]]}
    return run_job(clip, tmp, job, k, meta, mk, s, moving, t0, W)


def run_job(clip, tmp, job, k, meta, mk, s, moving, t0, W):
    """measure-kick.mts 를 돌린다 → (결과, 잘라 낸 영상 정보)."""
    import lab
    info = {"motion": round(float(moving), 1), "t0": t0, "scale": s, "size": W}
    job = {**job, "clip": str(clip), "goalKind": meta.get("goal") if meta.get("goal") in ("adult", "youth") else "adult",
           "ballM": pipeline.BALL_M.get(int(meta.get("ball") or 5), 0.22), "goal": manual_goal(k, mk, s) if moving <= 4 else None}
    hit = mk.get("hit") or (meta.get("kick") or {}).get("hit")      # 사람이 장면을 보고 적은, 골망·골대에 닿은 순간 (원본 영상 시각)
    if hit:
        job["hit"] = {"t": hit["t"] - t0, "at": hit.get("at", "net")}
    jp = Path(tmp) / "job.json"
    jp.write_text(json.dumps(job, default=float), encoding="utf-8")
    npx, bad = lab.node()
    if bad:
        raise RuntimeError(bad)
    p = lab.measure_cmd(npx, str(jp), timeout=600, script=SCRIPT)
    rp = Path(f"{jp}.result.json")
    if not rp.exists():
        raise RuntimeError("측정 프로그램이 멈췄습니다: " + lab.why(p.stderr))
    r = json.loads(rp.read_text(encoding="utf-8"))
    rp.unlink()
    return r, info


# ------------------------------------------------------------ 결과 → 원장
def lens_unknown(v):
    """폰으로 찍은 원본이 아닌 영상(유튜브, 여러 장면을 이어 붙인 다시보기)은 렌즈 화각을 모른다.
    앱 측정은 폰 화각을 기준으로 삼으므로 속도가 크게 틀릴 수 있다 → 재지 않는다."""
    if str(v.get("file") or "").startswith("yt_"):
        return "유튜브 영상이라 렌즈 화각을 모름"
    if len(v.get("kicks") or []) >= 3:
        return "여러 장면을 이어 붙인 영상이라 렌즈 화각을 모름"
    return None


HOW = {"manual": "사람이 찍은 골대로", "sure": "자동으로 찾은 골대로", "given": "나눌 때 적어 둔 골대로", "agree": "골대로 잰 값과 골대 없이 잰 값이 맞음", "none": "골대 없이 공 크기로"}


def methods_of(r, t0):
    """방법마다의 속도 → 원장에 남길 모양. flight: 궤적만 (옛 방법), arrival: 골망에 닿은 순간까지, no_goal: 골대 없이."""
    m = r.get("methods")
    if not m:
        return None
    one = lambda x: x and {"kmh": round(x["kmh"], 1), "lo": round(x["lo"], 1), "hi": round(x["hi"], 1), "elev": round(x["elevDeg"], 1)}
    h = m["hit"]
    return {"used": m["used"], "flight": one(m["flight"]), "arrival": one(m["arrival"]), "no_goal": round(r["noGoalKmh"], 1) if r.get("noGoalKmh") else None,
            "hit": h and {"t": round(h["t"] + t0, 3), "after_kick": round(h["t"] - r["tKick"], 3), "at": h["at"], "given": h["given"]}}


def judge(r, speed0=None, split=False):
    """앱 결과 → (판정, 이유). 틀린 값을 정상으로 보이지 않게, 다른 방법이나 다른 장면으로 한 번 더 맞은 것만 '추정'.
    split: 킥별로 나눈 영상. 화질이 낮고 원본 렌즈를 몰라, 골대가 확실해도 골대 없이 잰 값과 맞아야 '추정'."""
    lo, hi = r["speedRange"]
    m = r.get("methods") or {}
    v = m["flight"]["kmh"] if m else r["speedKmh"]      # 다른 값과 맞는지는 같은 방법(궤적만)끼리 본다
    why = [f"{MARK}: {HOW[r['goalHow']]} 계산 ({lo:.0f}~{hi:.0f} km/h)"]
    if split:
        why.append("원본 렌즈를 몰라 보통 폰 화각으로 보고 계산함")
    if m.get("used") == "arrival":
        why.append(f"공이 {'골대' if m['hit']['at'] == 'frame' else '골망'}에 닿은 순간까지 써서 계산 (궤적만으로는 {v:.0f} km/h)")
    if r["grade"] == "rough":
        return "review", why + ["공이 잠깐만 보여 대략 계산함"]
    if split and r["goalHow"] == "sure" and not (r["noGoalKmh"] and abs(r["noGoalKmh"] / v - 1) <= 0.12):
        return "review", why + [f"골대 없이 재면 {r['noGoalKmh']:.0f} km/h 로 달라짐" if r["noGoalKmh"] else "골대 없이 잰 값과 맞춰 보지 못함"]
    if r["goalHow"] == "given":
        return "review", why + ["골대 없이 잰 값과 맞춰 보지 못함"]
    if r["goalHow"] == "none":
        if not r.get("againKmh"):
            return "review", why + ["다른 장면에서 다시 재서 확인하지 못함"]
        if abs(r["againKmh"] / v - 1) > 0.12:
            return "review", why + [f"다른 장면으로 다시 재면 {r['againKmh']:.0f} km/h 로 달라짐"]
    if speed0 and abs(speed0 / v - 1) > 0.12:
        return "review", why + [f"기존 계산은 {speed0:.0f} km/h 로 다름"]
    return "B", why


def as_fit(r, info):
    """앱 결과를 원장의 킥 모양으로 (좌표는 원장과 같은 폭으로 되돌린다)."""
    q = 1.0 / info["scale"]
    t0, c, f, gc = info["t0"], r["cam"], r["fit"], r.get("goalCross")
    v = np.array(f["v0"], float)
    sh = r.get("shift") or [0, 0]
    path = f["path"][:: max(1, len(f["path"]) // 60)]
    return {
        "cam": {"f": c["f"] * q, "R": c["R"], "t": c["t"], "size": [int(round(c["size"][0] * q)), int(round(c["size"][1] * q))], "k1": 0.0},
        "calib": {"f": c["f"] * q, "heights": [], "app": True, **({"goalless": True} if r["noGoal"] else {})},
        "fit": {"speed_kmh": r["speedKmh"], "elev_deg": r["elevDeg"], "t_kick": r["tKick"] + t0, "drag_k": f["dragK"], "spin": f["spin"],
                "rms_px": f["rmsPx"] * q, "P0": f["P0"], "v0": v.tolist(), "t_span": f["tSpan"], "n_used": len(r["track"]),
                "goal_cross": {**gc, "t": gc["t"] + t0} if gc else None,
                "traj": {"t": [p["t"] + t0 for p in path], "P": [p["P"] for p in path]}, **({"no_goal": True} if r["noGoal"] else {})},
        "track": [[i, t + t0, (x - sh[0]) * q, (y - sh[1]) * q] for i, (t, x, y) in enumerate(r["track"])],
        "track_points": len(r["track"]), "ball_px": round(r["ball"]["d"] * q, 1),
        "goal": [[p[0] * q, p[1] * q] for p in r["goal"]["pts"]] if r.get("goal") and all(r["goal"]["pts"]) and all(m == "corner" for m in r["goal"]["modes"]) else None,
    }


NEW = ("cam", "calib", "fit", "track", "track_points", "ball_px", "goal", "track_dia", "goal_partial")


def store(v, k, r, info, code, out):
    """측정 결과를 원장 킥에 적는다. 확정 킥의 값·판정은 바꾸지 않는다."""
    app = {"code": code, "at": time.strftime("%Y-%m-%dT%H:%M:%S")}
    if (k.get("app") or {}).get("was"):
        app["was"] = k["app"]["was"]
    k["app"] = app
    if info:
        k["camera_motion_px"] = k.get("camera_motion_px") if k.get("camera_motion_px") is not None else info["motion"]
    k["notes"] = [n for n in k.get("notes") or [] if not n.startswith(MARK)]
    if "error" in r:
        app["error"] = r["error"]
        if k["status"] in OPEN:
            k["notes"].append(f"{MARK}: {r['error']}")
        elif r.get("stage") == "wall":                     # 사람이 확정한 값은 그대로 두되, 믿기 어렵다고 알려 준다
            k["notes"].append(f"{MARK}: {r['error']} — 확정한 값을 다시 확인하세요")
        return False
    app.update(speed_kmh=r["speedKmh"], range=r["speedRange"], grade=r["grade"], how=r["goalHow"], no_goal_kmh=r["noGoalKmh"], again_kmh=r["againKmh"], methods=methods_of(r, info["t0"]))
    s0 = (k.get("fit") or {}).get("speed_kmh")
    split = bool((v.get("meta") or {}).get("clip_of"))
    if k["status"] in SURE:
        k["notes"].append(f"{MARK} {'대략 ' if r['grade'] == 'rough' else ''}{r['speedKmh']:.1f} km/h (이 값과 {(r['speedKmh'] / s0 - 1) * 100:+.0f}%)")
        return False
    if k["status"] == "auto_excluded":
        st, why = judge(r, split=split)                  # 기존 값은 이상해서 뺀 것이라 견주지 않는다. 확실할 때만 되살린다
        if st != "B":
            return False
    else:
        st, why = judge(r, s0, split)
    app["was"] = {"status": k["status"], "reasons": k.get("reasons") or [], **{x: k[x] for x in NEW if x in k}}
    for x in NEW:
        k.pop(x, None)
    k.update(as_fit(r, info), status=st, reasons=why, source="app")
    k.setdefault("dummies", [])
    return True


def restore(k):
    """앱으로 재기 전의 판정·값으로 (사람이 그사이 확정·제외한 킥은 건드리지 않는다)."""
    was = (k.get("app") or {}).get("was")
    if was and k.get("source") == "app":
        for x in NEW:
            k.pop(x, None)
        k.update(was, source="auto")
    elif was:
        k["app"] = {"was": was}         # 사람이 확정·제외했다 → 앱으로 재기 전의 기록은 남긴다
        return
    k.pop("app", None)


def pending(led, code):
    """잴 킥 [(영상, 킥)] — 새로 고칠 수 있는 것(측정 불가·확인 필요)부터, 확정 킥 비교는 나중에."""
    todo = []
    # 킥별로 나눈 영상이 따로 들어와 있는 원본은 되살리지 않는다 (같은 킥을 두 번 세지 않게)
    split = {lib.nfc(m["clip_of"]) for m in ((v.get("meta") or {}) for v in led["videos"].values()) if m.get("clip_of")}
    for fp, v in led["videos"].items():
        for k in v.get("kicks") or []:
            app = k.get("app") or {}
            if k.get("frame") is None or app.get("code") == code:
                continue
            retry = k.get("status") == "auto_excluded" and not lens_unknown(v) and lib.nfc(v["file"]) not in split      # 직접 찍은 영상은 자동 제외됐어도 다시 재 본다
            if k.get("status") in OPEN or retry or k.get("source") == "app" and k.get("status") == "B":
                todo.append((0 if not str(v["file"]).startswith("yt_") else 1, v, k))
            elif k.get("status") in SURE and k.get("fit") and k.get("source") != "app":     # 앱 값을 사람이 확정한 킥도 (방법별 값을 남긴다)
                todo.append((2, v, k))
    todo.sort(key=lambda x: x[0])
    return [(v, k) for _, v, k in todo]


def apply(led, folder, out, save, log=print, budget=BUDGET_S):
    """원장의 킥을 앱 코드로 잰다 (시간 안에서 몇 개씩, 나머지는 다음 실행에). 잰 수를 돌려준다."""
    code = code_id()
    todo = pending(led, code) if code else []
    if not todo:
        return 0
    import lab
    npx, bad = lab.node()
    if bad:
        log(f"앱 측정을 못 함: {bad}")
        return 0
    end, n = time.time() + budget, 0
    for v, k in todo:
        if time.time() > end or lib.paused():
            break
        video = lib.path_of(folder, v)
        if video is None:
            continue
        restore(k)
        try:
            with tempfile.TemporaryDirectory() as tmp:
                r, info = measure(video, k, pipeline.load_meta(video), tmp, lens_unknown(v))
                if r.get("stage") == "program":
                    raise RuntimeError(r["error"])
                if store(v, k, r, info, code, out):
                    draw(video, k, info["t0"] + r["anchorT"], out)
        except subprocess.TimeoutExpired:
            store(v, k, {"error": "계산이 너무 오래 걸림", "stage": "measure"}, None, code, out)
        except Exception as e:  # noqa: BLE001 — 하나가 실패해도 나머지는 잰다. code 를 남겨 매번 다시 하지 않게 한다
            traceback.print_exc()
            store(v, k, {"error": f"{type(e).__name__}: {e}"[:160], "stage": "program"}, None, code, out)
        n += 1
        a = k["app"]
        log(f"  앱 측정: {v['file']} 킥{k['kick']} → " + (f"{a['speed_kmh']:.1f} km/h [{k['status']}]" if a.get("speed_kmh") and not a.get("error") else a.get("error", "")))
        save()
    left = len(pending(led, code))
    if left:
        log(f"앱 측정 {n}개, 남은 {left}개는 다음 실행에")
    return n


def draw(video, k, t, out):
    """관리자 화면에 보일 궤적 그림."""
    from calib import Cam
    cap = cv2.VideoCapture(str(video))
    cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
    ok, img = cap.read()
    cap.release()
    if ok:
        w, h = k["cam"]["size"]
        pipeline.overlay(cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA), Cam.from_dict(k["cam"]), k, out / "overlays" / f"{Path(video).stem}_k{k['kick']}.jpg")
