"""골대 없이 재기 — 골대가 안 보일 때, 같은 카메라로 찍은 확정 레퍼런스의 초점거리를 빌려 잰다.

골대 대신 쓰는 것:
  * 멈춘 공의 화면 지름 + 공 지름 → 카메라~공 거리 (kr: 레퍼런스에서 배운 '공이 작게 잡히는' 보정)
  * 비행 중 공의 화면 지름(번짐 없는 짧은 축) → 프레임마다 거리 (kd: 레퍼런스에서 배운 측정 배율)
  * 초점거리 f → 같은 카메라(형식·인코더·해상도·fps)의 확정 킥들 중앙값
  * 중력 9.81 → 카메라 숙임(pitch)·옆기울기(roll)는 궤적 맞춤에서 같이 푼다
초점거리는 영상 안에서 풀 수 없다: 뒤 대각선 구도에서는 속도가 f 에 거의 비례한다 (시험: f 를 같이 풀면 ±30%).
그래서 같은 카메라 레퍼런스가 없으면 쓰지 않는다.
시험 (2026-12-04, 확정 6킥, 보정값은 자기 삼각대 자리를 뺀 레퍼런스로만): 골대 기준 속도 대비 −6.2 ~ +4.9%.

세계 좌표: 멈춘 공 아래 땅이 원점 근처, z 위쪽, 카메라는 대략 +y 쪽을 본다. 골대 좌표가 아니므로 '골라인까지 거리'는 없다.
"""
import json
import subprocess
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares

from calib import Cam
from physics import sim

BALL_R = 0.11
KD_DEFAULT = 0.87          # 비행 중 지름 측정 배율 — 레퍼런스에 지름 기록이 없을 때 (2026-12-04 시험: 0.84~0.92)
MIN_REFS = 2               # 렌즈 프로필에 필요한 확정 킥 수


# ------------------------------------------------------------ 카메라 서명·렌즈 프로필
def camera_sig(path, info=None):
    """같은 카메라·같은 촬영 모드인지 가늠하는 서명. 폰·카메라 원본은 형식/인코더 태그가 남는다 (유튜브는 재인코딩돼 isom/Lavf)."""
    tags = {}
    try:
        out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format_tags=major_brand,encoder,com.apple.quicktime.model,com.android.model",
                              "-of", "json", str(path)], capture_output=True, text=True, timeout=60).stdout
        tags = {k.lower(): str(v).strip() for k, v in (json.loads(out).get("format", {}).get("tags") or {}).items()}
    except Exception:
        pass
    info = info or {}
    model = tags.get("com.apple.quicktime.model") or tags.get("com.android.model") or ""
    enc = tags.get("encoder", "")
    if enc.startswith("Lavf"):          # ffmpeg 로 다시 만든 파일 — 원래 카메라를 알 수 없다
        return None
    w, h, fps = info.get("width"), info.get("height"), info.get("fps")
    if not (w and h and fps):
        return None
    return f"{tags.get('major_brand', '?')}|{model or enc or '?'}|{w}x{h}|{round(float(fps), 1)}"


def kick_ratios(k, ball_d=0.22):
    """확정 킥 하나 → (f, kr, kd). 공이 카메라 앞에 없으면 None."""
    try:
        cam = Cam.from_dict(k["cam"])
        F = k["fit"]
        P0 = np.array(F["P0"], float)
    except (KeyError, TypeError):
        return None
    z0 = (cam.R @ P0 + cam.t)[2]
    if z0 <= 0.5 or not k.get("ball_px"):
        return None
    kr = z0 / (cam.f * ball_d / k["ball_px"])
    kd = None
    dia = k.get("track_dia")
    if dia and len(dia) == len(k.get("track", [])):
        t = np.array([p[1] for p in k["track"]]) - F["t_kick"]
        ts, P = sim(P0, np.array(F["v0"]), F["drag_k"], np.array(F["spin"]), t.max() + 0.05)
        Pi = np.stack([np.interp(t, ts, P[:, j]) for j in range(3)], 1)
        Z = (cam.R @ Pi.T).T[:, 2] + cam.t[2]
        d = np.array([np.nan if x is None else x for x in dia], float)
        ok = np.isfinite(d) & (d > 3) & (Z > 0.5)
        if ok.sum() >= 10:
            kd = float(np.median(d[ok] / (cam.f * ball_d / Z[ok])))
    return float(cam.f), float(kr), kd


