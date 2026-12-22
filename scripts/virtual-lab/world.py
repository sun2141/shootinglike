"""가상 프리킥의 '정답' 쪽: 공 물리 · 카메라 · 손떨림.

앱(lib/rearview)의 계산을 가져다 쓰지 않고 따로 만든다 — 같은 식을 쓰면 식이 틀려도 오차가 0 으로 나온다.
특히 공기저항은 실제 축구공처럼 속도에 따라 달라진다 (앱은 비행 내내 한 값으로 본다).
좌표: 골라인 가운데 땅 = 원점, x = 골라인 방향(오른쪽 +), y = 골대 쪽 +, z = 위. 단위 m.
"""
import math

import numpy as np

GOALS = {"adult": (7.32, 2.44), "youth": (5.0, 2.0)}
BALLS = {"adult": (0.22, 0.43), "youth": (0.205, 0.37)}   # 지름 m, 무게 kg (5호 / 4호)
TUBE = 0.12
F_RATIO = 0.74          # 폰 기본 카메라 초점거리 / 영상 가로 (앱 기본값과 같다 — 화각 차이는 이 실험의 조건이 아니다)
RHO = 1.2


def cd(v):
    """축구공 항력계수: 느리면 0.45, 약 13 m/s 를 넘으며 0.18 로 떨어진다."""
    return 0.18 + 0.27 / (1 + math.exp((v - 13.0) / 2.0))


def fly(p0, v0, spin, goal, T=3.0, dt=0.002):
    """RK4 비행 + 바운드 + 골망. (시각, 위치) 배열과 골라인을 지나는 순간을 돌려준다."""
    d, m = BALLS[goal]
    w, h = GOALS[goal]
    kk = 0.5 * RHO * math.pi * (d / 2) ** 2 / m
    s = np.array(spin, float)

    def acc(v):
        sp = math.sqrt(v @ v)
        a = -kk * cd(sp) * sp * v + np.array([s[1] * v[2] - s[2] * v[1], s[2] * v[0] - s[0] * v[2], s[0] * v[1] - s[1] * v[0]])
        a[2] -= 9.81
        return a

    p, v = np.array(p0, float), np.array(v0, float)
    out, cross, bounced, net = [p.copy()], None, False, False
    for i in range(int(T / dt)):
        k1 = acc(v); k2 = acc(v + dt / 2 * k1); k3 = acc(v + dt / 2 * k2); k4 = acc(v + dt * k3)
        q = p + dt * (v + dt / 6 * (k1 + k2 + k3))
        v = v + dt / 6 * (k1 + 2 * k2 + 2 * k3 + k4)
        if q[2] < d / 2 and v[2] < 0:
            q[2] = d / 2
            v = np.array([v[0] * 0.75, v[1] * 0.75, -v[2] * 0.6 if v[2] < -0.6 else 0.0])
            bounced = bounced or cross is None
        if cross is None and p[1] < 0 <= q[1]:
            a = -p[1] / (q[1] - p[1])
            c = p + a * (q - p)
            cross = {"t": (i + a) * dt, "x": float(c[0]), "z": float(c[2]), "bounced": bounced}
        if not net and q[1] > 1.5 and abs(q[0]) < w / 2 and q[2] < h:
            net = True
            v = np.array([v[0] * 0.1, -0.4, 0.0])          # 골망에 걸려 떨어진다
        p = q
        out.append(p.copy())
    return np.array(out), dt, cross


def aim(p0, speed, target, spin, goal):
    """정해진 속도로 골라인의 (x, z) 를 지나게 차는 방향. 못 닿을 만큼 느리면 20도로 띄워 바운드시킨다."""
    d = np.array([target[0] - p0[0], -p0[1]])
    az, el = math.atan2(d[0], d[1]), math.radians(12)
    vel = lambda a, e: speed * np.array([math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e)])

    def miss(a, e):
        _, _, c = fly(p0, vel(a, e), spin, goal, T=2.4, dt=0.01)
        return None if c is None or c["bounced"] else np.array([c["x"] - target[0], c["z"] - target[1]])

    for _ in range(25):
        m = miss(az, el)
        if m is None:
            el += math.radians(3)
            if el > math.radians(30):
                break
            continue
        if np.abs(m).max() < 0.01:
            return vel(az, el)
        ma, me = miss(az + 1e-3, el), miss(az, el + 1e-3)
        if ma is None or me is None:
            el += math.radians(1)
            continue
        J = np.stack([(ma - m) / 1e-3, (me - m) / 1e-3], 1)
        st = np.linalg.solve(J, -m)
        az += float(np.clip(st[0], -0.2, 0.2))
        el += float(np.clip(st[1], -0.1, 0.1))
    return vel(math.atan2(d[0], d[1]), math.radians(20))


def look(yaw, pitch, roll=0.0):
    """행 = 화면 오른쪽·아래·앞 (월드 방향). yaw 0 = 골대 쪽(+y), pitch + = 위."""
    cy, sy, cp, sp = math.cos(yaw), math.sin(yaw), math.cos(pitch), math.sin(pitch)
    f = np.array([sy * cp, cy * cp, sp])
    r = np.array([cy, -sy, 0.0])
    dn = np.cross(f, r)
    c, s = math.cos(roll), math.sin(roll)
    return np.stack([c * r + s * dn, -s * r + c * dn, f])


class Cam:
    def __init__(self, C, R, f, w, h):
        self.C, self.R, self.f, self.w, self.h = np.asarray(C, float), R, f, w, h
        self.K = np.array([[f, 0, w / 2], [0, f, h / 2], [0, 0, 1.0]])

    def to_cam(self, P):
        return (np.asarray(P, float) - self.C) @ self.R.T

    def proj(self, P):
        q = self.to_cam(P)
        return np.stack([self.f * q[..., 0] / q[..., 2] + self.w / 2, self.f * q[..., 1] / q[..., 2] + self.h / 2], -1)

    def plane_h(self, o, ex, ey):
        """평면 위 (a, b) → 화면 호모그래피 (점 = o + a·ex + b·ey)."""
        M = np.stack([self.R @ ex, self.R @ ey, self.R @ (np.asarray(o, float) - self.C)], 1)
        return self.K @ M


class Shake:
    """손떨림: 느린 흔들림이 크고 빠른 떨림은 작다. 회전(도)과 위치(m) 를 함께 흔든다."""
    LEVEL = {"none": (0.0, 0.0), "weak": (0.16, 0.003), "strong": (0.62, 0.012)}

    def __init__(self, level, seed):
        self.deg, self.m = self.LEVEL[level]
        r = np.random.default_rng(seed + 991)
        self.fr = np.array([0.45, 1.1, 2.3, 4.7, 8.0])
        self.am = 1 / self.fr ** 0.9
        self.am /= math.sqrt((self.am ** 2).sum() / 2)
        self.ph = r.uniform(0, 2 * math.pi, (6, 5))
        self.fj = self.fr * r.uniform(0.85, 1.15, (6, 5))

    def at(self, t):
        """yaw, pitch, roll (rad), dx, dy, dz (m)"""
        if not self.deg:
            return np.zeros(6)
        w = (self.am * np.sin(2 * math.pi * self.fj * t + self.ph)).sum(1)
        return np.concatenate([w[:3] * math.radians(self.deg) * [1, 1, 0.6], w[3:] * self.m])
