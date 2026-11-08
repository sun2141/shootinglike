"""정지 화면에서 기준물을 찾는다: 멈춘 공, 골대, 더미, 경기장 흰 선."""
import cv2
import numpy as np


# ---------------------------------------------------------------- 멈춘 공
def _edge_pts(gx, gy, cxy, rmin, rmax, shape):
    pts = []
    for a in np.linspace(0, 2 * np.pi, 120, endpoint=False):
        if 40 < np.degrees(a) % 360 < 140:          # 아래쪽(그림자·잔디 접촉)은 뺀다
            continue
        d = np.array([np.cos(a), np.sin(a)])
        best = None
        for r in np.arange(rmin, rmax, 0.25):
            p = (cxy + d * r) * 4
            x, y = int(p[0]), int(p[1])
            if not (0 <= x < shape[1] and 0 <= y < shape[0]):
                break
            g = -(gx[y, x] * d[0] + gy[y, x] * d[1])
            if best is None or g > best[0]:
                best = (g, r)
        if best:
            pts.append(cxy + d * best[1])
    return np.array(pts)


def _fit(P):
    A = np.c_[2 * P, np.ones(len(P))]
    b = (P ** 2).sum(1)
    s = np.linalg.lstsq(A, b, rcond=None)[0]
    return np.array([s[0], s[1]]), np.sqrt(max(1e-6, s[2] + s[0] ** 2 + s[1] ** 2))


