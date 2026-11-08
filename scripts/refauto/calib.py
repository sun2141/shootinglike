"""카메라 보정: 골대 + 경기장 흰 선 + 더미·사람 높이 + 멈춘 공 크기를 한꺼번에 맞춘다.

좌표계: 원점 = 골라인 중앙(땅), x = 골라인 방향, y = 골대 → 경기장 반대쪽이 음수, z = 위.
"""
import cv2
import numpy as np
from scipy.optimize import least_squares

GOALS = {"adult": (7.32, 2.44), "youth": (5.0, 2.0), "futsal": (3.0, 2.0)}
TUBE = 0.12          # 골대 파이프 지름. 모서리는 파이프 중심에서 찍는다
_U = np.random.default_rng(0).normal(size=(600, 3))
_U /= np.linalg.norm(_U, axis=1)[:, None]


def goal_object(kind):
    W, H = GOALS[kind]
    w, h = W / 2 + TUBE / 2, H + TUBE / 2
    return np.array([[-w, 0, 0], [w, 0, 0], [w, 0, h], [-w, 0, h]], float)   # BL BR TR TL


def goal_lines(kind):
    """골대 선 3D (파이프 중심): 왼 기둥, 오른 기둥, 크로스바 — 일부만 보일 때 '이 점들은 이 선 위' 로 쓴다."""
    BL, BR, TR, TL = goal_object(kind)
    return {"postL": (BL, TL), "postR": (BR, TR), "bar": (TL, TR)}


def _rot_to(d):
    """카메라 광축(0,0,1)을 방향 d 로 돌리는 최소 회전."""
    z = np.array([0.0, 0.0, 1.0])
    ax = np.cross(z, d)
    s_, c_ = np.linalg.norm(ax), float(d @ z)
    if s_ < 1e-9:
        return np.eye(3)
    R, _ = cv2.Rodrigues(ax / s_ * np.arctan2(s_, c_))
    return R


def _lookat_starts(P3, uv, size, fs):
    """골대 일부만 보일 때의 시작 자세들: 보이는 골대 점 쪽을 바라보는 카메라를 여러 방향·거리·초점거리로 놓는다."""
    W, H = size
    A3, Auv = P3.mean(0), uv.mean(0)
    if len(P3) >= 2:
        i, j = max(((i, j) for i in range(len(P3)) for j in range(i + 1, len(P3))),
                   key=lambda ij: np.linalg.norm(uv[ij[0]] - uv[ij[1]]))
        dm, dpx = np.linalg.norm(P3[i] - P3[j]), max(5.0, np.linalg.norm(uv[i] - uv[j]))
    else:
        dm, dpx = 2.44, 0.1 * H
    out = []
    for f0 in fs:
        D0 = f0 * dm / dpx
        for k in (0.7, 1.0, 1.5):
            for ph in np.radians([-60, -35, -15, 0, 15, 35, 60]):
                C = A3 + k * D0 * np.array([np.sin(ph), -np.cos(ph), 0.0])
                C[2] = 1.5
                fwd = A3 - C
                fwd /= np.linalg.norm(fwd)
                right = np.cross(fwd, [0, 0, 1.0])
                right /= np.linalg.norm(right)
                R0 = np.array([right, np.cross(fwd, right), fwd])
                d = np.array([(Auv[0] - W / 2) / f0, (Auv[1] - H / 2) / f0, 1.0])
                R = _rot_to(d / np.linalg.norm(d)) @ R0
                rv, _ = cv2.Rodrigues(R)
                out.append(np.r_[f0, rv.ravel(), -R @ C])
    return out


