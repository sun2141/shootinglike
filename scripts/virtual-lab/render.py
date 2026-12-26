"""가상 프리킥 영상 그리기 (OpenCV). 장면 설정 하나 → mp4 + 정답 json.

    python3 scripts/virtual-lab/render.py '{"cond":"angle","step":"30","kick":1,"goal":"adult"}' out.mp4
"""
import json
import math
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from world import BALLS, F_RATIO, GOALS, TUBE, Cam, Shake, aim, fly, look  # noqa: E402

W, H = 1920, 1080
TAP, T_KICK = 0.3, 1.25
SH = 4                                   # cv2 소수 좌표 비트
KICKS = [(70, (-0.55, 0.45)), (90, (0.62, 0.72)), (110, (-0.2, 0.62))]   # km/h, 골대 안 목표 (가로 -1~1, 높이 0~1)


def kick_of(k):
    """킥 번호 → (속도, 골대 안 목표, 공 자리 x). 처음 3개는 정해 두고, 그 뒤(약한 조건을 더 잴 때)는 번호를 씨앗으로 고르게 흩는다."""
    if k < len(KICKS):
        return (*KICKS[k], [0.0, -2.0, 2.5][k])
    r = np.random.default_rng(7000 + k)
    return float(r.uniform(55, 115)), (float(r.uniform(-0.7, 0.7)), float(r.uniform(0.3, 0.8))), float(r.uniform(-3, 3))


CURVE = {"none": 0.0, "mid": 0.11, "strong": 0.24}


def fx(p):
    return np.round(np.asarray(p, float) * (1 << SH)).astype(np.int32)


def poly(img, pts, col):
    cv2.fillPoly(img, [fx(pts)], col, cv2.LINE_AA, SH)


def casual(n, k):
    """대충 찍은 영상: 흔한 문제 n 개를 섞는다. 킥 번호가 씨앗이라 같은 번호는 늘 같은 영상이다."""
    r = np.random.default_rng(90000 + 1000 * n + k)
    pick = lambda *a: a[int(r.integers(len(a)))]
    faults = {
        "손떨림": lambda: {"shake": pick("weak", "weak", "strong")},
        "저녁": lambda: {"light": "evening"},
        "골대 잘림": lambda: {"goal": "cut"},
        "낮은 화질": lambda: {"res": pick(720, 720, 480)},
        "30fps": lambda: {"fps": 30},
        "치우친 각도": lambda: {"angle": round(float(pick(r.uniform(3, 15), r.uniform(48, 65))), 1)},
        "거리": lambda: {"dist": round(float(pick(r.uniform(2.2, 3.5), r.uniform(9, 13))), 1)},
        "폰 높이": lambda: {"height": round(float(pick(r.uniform(0.25, 0.6), r.uniform(1.5, 1.9))), 2)},
    }
    names = [str(x) for x in r.choice(list(faults), n, replace=False)]
    out = {"angle": round(float(r.uniform(18, 45)), 1), "dist": round(float(r.uniform(4, 8)), 1), "curve": pick("none", "mid", "strong"), "mix": names}
    for x in names:
        out.update(faults[x]())
    return out


def spec_of(item):
    """조건·단계·킥 번호 → 장면 값. 한 조건 안에서는 단계가 달라도 킥(방향·씨앗)이 같다."""
    c, st, k = item["cond"], item["step"], int(item["kick"]) - 1
    # str.__hash__ 는 실행마다 달라서 쓰지 않는다
    seed = sum(ord(x) * (i + 1) for i, x in enumerate(c)) * 10 + k
    s = {"angle": 30.0, "dist": 6.0, "shake": "none", "fps": 60, "speed": round(kick_of(k)[0], 1), "curve": "none",
         "res": 1080, "light": "day", "goal": "full", "lens": F_RATIO, "height": 1.2}
    if c == "casual":
        k += 100 * int(st)                  # 단계마다 다른 킥 (kick_of 가 번호로 흩는다)
        s.update(casual(int(st), k), speed=round(kick_of(k)[0], 1))
        seed += 1000 * int(st)
    else:
        s[c] = type(s[c])(st)
    s.update(kick=k, seed=seed, goalKind=item.get("goal", "adult"), side=1 if seed % 2 else -1)
    return s