def update_lenses(out, led, folder=None, path_of=None):
    """원장의 확정(A·수동) 킥으로 카메라 서명별 렌즈 프로필을 만든다 → <out>/lenses.json."""
    groups = {}
    for v in led.get("videos", {}).values():
        sig = (v.get("info") or {}).get("sig")
        if sig is None and folder is not None and path_of is not None:
            p = path_of(folder, v)
            if p is not None and Path(p).exists():
                sig = camera_sig(p, v.get("info"))
                v.setdefault("info", {})["sig"] = sig
        if not sig:
            continue
        for k in v.get("kicks", []):
            if k.get("status") not in ("A", "manual") or (k.get("fit") or {}).get("no_goal") or (k.get("calib") or {}).get("app"):
                continue                      # 앱으로 잰 킥의 초점거리는 폰 기본값에서 나온 것이라 렌즈의 근거가 아니다
            r = kick_ratios(k)
            if r:
                groups.setdefault(sig, []).append((v["file"], k["kick"], *r))
    lenses = {}
    for sig, rs in groups.items():
        if len(rs) < MIN_REFS:
            continue
        kds = [r[4] for r in rs if r[4] is not None]
        lenses[sig] = {"f": float(np.median([r[2] for r in rs])), "f_spread": float(np.ptp([r[2] for r in rs]) / np.median([r[2] for r in rs])),
                       "kr": float(np.median([r[3] for r in rs])), "kd": float(np.median(kds)) if kds else KD_DEFAULT,
                       "kd_measured": bool(kds), "refs": [f"{r[0]}#{r[1]}" for r in rs]}
    (Path(out) / "lenses.json").write_text(json.dumps(lenses, ensure_ascii=False, indent=1), encoding="utf-8")
    return lenses


def lens_for(root, sig):
    if not sig:
        return None
    p = Path(root) / "lenses.json"
    try:
        return json.loads(p.read_text(encoding="utf-8")).get(sig) if p.exists() else None
    except (OSError, ValueError):
        return None


# ------------------------------------------------------------ 카메라 모형
def rot(pitch, roll):
    """세계(x 오른쪽, y 앞, z 위) → 카메라(x 오른쪽, y 아래, z 앞). pitch>0 = 아래를 봄, roll = 광축 둘레."""
    base = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)
    cp, sp = np.cos(pitch), np.sin(pitch)
    Rx = np.array([[1, 0, 0], [0, cp, -sp], [0, sp, cp]])
    cr, sr = np.cos(roll), np.sin(roll)
    Rz = np.array([[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]])
    return Rz @ Rx @ base


def make_cam(f, size, uv_ball, depth, pitch, roll, ball_r=BALL_R):
    """멈춘 공이 화면 uv_ball, 카메라 깊이 depth(m) 에 있도록 카메라를 놓는다. 반환: cam, 공 중심 P0."""
    R = rot(pitch, roll)
    pc = np.array([(uv_ball[0] - size[0] / 2) / f, (uv_ball[1] - size[1] / 2) / f, 1.0]) * depth
    pw = R.T @ pc
    C = np.array([0.0, 0.0, ball_r - pw[2]])
    return Cam(f, R, -R @ C, size), C + pw


# ------------------------------------------------------------ 궤적 맞춤
def _fit(obs, dia, lens, size, uv_ball, ball_px, ball_d, init=None):
    t_first = obs[0, 0]
    okd = np.isfinite(dia) & (dia > 3)
    f = lens["f"]

    def unpack(p):
        return p[:3], p[3], p[4], p[5:8], p[8], p[9], np.exp(p[10])

    def scene(p):
        v, t0, k, s, pitch, roll, zs = unpack(p)
        z_rest = lens["kr"] * f * ball_d / ball_px * zs
        return make_cam(f, size, uv_ball, z_rest, pitch, roll, ball_d / 2)

    def res(p):
        v, t0, k, s, pitch, roll, zs = unpack(p)
        cam, P0 = scene(p)
        tt = obs[:, 0] - t0
        ts, P = sim(P0, v, k, s, tt.max() + 0.02)
        Pi = np.stack([np.interp(tt, ts, P[:, j]) for j in range(3)], 1)
        r = list((cam.proj(Pi) - obs[:, 1:]).ravel())
        Z = (cam.R @ Pi[okd].T).T[:, 2] + cam.t[2]
        pred = lens["kd"] * f * ball_d / np.maximum(Z, 0.3)
        r += list((dia[okd] - pred) / (0.04 * pred + 0.5))
        r += [pitch / np.radians(15), roll / np.radians(5), np.log(zs) / 0.1]
        return np.array(r)

    lo = [-70, -70, -70, t_first - 0.25, 0.005, -1.2, -1.2, -1.2, np.radians(-35), np.radians(-20), np.log(0.6)]
    hi = [70, 70, 70, t_first - 0.003, 0.02, 1.2, 1.2, 1.2, np.radians(45), np.radians(20), np.log(1.6)]
    xs = [5, 5, 5, 0.02, 0.003, 0.2, 0.2, 0.2, 0.05, 0.03, 0.05]
    if init is not None:
        starts = [np.clip(init, np.array(lo) + 1e-9, np.array(hi) - 1e-9)]
    else:
        starts = []
        for sp in (22.0, 32.0):
            for el in (12.0, 28.0):
                for az in (-60, -20, 20, 60, 140, 180, 220):      # 멀어짐·옆·다가옴 모두
                    a, e = np.radians(az), np.radians(el)
                    v = sp * np.r_[np.sin(a) * np.cos(e), np.cos(a) * np.cos(e), np.sin(e)]
                    starts.append(np.r_[v, t_first - 0.03, 0.012, 0, 0, 0, np.radians(3), 0.0, 0.0])
    best = None
    for p0 in starts:
        try:
            r = least_squares(res, p0, bounds=(lo, hi), loss="soft_l1", f_scale=2.0, x_scale=xs, max_nfev=400)
        except Exception:
            continue
        if best is None or r.cost < best.cost:
            best = r
    if best is None:
        return None
    v, t0, k, s, pitch, roll, zs = unpack(best.x)
    cam, P0 = scene(best.x)
    n = 2 * len(obs)
    resid = np.hypot(best.fun[0:n:2], best.fun[1:n:2])
    sp = float(np.linalg.norm(v))
    ts, P = sim(P0, v, k, s, 3.0)
    return {"speed_kmh": sp * 3.6, "elev_deg": float(np.degrees(np.arcsin(v[2] / sp))), "t_kick": float(t0),
            "drag_k": float(k), "spin": s.tolist(), "rms_px": float(np.sqrt(np.mean(resid ** 2))),
            "P0": P0.tolist(), "v0": v.tolist(), "goal_cross": None, "arrival_res": None,
            "traj": {"t": (ts[::10] + t0).tolist(), "P": P[::10].tolist()},
            "no_goal": True, "pitch_deg": float(np.degrees(pitch)), "roll_deg": float(np.degrees(roll)),
            "depth_m": float(lens["kr"] * lens["f"] * ball_d / ball_px * zs),
            "_cam": cam, "_x": best.x, "_res": resid}