class Cam:
    def __init__(self, f, R, t, size, k1=0.0):
        self.f, self.R, self.t, self.k1 = float(f), R, np.asarray(t, float), float(k1)
        self.cx, self.cy = size[0] / 2.0, size[1] / 2.0
        self.size = size

    @property
    def C(self):
        return -self.R.T @ self.t

    def proj(self, P):
        Pc = (self.R @ np.atleast_2d(P).T).T + self.t
        x, y = Pc[:, 0] / Pc[:, 2], Pc[:, 1] / Pc[:, 2]
        d = 1 + self.k1 * (x * x + y * y)          # 렌즈 방사 왜곡 (광각 폰·카메라)
        return np.c_[self.f * x * d + self.cx, self.f * y * d + self.cy]

    def ray(self, uv):
        uv = np.atleast_2d(uv)
        xd, yd = (uv[:, 0] - self.cx) / self.f, (uv[:, 1] - self.cy) / self.f
        x, y = xd.copy(), yd.copy()
        for _ in range(4):
            dd = 1 + self.k1 * (x * x + y * y)
            x, y = xd / dd, yd / dd
        d = (self.R.T @ np.c_[x, y, np.ones(len(uv))].T).T
        return d

    def ground(self, uv, z=0.0):
        d = self.ray(uv)
        C = self.C
        s = (z - C[2]) / d[:, 2]
        return C + s[:, None] * d

    def plane_y(self, uv, y):
        d = self.ray(uv)
        C = self.C
        s = (y - C[1]) / d[:, 1]
        return C + s[:, None] * d

    def to_dict(self):
        return {"f": self.f, "R": self.R.tolist(), "t": self.t.tolist(), "size": list(self.size), "k1": self.k1}

    @staticmethod
    def from_dict(d):
        return Cam(d["f"], np.array(d["R"]), np.array(d["t"]), d["size"], d.get("k1", 0.0))


# ------------------------------------------------------------ 경기장 선 모델 (성인 규격)
def _pitch_dist(G):
    """땅 위 점들 → 가장 가까운 표준 라인까지 거리(m)."""
    x, y = G[:, 0], G[:, 1]
    ds = []

    def seg_h(y0, x0, x1):
        dx = np.maximum(0, np.maximum(x0 - x, x - x1))
        return np.hypot(dx, y - y0)

    def seg_v(x0, y0, y1):
        dy = np.maximum(0, np.maximum(y0 - y, y - y1))
        return np.hypot(dy, x - x0)

    ds.append(np.abs(y))                          # 골라인
    ds.append(seg_h(-5.5, -9.16, 9.16))           # 골에어리어
    ds.append(seg_v(-9.16, -5.5, 0))
    ds.append(seg_v(9.16, -5.5, 0))
    ds.append(seg_h(-16.5, -20.16, 20.16))        # 페널티 박스
    ds.append(seg_v(-20.16, -16.5, 0))
    ds.append(seg_v(20.16, -16.5, 0))
    r = np.hypot(x, y + 11.0)                     # 페널티 아크 (박스 밖 부분)
    arc = np.where(y < -16.5, np.abs(r - 9.15), 99.0)
    ds.append(arc)
    return np.min(np.stack(ds), axis=0)


