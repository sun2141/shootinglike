#!/usr/bin/env python3
"""야구 투구 공 검출기 — 기준판 (킥도사 실험용, opencv + numpy 만 사용)

    python detector.py                # 같은 폴더의 videos/*.mp4 전부, truth.json 과 비교
    python detector.py videos/xxx.mp4 # 하나만

단계
  1. 장면 전환 찾기 → '중견수 화면'(마운드·홈 흙이 보이는) 구간 고르기
  2. 관심 영역: 마운드 → 홈플레이트 (흙 색 덩어리로 찾음)
  3. 공 후보: 작고 밝고 둥근 점 (흰색 탑햇 + 배경과 차이 + 크기·원형도)
  4. 추적: 투수 손(릴리스) 근처에서 시작, 원근 때문에 점점 느려지는 움직임 모델로 잇기
  5. 출발·도착 시각 → 비행 시간 → 속도, 정답(Statcast)과 비교
결과: out/summary.csv, out/<클립>.jpg (궤적 + 점마다 확대)

판정 기준(사람이 그림으로 확인해야 함): 확대 띠에 흰 공이 보이면 '진짜 공'.
"""
import csv
import glob
import json
import math
import os
import sys

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")
FT = 0.3048

# ---------------------------------------------------------------- 설정 (GPT 가 바꿔 보며 실험할 값)
CFG = dict(
    cut_diff=12.0,        # 장면 전환: 160x90 흑백 평균 차이
    cut_hist=0.5,         # 장면 전환: 히스토그램 차이 (Bhattacharyya)
    tophat_k=9,           # 밝은 작은 점 찾기 커널 (px)
    tophat_thr=28,        # 탑햇 밝기 문턱
    motion_thr=14,        # 배경(구간 중앙값)과 차이 문턱
    area_min=3, area_max=80,
    circ_min=0.45,        # 원형도 4πA/P²
    release_r=0.14,       # 릴리스 지점 반경 (화면 폭 비율)
    max_miss=3,           # 추적 중 놓쳐도 되는 프레임 수
)


# ---------------------------------------------------------------- 영상
def read_gray(path, max_frames=1200):
    cap = cv2.VideoCapture(path)
    # 프레임 수 / 길이 (중계 클립은 머리글의 fps 가 120·240 으로 적혀 있어도 실제는 약 60 인 경우가 많다)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    frames, small, ts = [], [], []
    while len(frames) < max_frames:
        ok, im = cap.read()
        if not ok:
            break
        ts.append(cap.get(cv2.CAP_PROP_POS_MSEC) / 1000.0)
        g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
        frames.append(g)
        small.append(cv2.resize(im, (160, 90), interpolation=cv2.INTER_AREA))
    cap.release()
    if len(ts) > 2 and ts[-1] > ts[0]:
        fps = (len(ts) - 1) / (ts[-1] - ts[0])  # 실제 평균 fps
    return fps, frames, small, ts


def scene_segments(small):
    cuts = [0]
    prev = None
    for i, s in enumerate(small):
        g = cv2.cvtColor(s, cv2.COLOR_BGR2GRAY).astype(np.float32)
        h = cv2.calcHist([s], [0, 1, 2], None, [8, 8, 8], [0, 256] * 3)
        cv2.normalize(h, h)
        if prev is not None:
            d = float(np.mean(np.abs(g - prev[0])))
            hd = cv2.compareHist(prev[1], h, cv2.HISTCMP_BHATTACHARYYA)
            if d > CFG["cut_diff"] or hd > CFG["cut_hist"]:
                cuts.append(i)
        prev = (g, h)
    cuts.append(len(small))
    return [(a, b) for a, b in zip(cuts, cuts[1:]) if b - a >= 30]