class Scene:
    def __init__(self, s):
        self.s = s
        rng = np.random.default_rng(s["seed"])
        gk = s["goalKind"]
        self.gw, self.gh = GOALS[gk]
        self.d = BALLS[gk][0]
        dist = 20.0 if gk == "adult" else 15.0
        _, (tx, tz), px0 = kick_of(s["kick"])
        self.p0 = np.array([px0, -dist, self.d / 2])
        self.spin = np.array([0, 0, CURVE[s["curve"]] * (1 if tx < 0 else -1)])
        self.v0 = aim(self.p0, s["speed"] / 3.6, (tx * self.gw / 2 * 0.85, tz * self.gh), self.spin, gk)
        self.path, self.dt, self.cross = fly(self.p0, self.v0, self.spin, gk)
        # 폰: 공 뒤, 공→골대 방향에서 angle 만큼 옆 (차는 사람은 반대쪽에서 뛰어온다)
        g = -self.p0[:2] / np.linalg.norm(self.p0[:2])
        a = math.radians(s["angle"]) * s["side"]
        back = np.array([g[0] * math.cos(a) - g[1] * math.sin(a), g[0] * math.sin(a) + g[1] * math.cos(a)])
        self.g2 = g
        C = np.array([*(self.p0[:2] - back * s["dist"]), s["height"]])
        yaws = lambda P: math.atan2(P[0] - C[0], P[1] - C[1])
        b, gl, gr = yaws(self.p0), yaws((-self.gw / 2 - 0.1, 0)), yaws((self.gw / 2 + 0.1, 0))
        yaw = (min(b, gl) + max(b, gr)) / 2
        if s["goal"] == "cut":                # 공과 먼 쪽 기둥이 화면 밖으로 나가게
            half = math.atan(0.5 / s["lens"])
            mid = (gl + gr) / 2
            yaw = (mid + 0.15 * (gr - gl)) - half if b < mid else (mid - 0.15 * (gr - gl)) + half
        pb = math.atan2(self.p0[2] - C[2], s["dist"])
        pitch = max(math.radians(-14), min(math.radians(-3), pb + math.radians(13.5)))
        self.C, self.yaw, self.pitch = C, yaw, pitch
        self.f = s["lens"] * W
        self.shake = Shake(s["shake"], s["seed"])
        self.base = Cam(C, look(yaw, pitch), self.f, W, H)
        self.make_textures(rng)
        self.dark_socks = s["kick"] != 1

    def cam(self, t):
        q = self.shake.at(t)
        return Cam(self.C + q[3:], look(self.yaw + q[0], self.pitch + q[1], q[2]), self.f, W, H)

    def ball(self, t):
        e = max(0.0, t - T_KICK) / self.dt
        i = min(len(self.path) - 2, int(e))
        a = min(1.0, e - i)
        return self.path[i] * (1 - a) + self.path[i + 1] * a

    # ------------------------------------------------------------ 움직이지 않는 것
    def make_textures(self, rng):
        # 땅: 멀리까지 4cm/px, 공·폰 둘레는 6mm/px
        def grass(x0, y0, x1, y1, r):
            h, w = int((y1 - y0) / r), int((x1 - x0) / r)
            n = rng.normal(0, 1, (h, w)).astype(np.float32)
            n = 0.7 * n + 2.2 * cv2.GaussianBlur(n, (0, 0), 2)
            big = cv2.resize(rng.normal(0, 1, (h // 60 + 2, w // 60 + 2)).astype(np.float32), (w, h), interpolation=cv2.INTER_CUBIC)
            yy = y0 + (np.arange(h) + 0.5) * r
            stripe = np.where(np.floor(yy / 5.0) % 2 == 0, 1.0, 0.86)[:, None]
            amp = np.clip(7.5 / np.maximum(1, np.abs(yy - self.C[1])), 0.12, 1)[:, None]    # 멀면 결이 뭉개진다
            v = stripe * (1 + 0.03 * big) + 0.085 * n * amp
            img = np.clip(v[..., None] * np.array([52, 118, 62], np.float32), 0, 255).astype(np.uint8)
            return img, (x0, y0, r)

        self.far_g = grass(-45, -45, 45, 14, 0.04)
        c = (self.C[:2] + self.p0[:2]) / 2
        self.near_g = grass(c[0] - 7, c[1] - 7, c[0] + 7, c[1] + 7, 0.006)
        m = np.zeros(self.near_g[0].shape[:2], np.uint8)
        cv2.rectangle(m, (120, 120), (m.shape[1] - 120, m.shape[0] - 120), 255, -1)
        self.near_m = cv2.blur(m, (201, 201))
        # 하늘·나무·건물: 아주 멀다 (회전에만 반응). 기준 카메라보다 넓게 그려 둔다
        self.pad = 260
        w, h = W + 2 * self.pad, H + 2 * self.pad
        hz = self.pad + H / 2 + self.f * math.tan(self.pitch)       # 지평선
        img = np.zeros((h, w, 3), np.uint8)
        g = np.clip(np.linspace(0, 1, max(2, int(hz)))[:, None], 0, 1)
        img[:int(hz)] = ((1 - g) * np.array([205, 150, 95]) + g * np.array([235, 215, 190]))[:, None]
        img[int(hz):] = (46, 74, 58)
        cl = cv2.resize(rng.normal(0, 1, (18, 9)).astype(np.float32), (w, h), interpolation=cv2.INTER_CUBIC)
        k = np.clip(cl - 0.8, 0, 1)[..., None] * 0.6
        img = (img * (1 - k) + 245 * k).astype(np.uint8)
        if self.s["kick"] != 0:                 # 밝은 건물 (흰 골대·공과 헷갈릴 만한 배경)
            x = int(rng.uniform(0.1, 0.75) * w)
            top = int(hz - 330)
            cv2.rectangle(img, (x, top), (x + 260, int(hz)), (205, 212, 216), -1)
            for yy in range(top + 14, int(hz), 26):
                for xx in range(x + 12, x + 245, 30):
                    cv2.rectangle(img, (xx, yy), (xx + 16, yy + 12), (140, 128, 118), -1)
        prof = np.convolve(rng.normal(0, 1, w + 80), np.ones(81) / 81 ** 0.5, "valid")
        xs = np.arange(w)
        ht = 118 + 26 * prof[:w] + 9 * np.sin(xs / 23.0) + rng.normal(0, 2, w)
        yy = np.arange(h)[:, None]
        tree = (yy > hz - ht[None]) & (yy < hz + 30)
        n = rng.normal(0, 1, (h // 3 + 1, w // 3 + 1)).astype(np.float32)
        n = cv2.resize(n + 2 * cv2.GaussianBlur(n, (0, 0), 3), (w, h))
        img[tree] = np.clip((1 + 0.22 * n)[tree][:, None] * np.array([44, 82, 58]), 0, 255)
        for x in range(int(rng.uniform(0, 160)), w, 210):
            cv2.rectangle(img, (x, int(hz - 150)), (x + 4, int(hz + 6)), (52, 50, 48), -1)
        self.sky = cv2.GaussianBlur(img, (0, 0), 0.8)
        self.noise = [np.clip(rng.normal(0, 1, (H // 2, W // 2, 3)) * 40 + 128, 0, 255).astype(np.uint8) for _ in range(5)]

    def background(self, cam):
        Kb = self.base.K.copy()
        Kb[:2, 2] += self.pad
        M = cam.K @ cam.R @ self.base.R.T @ np.linalg.inv(Kb)
        img = cv2.warpPerspective(self.sky, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        X, Y, Z = np.eye(3)
        # 지평선 아래에만 땅을 깐다
        for (tex, (x0, y0, r)), mask in ((self.far_g, None), (self.near_g, self.near_m)):
            Hp = cam.plane_h([x0, y0, 0], X * r, Y * r)
            # 카메라 뒤쪽 땅이 뒤집혀 비치지 않게 앞쪽만: 화면 픽셀 → 땅 좌표의 깊이 부호로 거른다
            Hi = np.linalg.inv(Hp)
            m = np.full(tex.shape[:2], 255, np.uint8) if mask is None else mask
            layer = cv2.warpPerspective(tex, Hp, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
            a = cv2.warpPerspective(m, Hp, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
            hy = [-(Hi[2, 0] * u + Hi[2, 2]) / Hi[2, 1] for u in (0, W)]
            top = max(0, int(min(hy)) + 1)
            a[:top] = 0
            if mask is None:
                keep = a > 200
                np.copyto(img, layer, where=keep[..., None])
            else:
                ys = np.where(a.any(1))[0]
                if len(ys):
                    y0_ = ys[0]
                    al = cv2.merge([a[y0_:]] * 3)
                    img[y0_:] = cv2.add(cv2.multiply(layer[y0_:], al, scale=1 / 255), cv2.multiply(img[y0_:], 255 - al, scale=1 / 255))
        self.lines(img, cam)
        self.goal(img, cam)
        for off in (2.3, 3.1):
            self.dummy(img, cam, off)
        return img

    def strip(self, img, cam, a, b, w=0.1, col=(232, 238, 236)):
        """땅 위 흰 줄 (a→b). 카메라 뒤로 넘어가는 부분은 자른다."""
        a, b = np.array([*a, 0.0]), np.array([*b, 0.0])
        n = 24
        d = (b - a) / np.linalg.norm(b - a)
        s = np.array([-d[1], d[0], 0]) * w / 2
        ps = [a + (b - a) * i / n for i in range(n + 1)]
        ps = [p for p in ps if cam.to_cam(p)[2] > 0.6]
        if len(ps) >= 2:
            poly(img, np.concatenate([cam.proj(np.array([p + s for p in ps])), cam.proj(np.array([p - s for p in ps]))[::-1]]), col)

    def lines(self, img, cam):
        k = 1.0 if self.s["goalKind"] == "adult" else 0.68
        self.strip(img, cam, (-34 * k, 0), (34 * k, 0))
        for hw, dp in ((20.16 * k, 16.5 * k), (9.16 * k, 5.5 * k)):
            self.strip(img, cam, (-hw, 0), (-hw, -dp))
            self.strip(img, cam, (hw, 0), (hw, -dp))
            self.strip(img, cam, (-hw, -dp), (hw, -dp))

    def goal(self, img, cam):
        w, h, r = self.gw / 2 + TUBE / 2, self.gh + TUBE / 2, TUBE / 2
        # 골망: 뒤판과 옆판에 가는 줄
        ov = img.copy()
        B = 1.9
        seg = []
        for x in np.arange(-w, w + 0.01, 0.24):
            seg += [((x, 0, h), (x, 0.7, h)), ((x, 0.7, h), (x, B, 0))]
        for q in np.arange(0, 1.001, 0.1):
            y, z = 0.7 + (B - 0.7) * (1 - q), h * q
            seg += [((-w, y, z), (w, y, z)), ((-w, 0, z), (-w, y, z)), ((w, 0, z), (w, y, z))]
        for a, b in seg:
            pa, pb = cam.proj(np.array([a, b], float))
            cv2.line(ov, tuple(fx(pa).tolist()), tuple(fx(pb).tolist()), (225, 228, 228), 1, cv2.LINE_AA, SH)
        u = cam.proj(np.array([(-w, 0, 0), (w, 0, 0), (w, 0, h), (-w, 0, h), (-w, B, 0), (w, B, 0)], float))
        x0, y0 = np.clip(u.min(0) - 9, 0, [W, H]).astype(int)
        x1, y1 = np.clip(u.max(0) + 9, 0, [W, H]).astype(int)
        if x1 > x0 and y1 > y0:
            img[y0:y1, x0:x1] = cv2.addWeighted(ov[y0:y1, x0:x1], 0.33, img[y0:y1, x0:x1], 0.67, 0)
        for a, b in (((-w, 0, 0), (-w, 0, h)), ((w, 0, 0), (w, 0, h)), ((-w, 0, h), (w, 0, h))):
            self.tube(img, cam, a, b, r, (246, 248, 248), (196, 200, 202))

    def tube(self, img, cam, a, b, r, col, shade):
        a, b = np.array(a, float), np.array(b, float)
        d = (b - a) / np.linalg.norm(b - a)
        a, b = a - d * (r if abs(d[2]) < 0.5 else 0), b + d * r
        view = (a + b) / 2 - cam.C
        s = np.cross(d, view)
        s *= r / np.linalg.norm(s)
        for k0, k1, c in ((-1, 1, col), (0.45, 1, shade)):
            poly(img, cam.proj(np.array([a + k0 * s, b + k0 * s, b + k1 * s, a + k1 * s])), c)

    def dummy(self, img, cam, off):
        """훈련용 수비 더미 (움직이지 않음, 공이 지나는 길 옆)."""
        side = -self.s["side"]
        c = self.p0[:2] + self.g2 * 9.15 + np.array([self.g2[1], -self.g2[0]]) * off * side
        r = np.array([self.g2[1], -self.g2[0]])
        pts = [(-.2, .15), (-.24, 1.0), (-.22, 1.4), (-.1, 1.6), (-.09, 1.75), (.09, 1.75), (.1, 1.6), (.22, 1.4), (.24, 1.0), (.2, .15)]
        poly(img, cam.proj(np.array([[*(c + r * x), z] for x, z in pts])), (40, 205, 225))
        poly(img, cam.proj(np.array([[*(c + r * x), z] for x, z in ((-.2, 0), (-.2, .16), (.2, .16), (.2, 0))])), (30, 30, 30))

    # ------------------------------------------------------------ 움직이는 것
    def limbs(self, t):
        """차는 사람: 폰 반대쪽에서 비스듬히 뛰어와 공을 찬다. (앞에서 끝까지) 캡슐 목록."""
        g, r = np.array([*self.g2, 0]), np.array([self.g2[1], -self.g2[0], 0])
        side = -self.s["side"] if self.s["angle"] > 0 else 1        # 폰의 반대편
        # 폰은 back 방향에서 +side 쪽 → 사람은 -side
        run = g * 0.78 + r * (-side) * 0.62
        run /= np.linalg.norm(run)
        e = t - T_KICK
        s0 = -3.6
        go = max(0.0, min(1.0, (e + 1.0) / 1.0))
        along = s0 * (1 - go ** 1.35) if e < 0 else 0.9 * (1 - math.exp(-e * 2.2))
        hip = np.array([*self.p0[:2], 0]) - g * 0.30 + r * side * 0.34 + run * along + np.array([0, 0, 0.93])
        ph = go * 4.5 * math.pi if e < 0 else 4.5 * math.pi
        moving = 1.0 if 0 < go < 1 else 0.0
        out = []
        skin, shirt, short = (120, 160, 205), (120, 60, 38) if self.s["kick"] != 2 else (60, 50, 170), (45, 42, 40)
        sock = (55, 50, 48) if self.dark_socks else (238, 240, 240)
        shoe = (40, 40, 45) if self.dark_socks else (235, 238, 240)
        for leg in (0, 1):                      # 1 = 차는 발
            h = hip + r * (0.1 if leg == 0 else -0.1) * side
            sw = math.sin(ph + leg * math.pi) * 0.42 * moving
            foot = h + run * sw + np.array([0, 0, -0.86 + 0.12 * abs(math.cos(ph)) * moving])
            if leg == 1 and -0.16 < e < 0.6:
                ball = np.array([*self.p0[:2], 0.10])
                if e < 0:
                    q = (e + 0.16) / 0.16
                    back_p = ball - g * 1.0 + np.array([0, 0, 0.38])
                    foot = back_p * (1 - q ** 1.6) + (ball - g * 0.17) * q ** 1.6
                else:
                    q = min(1.0, e / 0.13)
                    foot = ball - g * 0.17 + g * 0.95 * q + np.array([0, 0, 0.75 * q * q])
                    if e > 0.2:
                        z = min(1, (e - 0.2) / 0.3)
                        foot = foot * (1 - z) + (h + run * 0.25 + np.array([0, 0, -0.85])) * z
            knee = (h + foot) / 2 + g * (0.10 if leg == 0 else 0.14) + np.array([0, 0, 0.03])
            out += [(h, h * 0.35 + knee * 0.65, 0.095, short), (h * 0.35 + knee * 0.65, knee, 0.065, skin), (knee, foot, 0.055, sock),
                    (foot - g * 0.06, foot + g * 0.16, 0.045, shoe)]
        sh = hip + np.array([0, 0, 0.52]) + run * 0.08
        out += [(hip, sh, 0.17, shirt)]
        for a in (-1, 1):
            s_ = sh + r * 0.2 * a
            sw = math.sin(ph + (0 if a > 0 else math.pi)) * 0.3 * moving
            el = s_ + r * 0.12 * a + run * sw * 0.5 + np.array([0, 0, -0.27])
            out += [(s_, el, 0.05, shirt), (el, el + run * (0.12 + sw * 0.5) + np.array([0, 0, -0.2]), 0.04, skin)]
        out += [(sh, sh + np.array([0, 0, 0.14]), 0.055, skin), (sh + np.array([0, 0, 0.24]), sh + np.array([0, 0, 0.27]), 0.105, (35, 32, 32))]
        return out

    def draw_limbs(self, img, cam, t):
        L = sorted(self.limbs(t), key=lambda l: -cam.to_cam((l[0] + l[1]) / 2)[2])
        for a, b, r, col in L:
            q = cam.to_cam(np.stack([a, b]))
            if q[:, 2].min() < 0.4:
                continue
            p = cam.proj(np.stack([a, b]))
            ra, rb = cam.f * r / q[0, 2], cam.f * r / q[1, 2]
            d = p[1] - p[0]
            n = np.array([-d[1], d[0]]) / (np.linalg.norm(d) + 1e-9)
            poly(img, [p[0] + n * ra, p[1] + n * rb, p[1] - n * rb, p[0] - n * ra], col)
            for c, rr in ((p[0], ra), (p[1], rb)):
                cv2.circle(img, tuple(fx(c).tolist()), int(rr * (1 << SH)), col, -1, cv2.LINE_AA, SH)

    def draw_shadow(self, img, cam, P):
        # 해가 높고 약간 옆
        c = np.array([P[0] + 0.45 * P[2], P[1] + 0.2 * P[2], 0])
        a = np.linspace(0, 2 * math.pi, 28)[:-1]
        ring = np.stack([c[0] + 0.12 * np.cos(a), c[1] + 0.105 * np.sin(a), 0 * a], 1)
        if (cam.to_cam(ring)[:, 2] < 0.5).any():
            return
        u = cam.proj(ring)
        x0, y0 = np.clip(np.floor(u.min(0)) - 2, 0, [W, H]).astype(int)
        x1, y1 = np.clip(np.ceil(u.max(0)) + 2, 0, [W, H]).astype(int)
        if x1 <= x0 or y1 <= y0:
            return
        roi = img[y0:y1, x0:x1]
        k = roi.copy()
        cv2.fillPoly(k, [fx(u - [x0, y0])], (18, 40, 22), cv2.LINE_AA, SH)
        img[y0:y1, x0:x1] = cv2.addWeighted(k, 0.62, roi, 0.38, 0)

    _ico = None

    def draw_ball(self, img, cam, P, spin_angle):
        """공: 픽셀마다 광선-구 교차 (화면 가장자리의 찌그러짐까지 그대로). 검은 오각형 무늬가 돈다."""
        if Scene._ico is None:
            f = (1 + 5 ** 0.5) / 2
            v = [(0, a, b * f) for a in (1, -1) for b in (1, -1)]
            v = v + [(a, b, 0) for (_, a, b) in v] + [(b, 0, a) for (_, a, b) in v]
            v = np.array(v, float)
            Scene._ico = v / np.linalg.norm(v[0])
        q = cam.to_cam(P)
        if q[2] < 0.3:
            return
        u = cam.proj(P)
        R = self.d / 2
        rp = cam.f * R / q[2] * 1.15 + 2
        x0, y0 = int(max(0, u[0] - rp)), int(max(0, u[1] - rp))
        x1, y1 = int(min(W, u[0] + rp + 1)), int(min(H, u[1] + rp + 1))
        if x1 <= x0 or y1 <= y0:
            return
        ss = 4 if rp < 14 else 3
        xs = (np.arange((x1 - x0) * ss) + 0.5) / ss + x0
        ys = (np.arange((y1 - y0) * ss) + 0.5) / ss + y0
        dx, dy = (xs - W / 2 - 0.0)[None] / cam.f, (ys - H / 2 - 0.0)[:, None] / cam.f
        n2 = dx * dx + dy * dy + 1
        b = (dx * q[0] + dy * q[1] + q[2]) / n2
        disc = b * b - (q @ q - R * R) / n2
        hit = disc > 0
        z = b - np.sqrt(np.maximum(disc, 0))
        n = np.stack([(dx * z - q[0]) / R, (dy * z - q[1]) / R, np.broadcast_to((z - q[2]) / R, disc.shape)], -1) @ cam.R      # 월드 법선
        light = 0.62 + 0.38 * np.clip(n @ np.array([-0.41, -0.18, 0.89]), -0.4, 1)
        c, s = math.cos(spin_angle), math.sin(spin_angle)
        nn = n @ np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
        dark = (nn @ self._ico.T).max(-1) > 0.952
        val = np.where(dark, 62.0, 246.0) * light
        a = cv2.resize(hit.astype(np.float32), (x1 - x0, y1 - y0), interpolation=cv2.INTER_AREA)[..., None]
        col = cv2.resize((val * hit).astype(np.float32), (x1 - x0, y1 - y0), interpolation=cv2.INTER_AREA)[..., None]
        roi = img[y0:y1, x0:x1].astype(np.float32)
        img[y0:y1, x0:x1] = np.clip(roi * (1 - a) + col, 0, 255).astype(np.uint8)

    def frame(self, i, fps, bg=None):
        t = i / fps
        cam = self.base if bg is not None else self.cam(t)
        img = (bg if bg is not None else self.background(cam)).copy()
        evening = self.s["light"] == "evening"
        shut = 1 / 120 if evening else 1 / 500
        subs = 5 if evening else 3
        kick_z = cam.to_cam(np.array([*self.p0[:2], 0.5]) - np.array([*self.g2, 0]) * 0.3)[2]
        # 움직이는 것만 노출 시간 동안 나눠 그려 평균 (움직임 번짐)
        ts = [t + shut * ((j + 0.5) / subs - 0.5) for j in range(subs)]
        acc = np.zeros((H, W, 3), np.uint16)
        for tt in ts:
            k = img.copy()
            P = self.ball(tt)
            self.draw_shadow(k, cam, P)
            sp = max(0.0, tt - T_KICK) * -18
            near_ball = cam.to_cam(P)[2] < kick_z
            if not near_ball:
                self.draw_ball(k, cam, P, sp)
            self.draw_limbs(k, cam, tt)
            if near_ball:
                self.draw_ball(k, cam, P, sp)
            acc += k
        img = (acc // subs).astype(np.uint8)
        if evening:
            img = cv2.convertScaleAbs(cv2.multiply(img, (0.46, 0.50, 0.56, 0)), alpha=1.0, beta=4)
        n = cv2.resize(np.roll(self.noise[i % 5], (i * 37 % 400, i * 91 % 700), (0, 1)), (W, H), interpolation=cv2.INTER_LINEAR)
        g = 0.16 if evening else 0.055
        return cv2.addWeighted(img, 1.0, n, g, -128 * g)


def encoder(out, w, h, rate, crf=17):
    return subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", str(rate), "-i", "-",
                             "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", str(crf), "-pix_fmt", "yuv420p", str(out)], stdin=subprocess.PIPE)


def render(item, out):
    s = spec_of(item)
    sc = Scene(s)
    fps = s["fps"]
    rw, rh = {1080: (1920, 1080), 720: (1280, 720), 480: (854, 480)}[s["res"]]
    k = rw / W
    t_end = T_KICK + (sc.cross["t"] if sc.cross else 2.0)
    n = int(round((t_end + 0.7) * fps))
    enc = encoder(out, rw, rh, fps, {1080: 17, 720: 20, 480: 23}[s["res"]])
    bg = sc.background(sc.base) if s["shake"] == "none" else None
    for i in range(n):
        im = sc.frame(i, fps, bg)
        if rw != W:
            im = cv2.resize(im, (rw, rh), interpolation=cv2.INTER_AREA)
        enc.stdin.write(im.tobytes())
    enc.stdin.close()
    if enc.wait() != 0:
        raise RuntimeError("ffmpeg 로 영상을 만들지 못했습니다")
    # 정답 (화면 좌표는 만든 영상 크기 기준)
    c0 = sc.cam(TAP)
    gw, gh = sc.gw / 2 + TUBE / 2, sc.gh + TUBE / 2
    px = lambda P, c=c0: [round(float(x) * k, 2) for x in c.proj(np.asarray(P, float))]
    z = c0.to_cam(sc.p0)
    # 공의 화면 지름: 가운데서 벗어나면 타원 — 앱이 맞추는 '원'과 견주게 짧은·긴 지름의 기하평균
    dia = sc.f * sc.d / math.sqrt(z[2] ** 2 - (sc.d / 2) ** 2) * k * math.sqrt(np.linalg.norm(z) / z[2])
    ts = np.arange(math.ceil(T_KICK * fps), n) / fps
    v = sc.v0
    truth = {
        "speedKmh": round(float(np.linalg.norm(v)) * 3.6, 2),
        "elevDeg": round(math.degrees(math.asin(v[2] / np.linalg.norm(v))), 2),
        "distanceM": round(float(-sc.p0[1]), 3),
        "crossZ": None if not sc.cross else round(sc.cross["z"], 3), "crossX": None if not sc.cross else round(sc.cross["x"], 3),
        "bounced": bool(sc.cross and sc.cross["bounced"]),
        "tKick": T_KICK, "tCross": round(t_end, 4), "tap": TAP, "width": rw, "height": rh, "fps": fps,
        "goalKind": s["goalKind"], "ballM": sc.d,
        "goal": [px(P) for P in ((-gw, 0, 0), (gw, 0, 0), (gw, 0, gh), (-gw, 0, gh))],
        "ball": [*px(sc.p0), round(dia, 2)],
        # 고른 장면의 카메라로 본 궤적 (손떨림을 뺀 것 — 앱 추적점도 이 장면 기준)
        "track": [[round(float(t), 4), *px(sc.ball(t))] for t in ts if t <= t_end + 1e-6],
        "spec": s,
    }
    Path(str(out) + ".json").write_text(json.dumps(truth, ensure_ascii=False), encoding="utf-8")
    return truth


if __name__ == "__main__":
    render(json.loads(sys.argv[1]), sys.argv[2])