def solve(obs, size, init_fs=None, verbose=False):
    """obs 키:
      goal: [[u,v]x4] BL BR TR TL, goal_kind, goal_sigma: [σ x4] (가려진 모서리는 큰 값)
      goal_partial: 골대 일부만 보일 때 goal 대신 {corners: [BL,BR,TR,TL 중 모르면 None], lines: {postL|postR|bar: [[u,v],...]}}
                    — 폰 화각·카메라 높이를 약한 사전값으로 함께 쓴다
      heights: [(발 uv, 머리 uv, 높이 m, σpx, 이름)]
      ball: (u, v, 지름px, 지름m)
      lines: Nx2 점들 (사용할지는 use_lines)
    반환: (Cam, 진단 dict)"""
    W, H = size
    kind = obs.get("goal_kind", "adult")
    gobj = goal_object(kind)
    part = obs.get("goal_partial")
    if part:
        # 골대 일부만 보임: 보이는 모서리만 점으로, 보이는 기둥·크로스바는 '이 선 위에 있다' 로 맞춘다
        known = [i for i, c in enumerate(part["corners"]) if c is not None]
        gobj = gobj[known]
        guv = np.array([part["corners"][i] for i in known], float)
        gsig = np.full(len(known), 2.0)
        L3 = goal_lines(kind)
        glines = [(np.array(L3[k]), np.asarray(v, float)) for k, v in part["lines"].items() if len(v) >= 2]
    else:
        guv = np.array(obs["goal"], float)
        gsig = np.array(obs.get("goal_sigma", [3, 3, 1.5, 1.5]), float)
        glines = []
    Lmax = max(W, H)
    heights = obs.get("heights", [])
    ball = obs.get("ball")
    lines = np.asarray(obs.get("lines", np.zeros((0, 2))))
    use_lines = obs.get("use_lines", True) and len(lines) > 20 and obs.get("goal_kind", "adult") == "adult"

    def cam_of(p):
        R, _ = cv2.Rodrigues(p[1:4])
        return Cam(p[0], R, p[4:7], size, p[7] if len(p) > 7 else 0.0)

    def residuals(p, line_cap):
        cam = cam_of(p)
        if cam.f <= 100:
            return np.full(2 * len(gobj) + sum(len(p_) for _, p_ in glines) + (3 if part else 0) + len(heights) + 1 + len(lines), 1e3)
        r = list(((cam.proj(gobj) - guv) / gsig[:, None]).ravel())
        for AB, pts in glines:
            r += list(_line_res(cam, AB, pts) / 2.0 * np.sqrt(3.0 / len(pts)))
        if part:
            # 기준이 적으니 폰 화각(초점거리 ≈ 0.74 × 긴 변)과 사람 손·삼각대 높이를 약하게 함께 쓴다.
            # soft_l1 손실은 큰 값을 눌러 버리므로 z·(1+|z|) 로 키워, 사전값에서 멀어질수록 제곱처럼 비싸지게 한다.
            # 세 번째: 프리킥은 골라인에서 6 m 넘게 떨어져 찍는다 (골대 바로 앞에 붙는 엉터리 해 방지)
            for z in (np.log(cam.f / (0.74 * Lmax)) / 0.25, (cam.C[2] - 1.5) / 1.5, max(0.0, cam.C[1] + 6.0)):
                r.append(z * (1 + abs(z)))
        for foot, head, hm, sig, _ in heights:
            P = cam.ground(np.array([foot]))[0]
            top = cam.proj(P + [0, 0, hm])[0]
            r.append((top[1] - head[1]) / sig)
        if ball is not None:
            u, v, dpx, dm = ball
            P0 = cam.ground(np.array([[u, v]]), dm / 2)[0]
            pb = cam.proj(P0 + dm / 2 * _U)
            r.append((np.ptp(pb[:, 0]) - dpx) / max(3.0, 0.10 * dpx))   # 공 가장자리는 음영 때문에 작게 잡히는 경향
        if use_lines and line_cap is not None:
            G = cam.ground(lines)
            behind = ((G - cam.C) @ (cam.R.T @ [0, 0, 1])) <= 0
            d = _pitch_dist(G)
            d = np.where(behind, line_cap, np.minimum(d, line_cap))   # 먼 점 = 다른 물체일 수 있어 상한만 준다
            # 사람 키가 있으면 선의 비중을 낮춘다: 경기장 선만으로는 초점거리가 몇 % 작게 잡히는 경향이 확인됨
            wl = 2.5 if any(h[4] != "더미" for h in heights) else 5.0
            r += list(d / 0.12 * (wl / np.sqrt(len(lines))))
        return np.array(r)

    fs = init_fs or [s * W / 1920 for s in (900, 1200, 1500, 1900, 2400, 3000, 3800)]

    def starts():
        if part:
            # 시작점이 많으므로 짧게(60번) 먼저 맞춰 보고 좋은 몇 개만 끝까지 간다
            cand = []
            for p0 in _lookat_starts(gobj, guv, size, [k * Lmax for k in (0.55, 0.74, 1.0, 1.5, 2.3)]):
                try:
                    # 골대 일부만으로는 같은 비용의 해가 많으므로 경기장 선(있으면)까지 넣어 고른다
                    r0 = least_squares(lambda q: residuals(q, 3.0), p0, loss="soft_l1", max_nfev=60,
                                       bounds=(np.r_[0.3 * W, np.full(6, -np.inf)], np.r_[5.0 * W, np.full(6, np.inf)]))
                except Exception:
                    continue
                if cam_of(r0.x).C[1] < -5 and cam_of(r0.x).C[2] > 0.2:
                    cand.append((r0.cost, r0.x))
            # 서로 다른 해를 고루 끝까지 맞춰 본다 (같은 엉터리 해로 몰리지 않게 카메라 위치가 1 m 넘게 다른 것만)
            picked = []
            for _, x in sorted(cand, key=lambda c: c[0]):
                Cx = cam_of(x).C
                if all(np.linalg.norm(Cx - cam_of(y).C) > 1.0 for y in picked):
                    picked.append(x)
                if len(picked) == 6:
                    break
            yield from picked
            return
        for f0 in fs:
            K = np.array([[f0, 0, W / 2], [0, f0, H / 2], [0, 0, 1.0]])
            ok, rvs, tvs, _ = cv2.solvePnPGeneric(gobj, guv, K, None, flags=cv2.SOLVEPNP_IPPE)
            for rv, tv in zip(rvs, tvs):
                R, _ = cv2.Rodrigues(rv)
                if (-R.T @ tv.ravel())[1] > 0:
                    continue
                yield np.r_[f0, rv.ravel(), tv.ravel()]

    best = None
    for p in starts():
        try:
            lo = np.r_[0.3 * W, np.full(6, -np.inf)]
            hi = np.r_[5.0 * W, np.full(6, np.inf)]
            p[0] = np.clip(p[0], lo[0] + 1, hi[0] - 1)
            r1 = least_squares(lambda q: residuals(q, None), p, loss="soft_l1", bounds=(lo, hi))
            for cap in (3.0, 1.5, 0.8):
                r1 = least_squares(lambda q: residuals(q, cap), r1.x, loss="soft_l1", bounds=(lo, hi))
        except Exception:
            continue
        if cam_of(r1.x).C[1] > (-5 if part else 0) or cam_of(r1.x).C[2] < 0.2:
            continue
        if best is None or r1.cost < best.cost:
            best = r1
    if best is None:
        return None, {"error": "보정 실패"}
    # 초점거리 1차원 훑기: 다른 값은 다시 맞추며 비용이 가장 낮은 f 를 고른다 (국소 최소 방지)
    def refit_at(fv, x0):
        r = least_squares(lambda q: residuals(np.r_[fv, q], 0.8), x0[1:], loss="soft_l1")
        return r
    # 경계(0.3W~5W) 밖의 시작값은 least_squares 가 거부하므로 안쪽으로 자른다 (경계 근처 f 에서 오류가 났었다)
    grid = np.clip(best.x[0] * np.array([0.85, 0.9, 0.95, 1.05, 1.1, 1.15]), 0.3 * W + 1, 5.0 * W - 1)
    for fv in grid:
        r = refit_at(fv, best.x)
        if r.cost < best.cost - 1e-6:
            full = least_squares(lambda q: residuals(q, 0.8), np.r_[fv, r.x], loss="soft_l1",
                                 bounds=(np.r_[0.3 * W, np.full(6, -np.inf)], np.r_[5.0 * W, np.full(6, np.inf)]))
            if full.cost < best.cost and cam_of(full.x).C[1] < (-5 if part else 0):
                best = full
    cam = cam_of(best.x)
    diag = diagnose(cam, obs, goal_object(kind), np.array(obs["goal"], float) if not part else None,
                    heights, ball, lines if use_lines else None)
    # 초점거리가 얼마나 잘 정해졌는지: f 를 ±12% 흔들고 나머지를 다시 맞춘 비용 증가
    def cost_at(fv):
        def res_f(q):
            return residuals(np.r_[fv, q], 0.8)
        r = least_squares(res_f, best.x[1:], loss="soft_l1")
        return r.cost
    c0 = best.cost
    dc = [cost_at(best.x[0] * k) - c0 for k in (0.88, 1.12)]
    diag["f_stiffness"] = float(min(dc))        # 클수록 초점거리가 확실
    diag["cost"] = float(c0)
    return cam, diag