def _circle_fit(gray, cxy, rmin, rmax):
    """밝은 공 가장자리를 방사 방향 기울기로 찾아 원을 맞춘다. 중심을 옮겨 가며 3번 반복, 튀는 점은 버린다."""
    big = cv2.resize(gray, None, fx=4, fy=4, interpolation=cv2.INTER_CUBIC)
    gx = cv2.Sobel(big, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(big, cv2.CV_32F, 0, 1, ksize=3)
    c, r = np.array(cxy, float), 0.5 * (rmin + rmax)
    for it in range(3):
        P = _edge_pts(gx, gy, c, rmin if it == 0 else 0.7 * r, rmax if it == 0 else 1.3 * r, big.shape)
        if len(P) < 12:
            break
        c1, r1 = _fit(P)
        e = np.abs(np.hypot(*(P - c1).T) - r1)
        keep = e <= np.percentile(e, 70)
        c, r = _fit(P[keep])
    P = _edge_pts(gx, gy, c, 0.8 * r, 1.2 * r, big.shape)
    resid = np.abs(np.hypot(*(P - c).T) - r) if len(P) else np.array([9.0])
    return c, 2 * r, float(np.median(resid))


def rest_ball(before, after, p_first, v_first, reach=450, dmin=6, dmax=400):
    """킥 전엔 있고 킥 후엔 사라진 밝은 원 = 멈춘 공.
    거친 궤적의 첫 점에서 반대 방향(되짚은 광선) 근처를 찾는다. 반환: (x, y, 지름px, 원 맞춤 잔차) 또는 None."""
    p = np.array(p_first, float)
    d = -np.array(v_first, float)
    d /= (np.linalg.norm(d) + 1e-9)
    ends = [p, p + d * reach]
    x0 = int(max(0, min(e[0] for e in ends) - 80)); x1 = int(min(before.shape[1], max(e[0] for e in ends) + 80))
    y0 = int(max(0, min(e[1] for e in ends) - 80)); y1 = int(min(before.shape[0], max(e[1] for e in ends) + 80))
    b = before[y0:y1, x0:x1]
    a = after[y0:y1, x0:x1]
    hsv = cv2.cvtColor(b, cv2.COLOR_BGR2HSV)
    white = (hsv[:, :, 2] > 150) & (hsv[:, :, 1] < 80)
    gone = np.abs(b.astype(int) - a.astype(int)).max(2) > 35
    m = (white & gone).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    n, lab, st, cen = cv2.connectedComponentsWithStats(m)
    dt = cv2.distanceTransform(m, cv2.DIST_L2, 5)
    best = None
    for k in range(1, n):
        if st[k, 4] < 20:
            continue
        # 다른 흰 물체(신발·그림자)와 붙어 있어도 가장 둥글고 두꺼운 곳이 공이다
        dk = np.where(lab == k, dt, 0)
        yy, xx = np.unravel_index(np.argmax(dk), dk.shape)
        r = dk[yy, xx]
        w = h = 2 * r
        if not dmin <= 2 * r <= dmax:
            continue
        area = np.pi * r * r
        c = np.array([xx, yy], float) + [x0, y0]
        rel = c - p
        along = rel @ d
        perp = abs(rel[0] * d[1] - rel[1] * d[0])
        if along < -20 or perp > 40 + 0.15 * max(0, along):
            continue
        sc = perp + 0.05 * along - 0.5 * np.sqrt(area)
        if best is None or sc < best[0]:
            best = (sc, c, max(w, h))
    if best is None:
        return None
    g = cv2.cvtColor(before, cv2.COLOR_BGR2GRAY).astype(np.float32)
    c0 = best[1]
    r = int(best[2] * 1.5 + 6)
    X0, Y0 = int(max(0, c0[0] - r)), int(max(0, c0[1] - r))
    crop = g[Y0:int(c0[1] + r), X0:int(c0[0] + r)]
    c, dia, q = _circle_fit(crop, c0 - [X0, Y0], 0.3 * best[2], 0.9 * best[2] + 3)
    return float(c[0] + X0), float(c[1] + Y0), float(dia), q


# ---------------------------------------------------------------- 골대
def _white(img):
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    return ((hsv[:, :, 2] > 165) & (hsv[:, :, 1] < 60)).astype(np.uint8)


def field_edge(img, gap=25):
    """열마다 경기장(잔디+흰 선)의 위쪽 끝 y. 아래에서 위로 올라가며 잔디가 끊기는 곳."""
    H, W = img.shape[:2]
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    g = (((hsv[:, :, 0] > 30) & (hsv[:, :, 0] < 95) & (hsv[:, :, 1] > 35)) | _white(img).astype(bool))
    edge = np.full(W, H, float)
    for x in range(0, W, 4):
        col = g[:, x]
        y, miss, top = H - 1, 0, H
        while y >= 0:
            if col[y]:
                top, miss = y, 0
            else:
                miss += 1
                if miss > gap:
                    break
            y -= 1
        edge[x:x + 4] = top
    k = 31
    pad = np.pad(edge, k // 2, mode="edge")
    return np.array([np.median(pad[i:i + k]) for i in range(W)])


def goal(img):
    """굵은 흰 기둥 2개 + 두 기둥 꼭대기를 잇는 흰 크로스바.
    반환 dict(corners=[BL,BR,TR,TL], bottom_ok=[왼,오]) 또는 None. 모서리는 파이프 중심.
    먼저 엄격하게 찾고, 못 찾으면 한쪽 기둥이 더미·사람에 가려 짧게만 보이는 경우까지 넓혀 본다."""
    return _goal(img, False) or _goal(img, True)


def _goal(img, relaxed):
    H, W = img.shape[:2]
    wm = _white(img)
    th = max(3, int(round(W / 640)))
    # 넓힌 검색에서는 더미 위로 조금만 보이는 기둥 조각도 후보로 남긴다 (영상 디코더에 따라 몇 px 씩 달라진다)
    vmin = max(12, H // 60) if relaxed else max(20, H // 30)
    vert = cv2.morphologyEx(wm, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (th, vmin)))
    nv, lv, sv, _ = cv2.connectedComponentsWithStats(vert)
    edge = field_edge(img)

    def on_grass(p):
        x, y, w, h = p
        e = edge[min(W - 1, max(0, int(x + w / 2)))]
        return y + h > e - 0.35 * h

    raw = sorted([list(sv[k][:4]) for k in range(1, nv) if sv[k, 2] < W / 40], key=lambda p: p[1])
    # 더미·사람에 가려 위아래로 끊긴 기둥 조각을 잇는다
    merged = []
    for p in raw:
        for m in merged:
            if abs((m[0] + m[2] / 2) - (p[0] + p[2] / 2)) < 5 and 0 <= p[1] - (m[1] + m[3]) < 60:
                x0 = min(m[0], p[0]); x1 = max(m[0] + m[2], p[0] + p[2])
                m[0], m[2], m[3] = x0, x1 - x0, p[1] + p[3] - m[1]
                break
        else:
            merged.append(list(p))
    posts = [np.array(p) for p in merged if p[3] > (H / 60 if relaxed else H / 25) and p[2] < max(p[3] / 5, th + 3 if relaxed else 0)]
    if relaxed:
        # 화면 아래쪽이 사람에 가리면 field_edge 가 틀리므로, 기둥 바로 아래가 잔디인지 직접 본다
        hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
        g0 = ((hsv[:, :, 0] > 30) & (hsv[:, :, 0] < 95) & (hsv[:, :, 1] > 35)).astype(np.uint8)
        # 경기장 = 화면 아래쪽에 닿는 큰 잔디 덩어리 (가는 흰 선은 건너 잇고, 나무·산의 초록은 뺀다)
        nG, labG, stG, _ = cv2.connectedComponentsWithStats(
            cv2.morphologyEx(g0, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (1, max(9, H // 40)))))
        bottom = set(np.unique(labG[int(0.85 * H):])) - {0}
        keep = [k for k in bottom if stG[k, 4] > 0.05 * H * W]
        grass = np.isin(labG, keep) & (g0 > 0)

        def grass_below(p):
            x, y, w, h = p
            cx, b = x + w / 2, y + h
            win = grass[int(b + 2):int(b + 2 + max(6, 0.15 * h)), int(max(0, cx - 2 * w - 3)):int(cx + 2 * w + 4)]
            return float(win.mean()) if win.size else 0.0
        grassy = {tuple(p) for p in posts if grass_below(p) > 0.6}
        occluded = {tuple(p) for p in posts if grass_below(p) < 0.5}
    else:
        grassy = {tuple(p) for p in posts if on_grass(p)}
        posts = [p for p in posts if tuple(p) in grassy]
    best = None
    for l in posts:
        for r in posts:
            if r[0] <= l[0] + l[2]:
                continue
            hmax = max(l[3], r[3])
            sep = (r[0] + r[2] / 2) - (l[0] + l[2] / 2)
            if not (1.3 * hmax < sep < 5.5 * hmax) or abs(l[1] - r[1]) > 0.35 * hmax:
                continue
            xs = np.arange(int(l[0] + l[2]), int(r[0]))
            ys = np.interp(xs, [l[0] + l[2], r[0]], [l[1] + th, r[1] + th]).astype(int)
            hit = np.array([wm[max(0, y - 5):y + 6, x].any() for x, y in zip(xs, ys)])
            frac = hit.mean() if len(hit) else 0
            if frac < (0.75 if relaxed else 0.6) or not (tuple(l) in grassy or tuple(r) in grassy):
                continue
            if relaxed and (min(l[1], r[1]) < 0.03 * H or l[0] < 0.02 * W or r[0] + r[2] > 0.98 * W):
                continue                          # 화면 가장자리에 붙은 세로선(건물·하늘 경계)은 골대가 아니다
            if relaxed and not (tuple(l) in grassy and tuple(r) in grassy):
                # 가려진 쪽 기둥: 잔디까지 내려오지 않지만 꼭대기가 다른 기둥과 맞고 더 짧아야 한다
                short, tall = (l, r) if tuple(r) in grassy else (r, l)
                if not H / 25 < tall[3] < 0.6 * H or tuple(short) not in occluded or short[3] > tall[3] or abs(short[1] - tall[1]) > 0.15 * tall[3]:
                    continue
                # 울타리와 구별: 골대 기둥은 크로스바 위로 이어지지 않고, 크로스바도 기둥 밖으로 길게 이어지지 않는다
                def run_above(p):
                    # 기둥 꼭대기 바로 위로 끊김 없이 이어지는 흰 세로선의 길이 (울타리 기둥이면 길다, 뒤 건물 창문은 끊긴다)
                    cx = int(p[0] + p[2] / 2)
                    col = wm[:max(0, int(p[1] - 2)), max(0, cx - 1):cx + 2].any(1)[::-1]
                    stop = np.where(~col)[0]
                    return int(stop[0]) if len(stop) else len(col)
                if max(run_above(l), run_above(r)) > 0.3 * hmax:
                    continue
                ext = int(0.25 * sep)
                out_l = [wm[max(0, y - 5):y + 6, x].any() for x, y in zip(range(max(0, int(l[0]) - ext), max(0, int(l[0]) - 4)), [int(l[1] + th)] * ext)]
                out_r = [wm[max(0, y - 5):y + 6, x].any() for x, y in zip(range(int(r[0] + r[2]) + 4, min(W, int(r[0] + r[2]) + ext)), [int(r[1] + th)] * ext)]
                if (np.mean(out_l) if out_l else 0) > 0.6 and (np.mean(out_r) if out_r else 0) > 0.6:
                    continue
            s = frac * sep + l[3] + r[3] - 2 * abs(l[3] - r[3])
            if best is None or s > best[0]:
                best = (s, l, r)
    if best is None:
        return None
    _, l, r = best

    def post_line(p):
        x, y, w, h = p
        ys = np.arange(y + 3, y + h - 2)
        xs = []
        for yy in ys:
            row = np.where(wm[yy, max(0, x - 3):x + w + 3])[0]
            xs.append(row.mean() + max(0, x - 3) if 0 < len(row) <= w + 4 else np.nan)
        xs = np.array(xs, float)
        ok = ~np.isnan(xs)
        if ok.sum() < 5:
            return None, None
        return np.polyfit(ys[ok], xs[ok], 1), y + h

    cl, lb = post_line(l)
    cr, rb = post_line(r)
    if cl is None or cr is None:
        return None
    # 크로스바: 두 기둥 꼭대기 사이 각 열에서, 예상 높이 근처의 짧은 흰 구간 중심
    xa, xb = int(np.polyval(cl, l[1]) + l[2]), int(np.polyval(cr, r[1]) - r[2])
    bx, by = [], []
    for x in range(xa, xb):
        y_exp = np.interp(x, [xa, xb], [l[1], r[1]])
        y0 = int(max(0, y_exp - 8))
        col = np.where(wm[y0:int(y_exp + 12), x])[0]
        if len(col) == 0:
            continue
        runs = np.split(col, np.where(np.diff(col) > 1)[0] + 1)
        run = max(runs, key=len)
        if len(run) > 3 * th + 6:          # 뒤 배경(구름·건물)과 붙은 열은 버린다
            continue
        bx.append(x)
        by.append(run.mean() + y0)
    if len(bx) < 0.3 * (xb - xa):
        return None
    cb = np.polyfit(bx, by, 1)

    def inter(cpost, cbar):
        a_, b_ = cpost
        c_, d_ = cbar
        y = (c_ * b_ + d_) / (1 - c_ * a_)
        return np.array([a_ * y + b_, y])

    TL, TR = inter(cl, cb), inter(cr, cb)
    BL = np.array([np.polyval(cl, lb), lb])
    BR = np.array([np.polyval(cr, rb), rb])
    hl, hr = BL[1] - TL[1], BR[1] - TR[1]
    bottom_ok = [bool(hl > 0.85 * hr), bool(hr > 0.85 * hl)]
    if relaxed:
        # 넓힌 검색은 화면 가장자리에 붙은 것(잘린 골대·자막·테두리)은 받지 않는다
        m = 0.02 * W
        if min(TL[0], BL[0]) < m or max(TR[0], BR[0]) > W - m or min(TL[1], TR[1]) < 0.03 * H:
            return None
        # 가려진 기둥의 아래끝은 보이는 기둥 높이만큼 기둥 선을 따라 내린다 (보정에서는 큰 오차로 다룬다)
        if not bottom_ok[0]:
            y = TL[1] + hr
            BL = np.array([np.polyval(cl, y), y])
        if not bottom_ok[1]:
            y = TR[1] + hl
            BR = np.array([np.polyval(cr, y), y])
    return {"corners": [BL.tolist(), BR.tolist(), TR.tolist(), TL.tolist()], "bottom_ok": bottom_ok}


# ---------------------------------------------------------------- 골대 일부만 보일 때
def _grass_mask(img):
    """경기장 잔디 = 화면 아래쪽에 닿는 큰 잔디 덩어리 (가는 흰 선은 건너 잇고, 나무·산의 초록은 뺀다)."""
    H, W = img.shape[:2]
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    g0 = ((hsv[:, :, 0] > 30) & (hsv[:, :, 0] < 95) & (hsv[:, :, 1] > 35)).astype(np.uint8)
    nG, labG, stG, _ = cv2.connectedComponentsWithStats(
        cv2.morphologyEx(g0, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (1, max(9, H // 40)))))
    bottom = set(np.unique(labG[int(0.85 * H):])) - {0}
    keep = [k for k in bottom if stG[k, 4] > 0.05 * H * W]
    return np.isin(labG, keep) & (g0 > 0)


def _post_fit(wm, p):
    """세로 기둥 조각 → 기둥 중심선 x = a·y + b (줄마다 흰 구간의 가운데를 모아 직선 맞춤)."""
    x, y, w, h = [int(v) for v in p]
    ys = np.arange(y + 2, y + h - 1)
    xs = []
    for yy in ys:
        row = np.where(wm[yy, max(0, x - 3):x + w + 3])[0]
        xs.append(row.mean() + max(0, x - 3) if 0 < len(row) <= w + 4 else np.nan)
    xs = np.array(xs, float)
    ok = ~np.isnan(xs)
    if ok.sum() < 5:
        return None
    return np.polyfit(ys[ok], xs[ok], 1)


def _post_thick(wm, p):
    """기둥 두께 px: 줄마다 기둥 근처 흰 구간 길이의 중앙값 (연결 성분 폭은 그물·배경이 붙어 부풀 수 있다)."""
    x, y, w, h = [int(v) for v in p]
    lens = [len(r) for yy in range(y + 2, y + h - 1)
            for r in [np.where(wm[yy, max(0, x - 3):x + w + 3])[0]] if 0 < len(r) <= w + 4]
    return float(np.median(lens)) if lens else float(w)


def _longest_run(flags):
    best = run = 0
    for f in flags:
        run = run + 1 if f else 0
        best = max(best, run)
    return best


def _trace_bar(wm, x0, dirn, th, ylim):
    """기둥 꼭대기에서 옆으로 크로스바를 따라간다. 열마다 예상 높이 근처의 얇은 흰 구간 중심을 모은다.
    반환: (점들 Nx2, 화면 끝까지 갔는지, 크로스바 두께 중앙값 px)."""
    H, W = wm.shape
    pts, runs_len, miss, y_pred, slope = [], [], 0, None, 0.0
    gap = max(8, int(0.015 * W))
    thick = 3 * th + 6
    x = int(round(x0))
    while 0 <= x < W:
        if y_pred is None:
            lo, hi = ylim
        else:
            lo, hi = y_pred - 4 - 0.3 * miss, y_pred + 5 + 0.3 * miss
        lo, hi = int(max(0, lo)), int(min(H, hi))
        col = np.where(wm[lo:hi, x])[0]
        hit = None
        if len(col):
            runs = [r for r in np.split(col, np.where(np.diff(col) > 1)[0] + 1) if len(r) <= thick]
            if runs:
                ref = y_pred if y_pred is not None else 0.5 * (ylim[0] + ylim[1])
                run = min(runs, key=lambda r: abs(r.mean() + lo - ref))
                hit = run.mean() + lo
        if hit is not None:
            pts.append((x, hit))
            runs_len.append(len(run))
            miss = 0
            if len(pts) >= 6:
                P = np.array(pts[-40:])
                if np.ptp(P[:, 0]) > 3:
                    slope, icpt = np.polyfit(P[:, 0], P[:, 1], 1)
                    y_pred = slope * (x + dirn) + icpt
                else:
                    y_pred = hit
            else:
                y_pred = hit
        else:
            miss += 1
            if miss > gap or (not pts and abs(x - x0) > gap):
                break
            if y_pred is not None:
                y_pred += slope * dirn
        x += dirn
    P = np.array(pts, float) if pts else np.zeros((0, 2))
    # 크로스바는 곧다: 앞부분 직선에서 벗어나기 시작하면(뒤 지붕선·울타리로 옮겨 탐) 거기서 자른다
    k = min(len(P), 30)
    while k < len(P):
        c = np.polyfit(P[:k, 0], P[:k, 1], 1)
        nxt = P[k:k + 20]
        bad = np.where(np.abs(nxt[:, 1] - np.polyval(c, nxt[:, 0])) > 3 + 0.5 * th)[0]
        if len(bad):
            k += int(bad[0])
            break
        k += len(nxt)
    P, runs_len = P[:k], runs_len[:k]
    edge = len(P) > 0 and (P[-1, 0] <= gap + 2 or P[-1, 0] >= W - gap - 3)
    return P, bool(edge), (float(np.median(runs_len)) if runs_len else 0.0)


def goal_partial(img):
    """골대가 화면에 다 안 들어오거나 일부가 가려졌을 때: 기둥 + 그 꼭대기에서 이어지는 크로스바를 찾는다.
    반환 dict(partial=True, corners=[BL,BR,TR,TL] (모르면 None), lines={'postL'|'postR'|'bar': [[u,v],...]},
    post_px=보이는 기둥 높이, side='L'|'R' (찾은 기둥), bar_to_edge) 또는 None.
    받는 조건: 모서리 2개 이상 — 한 기둥의 위·아래(골대 높이), 또는 두 기둥의 꼭대기(골대 너비).
    울타리·건물·그물과 구별: 기둥은 크로스바 위로 이어지지 않고, 크로스바는 기둥 바깥쪽으로 같은 굵기로 이어지지 않으며,
    크로스바는 그물 줄보다 굵고, 아래끝을 쓰는 기둥은 잔디에 닿아 있고 길이가 두께의 8배를 넘는다."""
    H, W = img.shape[:2]
    wm = _white(img)
    th = max(3, int(round(W / 640)))
    vert = cv2.morphologyEx(wm, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (th, max(12, H // 60))))
    nv, _, sv, _ = cv2.connectedComponentsWithStats(vert)
    raw = sorted([list(sv[k][:4]) for k in range(1, nv) if sv[k, 2] < W / 40], key=lambda p: p[1])
    merged = []                                       # 더미·사람에 가려 위아래로 끊긴 기둥 조각을 잇는다
    for p in raw:
        for m in merged:
            if abs((m[0] + m[2] / 2) - (p[0] + p[2] / 2)) < 5 and 0 <= p[1] - (m[1] + m[3]) < 60:
                x0 = min(m[0], p[0]); x1 = max(m[0] + m[2], p[0] + p[2])
                m[0], m[2], m[3] = x0, x1 - x0, p[1] + p[3] - m[1]
                break
        else:
            merged.append(list(p))
    posts = [p for p in merged if p[3] > H / 40 and p[2] < max(p[3] / 5, th + 3)
             and 0.02 * W < p[0] and p[0] + p[2] < 0.98 * W and p[1] > 0.03 * H]
    if not posts:
        return None
    grass = _grass_mask(img)

    def grass_below(p):
        x, y, w, h = p
        cx, b = x + w / 2, y + h
        win = grass[int(b + 2):int(b + 2 + max(6, 0.15 * h)), int(max(0, cx - 2 * w - 3)):int(cx + 2 * w + 4)]
        return float(win.mean()) if win.size else 0.0

    def grass_gap(x, y):
        """(x, y) 에서 아래로 내려가 경기장 잔디가 처음 나오기까지의 거리 px (없으면 H)."""
        col = grass[int(max(0, y)):, int(max(0, x - 2)):int(x + 3)].any(1)
        hit = np.where(col)[0]
        return float(hit[0]) if len(hit) else float(H)

    def run_above(p):
        """기둥 꼭대기 바로 위로 끊김 없이 이어지는 흰 세로선 길이 (울타리 기둥이면 길다)."""
        cx = int(p[0] + p[2] / 2)
        col = wm[:max(0, int(p[1] - 2)), max(0, cx - 1):cx + 2].any(1)[::-1]
        stop = np.where(~col)[0]
        return int(stop[0]) if len(stop) else len(col)

    def outside_cover(x_from, x_to, cb, thick):
        """크로스바 직선을 기둥 바깥쪽으로 늘린 자리에 크로스바만큼 굵은 흰 선이 끊김 없이 이어지는 비율 (울타리 가로대면 높다).
        뒤 현수막 글씨·테두리처럼 가늘거나 띄엄띄엄한 흰색은 세지 않는다."""
        xs = np.arange(int(max(0, min(x_from, x_to))), int(min(W, max(x_from, x_to))))
        if len(xs) < 4:
            return 0.0
        ys = np.round(np.polyval(cb, xs)).astype(int)
        need = max(2, int(0.6 * thick))
        hit = [_longest_run(wm[max(0, y - 3 - need):y + 4 + need, x]) >= need for x, y in zip(xs, ys)]
        return _longest_run(hit) / len(hit)

    def line_pts(c, y0, y1):
        return [[float(np.polyval(c, y)), float(y)] for y in np.linspace(y0, y1, 6)]

    best = None
    for p in posts:
        ph = p[3]
        if run_above(p) > 0.3 * ph:
            continue                                  # 울타리 기둥: 위로 계속 이어진다
        cl = _post_fit(wm, p)
        if cl is None:
            continue
        pt = _post_thick(wm, p)
        top_x = float(np.polyval(cl, p[1]))
        for dirn in (1, -1):
            P, edge, bthick = _trace_bar(wm, top_x + dirn * (p[2] / 2 + 2), dirn, th, (p[1] - 4, p[1] + 3 * th + 8))
            blen = np.ptp(P[:, 0]) if len(P) > 1 else 0
            if blen < max(15, 0.5 * ph) or bthick < max(2.0, 0.3 * pt):
                continue                              # 짧거나 그물 줄처럼 가는 선은 크로스바가 아니다
            cb = np.polyfit(P[:, 0], P[:, 1], 1)
            if abs(cb[0]) > 0.5 or np.std(P[:, 1] - np.polyval(cb, P[:, 0])) > 1.5 + th:
                continue
            outer = top_x - dirn * (p[2] / 2 + 4)
            if outside_cover(outer, outer - dirn * max(20, 0.4 * ph), cb, bthick) > 0.7:
                continue                              # 기둥 바깥쪽으로도 이어지는 가로대 = 울타리·광고판
            side = "L" if dirn == 1 else "R"         # 크로스바가 오른쪽으로 뻗으면 왼쪽 기둥
            a_, b_ = cl
            c_, d_ = cb
            yt = (c_ * b_ + d_) / (1 - c_ * a_)
            top = [a_ * yt + b_, yt]
            corners = [None, None, None, None]        # BL BR TR TL
            ti, bi = (3, 0) if side == "L" else (2, 1)
            corners[ti] = top
            bottom_y = p[1] + p[3]
            if bottom_y < H - 3 and grass_below(p) > 0.6 and ph > H / 18:
                corners[bi] = [float(np.polyval(cl, bottom_y)), float(bottom_y)]
            lines = {("postL" if side == "L" else "postR"): line_pts(cl, p[1] + 0.1 * ph, bottom_y - 2)}
            # 크로스바 위에 꼭대기가 놓인 다른 기둥(아래는 가려졌을 수 있음) — 크로스바 끝 쪽에 가장 가까운 것
            far = None
            xe = P[-1, 0]
            for q in sorted(posts, key=lambda q: abs(q[0] + q[2] / 2 - xe)):
                if q is p:
                    continue
                qx = q[0] + q[2] / 2
                inside = (qx - top_x) * dirn > 0.3 * blen and (xe - qx) * dirn > -(q[2] + 8)
                if not inside or abs(q[1] - np.polyval(cb, qx)) > max(6, 0.08 * q[3]) or run_above(q) > 0.3 * q[3]:
                    continue
                cq = _post_fit(wm, q)
                if cq is not None:
                    far = (q, cq)
                    break
            if far and (xe - (far[0][0] + far[0][2] / 2)) * dirn > max(far[0][2] + 8, 0.25 * abs(far[0][0] - top_x)):
                continue                              # 크로스바는 반대쪽 기둥에서 끝난다 (그 너머로 이어지면 뒤 현수막 테두리 등)
            fti = fbi = None
            if far:
                q, cq = far
                a2, b2 = cq
                y2 = (c_ * b2 + d_) / (1 - c_ * a2)
                fti, fbi = (2, 1) if side == "L" else (3, 0)
                corners[fti] = [a2 * y2 + b2, y2]
                qb = q[1] + q[3]
                lines["postR" if side == "L" else "postL"] = line_pts(cq, q[1] + 0.1 * q[3], qb - 2)
                if qb < H - 3 and grass_below(q) > 0.6 and q[3] > H / 18:
                    corners[fbi] = [float(np.polyval(cq, qb)), float(qb)]
                span = abs(corners[fti][0] - top[0])
                if span < 15 * max(bthick, 1.0):
                    continue                          # 글씨·창틀처럼 굵고 짧은 '골대'
                if corners[bi] is None and corners[fbi] is None:
                    # 두 기둥 꼭대기만 보임(아래는 더미에 가림): 잔디가 골대 높이쯤 아래에서 시작하고, 보이는 기둥이 골대 비율보다 길지 않아야
                    gap_ = min(grass_gap(top[0], p[1] + ph), grass_gap(corners[fti][0], qb))
                    gg = gap_ + min(ph, q[3])
                    if (gap_ < H and not 0.15 * span < gg < 1.2 * span) or max(ph, q[3]) > 0.7 * span:
                        continue                      # (밤 영상처럼 잔디가 안 잡히면 거리 확인은 건너뛴다)
            elif not edge and blen < 1.2 * ph:
                continue                              # 화면 안에서 끝나는 짧은 가로선(창틀 등)은 크로스바로 보지 않는다
            if corners[bi] is not None and ph < 8 * pt:
                continue                              # 골대 파이프는 길이에 비해 가늘다 (2.44 m · 지름 12 cm)
            n_known = sum(c is not None for c in corners)
            if n_known < 2:
                continue
            idx = np.linspace(0, len(P) - 1, min(10, len(P))).astype(int)
            lines["bar"] = P[idx].tolist()
            score = 1000 * n_known + blen + ph
            if best is None or score > best[0]:
                best = (score, {"partial": True, "side": side,
                                "corners": [None if c is None else [float(c[0]), float(c[1])] for c in corners],
                                "lines": lines, "post_px": float(ph), "bar_to_edge": edge})
    return best[1] if best else None


# ---------------------------------------------------------------- 더미
def dummies(img, goal_c=None):
    """노란 더미: 노란 몸통 위끝 ~ 어두운 받침 아래끝 (받침 포함 높이를 쓰기 위해)."""
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    hch, sch, vch = hsv[:, :, 0], hsv[:, :, 1], hsv[:, :, 2]
    yel = ((hch > 18) & (hch < 33) & (sch > 70) & (vch > 120)).astype(np.uint8)
    yel = cv2.morphologyEx(yel, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (3, 15)))
    yel = cv2.morphologyEx(yel, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    base_m = (vch < 115) & (sch < 90)
    n, lab, st, cen = cv2.connectedComponentsWithStats(yel)
    out = []
    Hh = img.shape[0]
    for k in range(1, n):
        x, y, w, h, a = st[k]
        if a < 300 or h < 2.0 * w or h < 30 or a < 0.45 * w * h:
            continue
        x0, x1 = x + int(0.25 * w), x + int(0.75 * w) + 1
        seg = base_m[y + h - 3:min(Hh, y + h + int(0.45 * h)), x0:x1].mean(1)
        if len(seg) == 0 or not (seg[:8] > 0.4).any():
            continue
        last, gap = None, 0
        for j, v in enumerate(seg):
            if v > 0.4:
                last, gap = j, 0
            else:
                gap += 1
                if last is not None and gap > 4:
                    break
        bot = y + h - 3 + (last or 0) + 1
        if (bot - (y + h)) < 0.05 * h:
            continue
        out.append({"x": float(x + w / 2), "top": float(y), "bottom": float(bot), "w": int(w)})
    return out


# ---------------------------------------------------------------- 흰 선
def line_points(img, y_min, exclude_boxes=(), step=5):
    """잔디 위 가는 흰 선 위의 점들 (열마다 흰 구간의 중심)."""
    wm = _white(img)
    wm[:int(y_min)] = 0
    for (x0, y0, x1, y1) in exclude_boxes:
        wm[int(max(0, y0)):int(y1), int(max(0, x0)):int(x1)] = 0
    pts = []
    for x in range(0, img.shape[1], step):
        ys = np.where(wm[:, x])[0]
        if len(ys) == 0:
            continue
        for r in np.split(ys, np.where(np.diff(ys) > 2)[0] + 1):
            if 1 <= len(r) <= 12:
                pts.append([x, float(r.mean())])
    return np.array(pts) if pts else np.zeros((0, 2))
