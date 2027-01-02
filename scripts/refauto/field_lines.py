"""Offline field calibration trial. No ledger writes or automatic promotion."""
import argparse
from collections import Counter
import json
from pathlib import Path
import unicodedata

import cv2
import numpy as np

import calib
import library


def ridges(image):
    # Normalize width for pixel gates. Reject broad bright regions and dark edges.
    scale = 640 / image.shape[1]
    small = cv2.resize(image, (640, round(image.shape[0]*scale)), interpolation=cv2.INTER_AREA)
    gray = cv2.GaussianBlur(small, (3, 3), 0).min(axis=2).astype(float)
    y, x = np.where((gray[6:-6:1, ::5] > gray[5:-7, ::5]) &
                    (gray[6:-6, ::5] >= gray[7:-5, ::5]) &
                    (gray[6:-6, ::5] > np.maximum(gray[:-12, ::5], gray[12:, ::5])+15))
    y += 6
    x *= 5
    left, mid, right = gray[y-1,x], gray[y,x], gray[y+1,x]
    return np.column_stack((x, y+.5*(left-right)/(left+right-2*mid))), scale


def separate(image, goal=None):
    """Find a long box line and an independently supported convex-outward arc."""
    pts, scale = ridges(image)
    h = image.shape[0]*scale
    if goal is not None:
        g = np.asarray(goal)*scale
        pts = pts[pts[:,1] > max(g[:2,1])+5]
    else:
        pts = pts[pts[:,1] > h*.28]
    if len(pts) < 60:
        return None
    x, y = pts.T
    peaks = []
    for slope in np.arange(-.32, .321, .005):
        bins = np.rint(y-slope*(x-320)+120).astype(int)
        hist = np.convolve(np.bincount(bins), [1,1,1], mode="same")
        i = hist.argmax()
        peaks.append((hist[i], slope, i-120))
    rng = np.random.default_rng(42)
    for votes, slope, intercept in sorted(peaks, reverse=True)[:6]:
        if votes < 38:
            break
        for tol in (2, 1.5, 1.2):
            line = abs(y-slope*(x-320)-intercept) < tol
            if line.sum() < 32 or np.ptp(x[line]) < 300:
                break
            slope, intercept = np.polyfit(x[line]-320, y[line], 1)
        else:
            gap = y-slope*(x-320)-intercept
            pick = (gap > 3) & (gap < 105)
            u, v = x[pick], gap[pick]
            if len(u) < 28:
                continue
            # Sample parabolas in normalized image space, then refine on inliers.
            idx = rng.integers(len(u), size=(420,3))
            a = np.stack((u*u, u, np.ones_like(u)), axis=1)
            good = abs(np.linalg.det(a[idx])) > 1e6
            idx = idx[good]
            if not len(idx):
                continue
            co = np.linalg.solve(a[idx], v[idx][...,None])[...,0]
            co = co[(co[:,0] < -.000045) & (co[:,0] > -.002)]
            if not len(co):
                continue
            residual = abs(co @ a.T - v)
            mask = residual[(residual < 1.6).sum(axis=1).argmax()] < 1.6
            if mask.sum() < 28 or np.ptp(u[mask]) < 230:
                continue
            curve = np.polyfit(u[mask], v[mask], 2)
            mask = abs(np.polyval(curve, u)-v) < 1.25
            if (len(np.unique(u[mask])) < 28 or np.ptp(u[mask]) < 230
                    or curve[0] >= -.000045 or np.polyval(curve, -curve[1]/(2*curve[0])) > 110):
                continue
            return pts[line]/scale, pts[pick][mask]/scale
    return None


def solve(image, g, ball, lines):
    h,w = image.shape[:2]
    cam, diag = calib.solve(dict(goal_kind="adult", goal=g, ball=(*ball,.22) if ball else None,
                                 heights=[], use_lines=True, lines=np.vstack(lines)), (w,h))
    if cam is None:
        return None
    box, arc = (cam.ground(p) for p in lines)
    errors = [abs(box[:,1]+16.5), abs(np.hypot(arc[:,0],arc[:,1]+11)-9.15)]
    return cam, [round(float(np.median(err)),3) for err in errors], diag


def trial(root, videos):
    for v in videos:
        if unicodedata.normalize("NFC",v["file"]) not in {f"연습A_킥{i}.mp4" for i in (4,5,6)}:
            continue
        cap = cv2.VideoCapture(str(library.path_of(root,v)))
        ok, image = cap.read()
        cap.release()
        if not ok:
            raise ValueError("missing reference clip")
        meta = v["meta"]["kick"]
        lines = separate(image, meta["goal"])
        result = solve(image, meta["goal"], meta["ball"], lines) if lines else None
        print(v["file"], None if not result else (list(map(len,lines)),result[0].f,result[1]))


def sweep(root, videos):
    import detect
    import track
    from video import Reader
    counts = Counter()
    for v in videos:
        for k in v.get("kicks", []):
            if k["status"] != "auto_excluded":
                continue
            counts["total"] += 1
            image = cv2.imread(str(root/"_refauto/frames"/f"{Path(v['file']).stem}_k{k['kick']}.jpg"))
            if image is None:
                counts["missing"] += 1
                continue
            goal = k.get("goal")
            if not goal or not all(goal) or image.shape[1] != k.get("coord_w"):
                found = detect.goal(image)
                goal = found["corners"] if found and all(found["bottom_ok"]) else None
            lines = separate(image, goal)
            if not lines:
                counts["no_line_pair"] += 1
                continue
            if goal is None:
                counts["no_goal"] += 1
                continue
            motion = k.get("camera_motion_px")
            if motion is None:
                path = library.path_of(root,v)
                if path is None:
                    counts["unknown_motion"] += 1
                    continue
                motion = track.camera_moves(Reader(path),max(0,k["frame"]-20),k["frame"]+24)
            if motion > 4:
                counts["moving"] += 1
                continue
            result = solve(image,goal,None,lines)
            if not result:
                counts["no_fit"] += 1
                continue
            c, error, diag = result
            valid = max(error) < .20 and max(diag["goal_px"]) <= 4
            counts["candidate" if valid else "geometry_failed"] += 1
            print("pair",counts["total"],round(c.f,1),error,valid)
    print(dict(counts))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("--excluded",action="store_true")
    args = parser.parse_args()
    videos = json.loads((args.root/"_refauto/ledger.json").read_text())["videos"].values()
    (sweep if args.excluded else trial)(args.root, videos)