def _line_res(cam, AB, pts):
    """화면 점들이 3D 선 AB 를 투영한 직선에서 떨어진 거리 (px, 부호 있음)."""
    if np.any((cam.R @ AB.T).T[:, 2] + cam.t[2] <= 0.1):
        return np.full(len(pts), 50.0)          # 선이 카메라 뒤 → 큰 벌점
    a, b = cam.proj(AB)
    d = b - a
    n = np.array([-d[1], d[0]]) / (np.linalg.norm(d) + 1e-9)
    return (pts - a) @ n


def diagnose(cam, obs, gobj, guv, heights, ball, lines):
    d = {"f": cam.f, "cam": cam.C.round(2).tolist()}
    part = obs.get("goal_partial")
    if part:
        # 보이는 모서리만 오차를 적고(안 보인 모서리는 None), 기둥·크로스바 선에서 벗어난 정도를 따로 적는다
        P = cam.proj(gobj)
        d["goal_px"] = [None if c is None else round(float(np.hypot(*(P[i] - c))), 1) for i, c in enumerate(part["corners"])]
        L3 = goal_lines(obs.get("goal_kind", "adult"))
        res = np.concatenate([_line_res(cam, np.array(L3[k]), np.asarray(v, float)) for k, v in part["lines"].items()] or [np.zeros(1)])
        d["goal_line_px"] = round(float(np.sqrt(np.mean(res ** 2))), 2)
        d["goal_partial"] = True
        d["goal_est"] = np.round(P, 1).tolist()          # 계산한 골대 네 모서리 (화면 밖일 수 있음)
    else:
        d["goal_px"] = np.round(np.hypot(*(cam.proj(gobj) - guv).T), 1).tolist()
    hs = []
    for foot, head, hm, sig, name in heights:
        P = cam.ground(np.array([foot]))[0]
        top = cam.proj(P + [0, 0, hm])[0]
        pred = foot[1] - top[1]
        meas = foot[1] - head[1]
        hs.append({"name": name, "ratio": round(meas / pred, 3), "dist_m": round(float(np.linalg.norm(P - cam.C)), 1)})
    d["heights"] = hs
    if ball is not None:
        u, v, dpx, dm = ball
        P0 = cam.ground(np.array([[u, v]]), dm / 2)[0]
        pb = cam.proj(P0 + dm / 2 * _U)
        d["ball_ratio"] = round(dpx / np.ptp(pb[:, 0]), 3)
        d["ball_pos"] = P0.round(2).tolist()
    if lines is not None and len(lines):
        G = cam.ground(lines)
        dd = _pitch_dist(G)
        inl = dd < 0.5
        d["line_inliers"] = int(inl.sum())
        d["line_rms_m"] = round(float(np.sqrt(np.mean(dd[inl] ** 2))) if inl.any() else 9.9, 3)
        # 깊이 방향으로 떨어진 선(페널티 라인·아크)에 붙은 점 수 — 초점거리를 잡아 주는 단서
        far = inl & (G[:, 1] < -12)
        d["line_far_inliers"] = int(far.sum())
    return d