def find_field(color_median):
    """중견수 화면이면 마운드·홈 위치를 돌려준다 (흙 색 덩어리)."""
    H, W = color_median.shape[:2]
    hsv = cv2.cvtColor(color_median, cv2.COLOR_BGR2HSV)
    m = cv2.inRange(hsv, (3, 70, 80), (22, 255, 255))
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    n, lab, st, cen = cv2.connectedComponentsWithStats(m)
    blobs = [(st[i], cen[i], i) for i in range(1, n) if st[i][4] > 0.004 * W * H]
    mound = [b for b in blobs if b[1][1] > 0.6 * H]
    home = [b for b in blobs if 0.35 * H < b[1][1] < 0.72 * H and b[0][2] > 0.3 * W]
    if not mound or not home:
        return None
    mo = max(mound, key=lambda b: b[0][4])
    ho = max(home, key=lambda b: b[0][4])
    x0, y0, w0, h0 = mo[0][:4]
    mx, my = x0 + w0 / 2, y0  # 투구판 ≈ 마운드 흙 윗부분 가운데
    band = lab == ho[2]
    ys, xs = np.nonzero(band)
    sel = (xs > 0.35 * W) & (xs < 0.65 * W)
    px = float(xs[sel].mean()) if sel.any() else W / 2
    py = float(ys[sel].mean()) if sel.any() else float(ho[1][1])
    rel = (mx, my - 0.33 * H)  # 투수 손 높이 대략
    roi = (int(max(0, min(mx, px) - 0.12 * W)), int(max(0, py - 0.18 * H)),
           int(min(W, max(mx, px) + 0.12 * W)), int(min(H, my + 0.02 * H)))
    return dict(mound=(mx, my), plate=(px, py), release=rel, roi=roi, W=W, H=H)