def fit_flight(obs, dia, lens, size, uv_ball, ball_px, ball_d=0.22, tol=3.0, max_t=2.5, step=8):
    """physics.fit_flight 와 같은 규칙: 앞쪽 0.4초로 시작해 늘려 가다 바운드·골망 등으로 벗어나면 멈추고, 튀는 점은 빼고 다시."""
    obs = np.asarray(obs, float)
    dia = np.asarray(dia, float)
    keep_t = obs[:, 0] - obs[0, 0] <= max_t
    obs, dia = obs[keep_t], dia[keep_t]
    n = min(len(obs), max(10, int(np.sum(obs[:, 0] - obs[0, 0] <= 0.4))))
    fitr = _fit(obs[:n], dia[:n], lens, size, uv_ball, ball_px, ball_d)
    if fitr is None:
        return None
    while n < len(obs):
        m = min(len(obs), n + step)
        trial = _fit(obs[:m], dia[:m], lens, size, uv_ball, ball_px, ball_d, init=fitr["_x"])
        if trial is None:
            break
        r = trial["_res"]
        lim = max(tol, 3 * np.median(r[:n]))
        bad = r[n:m] > lim
        if bad.any():
            first = int(np.argmax(bad))
            if first > 0:
                t2 = _fit(obs[:n + first], dia[:n + first], lens, size, uv_ball, ball_px, ball_d, init=trial["_x"])
                if t2 is not None:
                    fitr, n = t2, n + first
            break
        fitr, n = trial, m
    r = fitr["_res"]
    keep = r <= max(5.0, 4 * np.median(r))
    if keep.sum() < n and keep.sum() >= 10:
        idx = np.nonzero(keep)[0]
        f2 = _fit(obs[idx], dia[idx], lens, size, uv_ball, ball_px, ball_d)       # 처음부터 다시 (튀는 점이 초기값을 끌었을 수 있음)
        if f2 is not None:
            fitr = f2
            fitr["dropped"] = int(n - keep.sum())
    fitr["n_used"] = int(n)
    fitr["t_span"] = float(obs[n - 1, 0] - obs[0, 0])
    return fitr


def grade(rec, lens):
    """골대 없이 잰 킥: 조건을 다 맞추면 추정(B), 아니면 확인 필요."""
    fitr = rec["fit"]
    why = []
    if rec["track_points"] < 18 or fitr.get("t_span", 1) < 0.7:
        why.append(f"자유 비행 구간이 짧음 ({rec['track_points']}점, {fitr.get('t_span', 0):.2f}초) — 속도가 불확실")
    if fitr["rms_px"] > 3.0:
        why.append(f"궤적 맞춤 오차 {fitr['rms_px']:.1f}px")
    if not 20 < fitr["speed_kmh"] < 160:
        why.append(f"속도 {fitr['speed_kmh']:.0f} km/h 는 비현실적")
    if abs(fitr["roll_deg"]) > 12 or abs(fitr["pitch_deg"]) > 30:
        why.append(f"카메라 기울기를 믿기 어려움 (숙임 {fitr['pitch_deg']:.0f}°, 옆 {fitr['roll_deg']:.0f}°)")
    if lens.get("f_spread", 0) > 0.08:
        why.append(f"같은 카메라 레퍼런스끼리 초점거리가 {100 * lens['f_spread']:.0f}% 달라 줌이 바뀌었을 수 있음")
    note = (f"골대 없이 계산 — 같은 카메라 확정 {len(lens['refs'])}개의 초점거리 + 공 크기 + 중력 (시험 오차 ±6% 안팎, 골라인 거리 없음)")
    return ("B" if not why else "review"), [note] + why