# ---------------------------------------------------------------- 공 후보
def candidates(frames, seg, roi):
    a, b = seg
    x0, y0, x1, y1 = roi
    if x1 - x0 < 20 or y1 - y0 < 20:
        return []
    stack = np.stack([f[y0:y1, x0:x1] for f in frames[a:b]])
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (CFG["tophat_k"], CFG["tophat_k"]))
    out = []
    bg = None
    for i in range(len(stack)):
        if i % 10 == 0:  # 배경: 앞뒤 0.5초 중앙값 (10프레임마다 새로)
            lo, hi = max(0, i - 15), min(len(stack), i + 16)
            bg = np.median(stack[lo:hi:3], axis=0).astype(np.int16)
        g = stack[i]
        th = cv2.morphologyEx(g, cv2.MORPH_TOPHAT, k)
        mv = np.abs(g.astype(np.int16) - bg) > CFG["motion_thr"]
        mask = ((th > CFG["tophat_thr"]) & mv).astype(np.uint8)
        n, lab, st, cen = cv2.connectedComponentsWithStats(mask)
        cs = []
        for j in range(1, n):
            area = st[j][4]
            if not CFG["area_min"] <= area <= CFG["area_max"]:
                continue
            cnts, _ = cv2.findContours((lab == j).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
            per = max(cv2.arcLength(cnts[0], True), 1.0)
            circ = 4 * math.pi * area / (per * per)
            if circ < CFG["circ_min"] and area > 6:
                continue
            cs.append((float(cen[j][0] + x0), float(cen[j][1] + y0), math.sqrt(area / math.pi), float(th[lab == j].max())))
        out.append((a + i, cs))
    return out


# ---------------------------------------------------------------- 추적 (원근 움직임)
def track(cands, field, fps):
    """릴리스 근처에서 시작해 홈 쪽으로, 화면 속도가 점점 줄어드는 사슬을 찾는다."""
    W = field["W"]
    rx, ry = field["release"]
    px, py = field["plate"]
    L = math.hypot(px - rx, py - ry)
    ux, uy = (px - rx) / L, (py - ry) / L
    best = None
    for i, (n0, cs) in enumerate(cands):
        for c in cs:
            if math.hypot(c[0] - rx, c[1] - ry) > CFG["release_r"] * W:
                continue
            chain = [(n0, c[0], c[1], c[2])]
            v = None
            miss = 0
            j = i
            while j + 1 < len(cands) and miss <= CFG["max_miss"]:
                j += 1
                nj, cj = cands[j]
                last = chain[-1]
                df = nj - last[0]
                pick, bd = None, 1e9
                for q in cj:
                    dx, dy = q[0] - last[1], q[1] - last[2]
                    d = math.hypot(dx, dy)
                    if d < 0.5 or d > 0.08 * W * df:
                        continue
                    along = (dx * ux + dy * uy) / d
                    if along < 0.3:
                        continue
                    if v is None:
                        err = abs(d / df - 6)
                    else:
                        # 원근: 다음 걸음은 이전 걸음의 0.5~1.15 배
                        ex, ey = last[1] + v[0] * df * 0.85, last[2] + v[1] * df * 0.85
                        err = math.hypot(q[0] - ex, q[1] - ey)
                        sp, sv = d / df, math.hypot(*v)
                        if not (0.4 * sv <= sp <= 1.2 * sv + 1.5):
                            continue
                    if err < bd:
                        bd, pick = err, q
                if pick is None:
                    miss += 1
                    continue
                miss = 0
                nv = ((pick[0] - last[1]) / df, (pick[1] - last[2]) / df)
                v = nv if v is None else (0.4 * v[0] + 0.6 * nv[0], 0.4 * v[1] + 0.6 * nv[1])
                chain.append((nj, pick[0], pick[1], pick[2]))
            if len(chain) >= 4:
                prog = ((chain[-1][1] - chain[0][1]) * ux + (chain[-1][2] - chain[0][2]) * uy) / L
                score = prog + 0.01 * len(chain)
                if best is None or score > best[0]:
                    best = (score, chain)
    return best[1] if best else []


def projective_fit(ts, fs):
    """진행률 f(t) = (a + b t) / (1 + c t) — 곧게 멀어지는 공의 화면 위치 (원근)."""
    A = np.array([[1, t, -t * f] for t, f in zip(ts, fs)])
    sol, *_ = np.linalg.lstsq(A, np.array(fs), rcond=None)
    return sol


def flight(chain, field, ts_all):
    if len(chain) < 4:
        return None
    rx, ry = field["release"]
    px, py = field["plate"]
    L = math.hypot(px - rx, py - ry)
    ux, uy = (px - rx) / L, (py - ry) / L
    t0 = ts_all[chain[0][0]]  # 프레임마다 적힌 시각 (fps 가 고르지 않아도 맞게)
    ts = [ts_all[c[0]] - t0 for c in chain]
    fs = [((c[1] - rx) * ux + (c[2] - ry) * uy) / L for c in chain]
    a, b, c = projective_fit(ts, fs)
    # f(t)=1 이 되는 t (홈 도착), f(t)=f0(첫 점) 은 0
    den = b - c
    if abs(den) < 1e-9:
        return None
    t_arr = (1 - a) / den
    f0 = fs[0]
    t_rel = (f0 - a) / (b - c * f0) if abs(b - c * f0) > 1e-9 else 0.0
    tof = t_arr - min(t_rel, 0.0)
    if not (0.05 < tof < 2.0):
        return None
    return dict(release_t=t0 + min(t_rel, 0.0), arrival_t=t0 + t_arr, tof=tof, progress=max(fs) - min(fs))


# ---------------------------------------------------------------- 그림
def overlay(path, chain, field, name):
    cap = cv2.VideoCapture(path)
    def frame(n):
        cap.set(cv2.CAP_PROP_POS_FRAMES, n)
        return cap.read()[1]
    base = frame(chain[0][0] if chain else 0)
    if base is None:
        return
    x0, y0, x1, y1 = field["roi"]
    cv2.rectangle(base, (x0, y0), (x1, y1), (0, 255, 255), 1)
    cv2.circle(base, tuple(map(int, field["plate"])), 6, (255, 255, 255), 2)
    cv2.circle(base, tuple(map(int, field["release"])), int(CFG["release_r"] * field["W"]), (255, 0, 255), 1)
    for i, c in enumerate(chain):
        cv2.circle(base, (int(c[1]), int(c[2])), 5, (0, 255, 0), 1)
    crops = []
    for c in chain[:10]:
        im = frame(c[0])
        x, y = int(c[1]), int(c[2])
        cr = im[max(0, y - 20):y + 20, max(0, x - 20):x + 20]
        cr = cv2.resize(cr, (120, 120), interpolation=cv2.INTER_NEAREST)
        cv2.circle(cr, (60, 60), 12, (0, 255, 0), 1)
        crops.append(cr)
    crops += [np.zeros((120, 120, 3), np.uint8)] * (10 - len(crops))
    strip = np.hstack(crops)
    base = cv2.resize(base, (1200, int(base.shape[0] * 1200 / base.shape[1])))
    cv2.putText(base, name, (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 1, (255, 255, 255), 2)
    cv2.imwrite(os.path.join(OUT, f"{name}.jpg"), np.vstack([base, strip]))


# ---------------------------------------------------------------- 한 클립
def run(path, truth):
    name = os.path.splitext(os.path.basename(path))[0]
    fps, frames, small, ts = read_gray(path)
    color = cv2.VideoCapture(path)
    segs = scene_segments(small)
    best = None
    for s in segs:  # 마운드·홈이 보이는 구간 중 가장 긴 것
        color.set(cv2.CAP_PROP_POS_FRAMES, (s[0] + s[1]) // 2)
        ok, im = color.read()
        f = find_field(im) if ok else None
        if f and (best is None or s[1] - s[0] > best[0][1] - best[0][0]):
            best = (s, f)
    color.release()
    row = dict(file=name, fps=round(fps, 2), frame_ms=round(1000 / fps, 1), segments=len(segs))
    if not best:
        row.update(status="no_field_view")
        return row
    seg, field = best
    cands = candidates(frames, seg, field["roi"])
    chain = track(cands, field, fps)
    fl = flight(chain, field, ts)
    row.update(seg=f"{seg[0]}-{seg[1]}", cand_per_frame=round(sum(len(c[1]) for c in cands) / max(len(cands), 1), 1),
               points=len(chain), status="tracked" if chain else "none")
    if chain:
        row["ball_px"] = round(2 * float(np.median([c[3] for c in chain])), 1)
    if fl:
        row.update(release_t=round(fl["release_t"], 4), arrival_t=round(fl["arrival_t"], 4), tof_s=round(fl["tof"], 4),
                   progress=round(fl["progress"], 2))
    t = truth.get(name)
    if t:
        v0 = t["start_speed_mph"] * 1.46667  # ft/s
        true_tof = t["plate_time_s"] + (60.5 - t["extension_ft"] - 50) / v0
        dist_m = (60.5 - t["extension_ft"] - 17 / 12) * FT
        avg = (t["start_speed_mph"] + t["end_speed_mph"]) / 2 * 1.609344
        row.update(truth_kmh=round(avg, 1), true_tof_s=round(true_tof, 4))
        if fl:
            row.update(tof_err_pct=round((fl["tof"] - true_tof) / true_tof * 100, 1),
                       speed_kmh=round(dist_m / fl["tof"] * 3.6, 1),
                       speed_err_pct=round((dist_m / fl["tof"] * 3.6 - avg) / avg * 100, 1))
    overlay(path, chain, field, name)
    return row


def main():
    os.makedirs(OUT, exist_ok=True)
    tp = os.path.join(HERE, "truth.json")
    truth = {r["file"]: r for r in json.load(open(tp))["pitches"] if r.get("file")} if os.path.exists(tp) else {}
    files = sys.argv[1:] or sorted(glob.glob(os.path.join(HERE, "videos", "*.mp4")))
    rows = []
    for f in files:
        r = run(f, truth)
        print(json.dumps(r, ensure_ascii=False), flush=True)
        rows.append(r)
    keys = []
    for r in rows:
        keys += [k for k in r if k not in keys]
    with open(os.path.join(OUT, "summary.csv"), "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.DictWriter(fh, fieldnames=keys)
        w.writeheader()
        w.writerows(rows)
    ok = [r for r in rows if r.get("speed_err_pct") is not None]
    if ok:
        errs = sorted(abs(r["speed_err_pct"]) for r in ok)
        print(f"속도 나온 클립 {len(ok)}/{len(rows)} · 오차 중앙값 {errs[len(errs) // 2]}%")
    print("그림(out/*.jpg)의 확대 띠에 흰 공이 보이는지 꼭 눈으로 확인하세요.")


if __name__ == "__main__":
    main()
