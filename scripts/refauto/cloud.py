"""관리자 화면(/admin/refauto)과 동기화하는 Mac 워커.

    python3 scripts/refauto/refauto.py /Volumes/64B/freekick --cloud

한 번 실행에:
  1. 관리자 화면에 남은 수정 요청을 가져와 영상 옆 <이름>.json 에 반영
  2. 수정 요청이 있는 영상은 다시 계산, 새 영상은 처음 계산
  3. 바뀐 결과·확인 이미지를 올리고, 처리한 요청을 완료로 표시
자동 실행은 install_launchd.sh 가 5분마다 + 폴더에 파일이 들어올 때 이 명령을 부르게 한다.
"""
import base64
import hashlib
import json
import os
import math
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import cv2

import library as lib
from refauto import load_ledger, run, save_ledger
from review import sidecar_update
from upload import token

IMG_W = 1280            # 올리는 이미지 가로 (DB 용량을 아끼려고 줄인다)
SLIM_STATUSES = ("auto_excluded", "not_measurable")
PAYLOAD = "p3"          # 올리는 모양이 바뀌면 올리기를 한 번 다시 한다 (p2: 출처·정답·킥 지점 좌표, p3: 촬영 구도·촬영 시각)
BATCH_BYTES = 3_000_000  # Vercel 요청 한도 4.5MB 안쪽


class Api:
    def __init__(self, base, tok):
        self.base, self.tok = base.rstrip("/"), tok

    def call(self, method, path, body=None, timeout=60):
        data = None if body is None else json.dumps(body, ensure_ascii=False, default=float).encode()
        req = urllib.request.Request(self.base + path, data=data, method=method,
                                     headers={"Content-Type": "application/json", "x-admin-token": self.tok})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read() or b"{}")


# ------------------------------------------------------------ 이미지
def encode(path, width=IMG_W):
    img = cv2.imread(str(path))
    if img is None:
        return None
    if img.shape[1] > width:
        s = width / img.shape[1]
        img = cv2.resize(img, (width, int(round(img.shape[0] * s))), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 80])
    if not ok:
        return None
    b = buf.tobytes()
    return {"id": hashlib.sha1(b).hexdigest(), "mime": "image/jpeg", "bytes": b,
            "width": img.shape[1], "height": img.shape[0]}


def push_images(api, imgs):
    if not imgs:
        return
    uniq = {i["id"]: i for i in imgs}
    missing = set()
    ids = list(uniq)
    for k in range(0, len(ids), 400):
        missing |= set(api.call("POST", "/api/admin/refauto/images", {"check": ids[k:k + 400]})["missing"])
    batch, size = [], 0
    for iid in missing:
        im = uniq[iid]
        item = {"id": iid, "mime": im["mime"], "b64": base64.b64encode(im["bytes"]).decode(),
                "width": im["width"], "height": im["height"]}
        # 서버는 한 번에 20장까지만 받는다 (넘으면 말없이 버려진다)
        if batch and (len(batch) >= 20 or size + len(item["b64"]) > BATCH_BYTES):
            api.call("POST", "/api/admin/refauto/images", {"images": batch}, timeout=120)
            batch, size = [], 0
        batch.append(item)
        size += len(item["b64"])
    if batch:
        api.call("POST", "/api/admin/refauto/images", {"images": batch}, timeout=120)


# ------------------------------------------------------------ 결과 → 올릴 모양
def expected_cv():
    """requirements.txt 에 고정한 OpenCV 판 (예: 5.0.0.93 → '5.0.0')."""
    try:
        for line in (Path(__file__).parent / "requirements.txt").read_text(encoding="utf-8").splitlines():
            if line.startswith("opencv-python-headless=="):
                return ".".join(line.split("==")[1].strip().split(".")[:3])
    except OSError:
        pass
    return None


def default_coord_w(info):
    """예전 원장처럼 킥에 coord_w 가 없을 때: pipeline 의 Reader 와 같은 규칙(가로 1920 이하로 축소)."""
    info = info or {}
    w, h = info.get("width"), info.get("height")
    if not w:
        return None
    if info.get("rotate") in (90, 270) and h:
        w = h
    return int(round(w * min(1.0, 1920 / w)))


# ------------------------------------------------------------ 정답 (관리자 화면에서 입력한 레이더 속도·페널티킥 여부)
# 화면에서 입력하면 DB 에 바로 들어가고, 여기(_refauto/truth.json)에도 남겨 DB 를 지워도·다시 계산해도 유지된다.
def load_truth(out):
    try:
        return json.loads((out / "truth.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save_truth(out, t):
    tmp = out / "truth.json.tmp"
    tmp.write_text(json.dumps(t, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(out / "truth.json")


def truth_for(recs, k):
    """다시 계산해 킥 번호가 바뀌어도 킥 순간(t_kick)이 0.4초 안이면 같은 킥으로 본다."""
    if not recs:
        return None
    t = (k.get("fit") or {}).get("t_kick")
    same = recs.get(str(k.get("kick")))
    if same and (t is None or same.get("t_kick") is None or abs(same["t_kick"] - t) < 0.4):
        return same
    if t is not None:
        for r in recs.values():
            if r.get("t_kick") is not None and abs(r["t_kick"] - t) < 0.4:
                return r
    return None


def view_of(k):
    """손촬영 테스트 체크리스트(/admin/handheld)가 영상을 구도별로 나누는 값.
    angle: 슛 방향과 '폰→공' 방향 사이 각 (0 = 공 바로 뒤, 90 = 옆) · dist: 폰~공 수평 거리(m) · cam_h: 폰 높이(m)
    fov: 가로 화각(도, 줌 판별) · goal: full | partial | none (골대가 화면에 얼마나 보였나)"""
    f = k.get("fit") or {}
    cam = k.get("cam") or {}
    v = {"goal": None, "angle": None, "dist": None, "cam_h": None, "fov": None}
    if f.get("no_goal"):
        v["goal"] = "none"
    elif k.get("goal_partial"):
        v["goal"] = "partial"
    elif k.get("goal"):
        v["goal"] = "full"
    elif k.get("status") == "not_measurable":
        v["goal"] = "none"
    try:
        size = cam.get("size") or [None]
        if cam.get("f") and size[0]:
            v["fov"] = round(math.degrees(2 * math.atan(size[0] / 2 / float(cam["f"]))), 1)
        R, t, P, V = cam.get("R"), cam.get("t"), f.get("P0"), f.get("v0")
        if R and t and P and V:
            C = [-sum(R[r][c] * t[r] for r in range(3)) for c in range(3)]   # 폰 위치 = -Rᵀt
            dx, dy = P[0] - C[0], P[1] - C[1]
            d = math.hypot(dx, dy)
            vh = math.hypot(V[0], V[1])
            if d > 0 and vh > 0:
                cosv = max(-1.0, min(1.0, (dx * V[0] + dy * V[1]) / d / vh))
                v["angle"] = round(math.degrees(math.acos(cosv)), 1)
                v["dist"] = round(d, 2)
                v["cam_h"] = round(C[2], 2)
    except (TypeError, ValueError, IndexError, ZeroDivisionError):
        pass
    return v


def shot_at(path):
    """폰이 기록한 촬영 시각 (삼각대·손촬영 동시 촬영 짝 찾기). ffprobe 가 없거나 태그가 없으면 None."""
    if path is None:
        return None
    try:
        out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format_tags=creation_time,com.apple.quicktime.creationdate",
                              "-of", "json", str(path)], capture_output=True, text=True, timeout=30).stdout
        tags = (json.loads(out).get("format") or {}).get("tags") or {}
        return tags.get("com.apple.quicktime.creationdate") or tags.get("creation_time")
    except Exception:  # noqa: BLE001 — 덤 정보
        return None


def video_bytes(out, c):
    p = out / "clips" / c["file"]
    if not p.exists() or not 0 < p.stat().st_size <= 1_400_000:
        return None
    b = p.read_bytes()
    return {"id": hashlib.sha1(b).hexdigest(), "mime": "video/mp4", "bytes": b, "width": None, "height": None}


def kick_payload(out, stem, k, imgs, coord_w=None, truth=None):
    f = k.get("fit") or {}
    ov = out / "overlays" / f"{stem}_k{k.get('kick')}.jpg"
    fr = out / "frames" / f"{stem}_k{k.get('kick')}.jpg"
    ov_i = encode(ov) if ov.exists() else None
    fr_i = encode(fr) if fr.exists() else None
    # 자동 제외·측정 불가 킥은 수정 화면의 후보 장면을 올리지 않는다 (DB 용량 — 되살리면 다시 계산되며 그때 올라간다).
    # 확인용 짧은 영상은 모두 올린다: 제외한 킥은 clip.py 가 작게 만든다
    slim = k.get("status") in SLIM_STATUSES
    cands = []
    for c in ([] if slim else (k.get("candidates", []) or [])):
        ci = encode(out / "frames" / c["file"], 960)
        if ci:
            imgs.append(ci)
            cands.append({"n": c["n"], "imageId": ci["id"]})
    for i in (ov_i, fr_i):
        if i:
            imgs.append(i)
    # 확인용 짧은 영상 (수정 화면에서 넘겨 보며 공·골대를 찍는다). 이미지와 같은 표에 mime 만 다르게
    clip_i = None
    cl = k.get("clip") or None
    if cl:
        clip_i = video_bytes(out, cl)
        if clip_i:
            imgs.append(clip_i)
    track = k.get("track") or []
    t_end = (f.get("goal_cross") or {}).get("t") or (track[-1][1] if track else None)
    calib = k.get("calib") or {}
    return {
        "kick": k.get("kick"), "status": k.get("status"), "source": k.get("source", "auto"),
        "reasons": k.get("reasons", []), "notes": k.get("notes") or [],
        "speedKmh": f.get("speed_kmh"), "elevDeg": f.get("elev_deg"),
        "distM": -f["P0"][1] if f.get("P0") and not f.get("no_goal") else None, "rmsPx": f.get("rms_px"),
        "trackPoints": k.get("track_points"),
        "data": {
            "coord_w": k.get("coord_w") or coord_w, "camera_motion_px": k.get("camera_motion_px"),
            "t_kick": f.get("t_kick"), "t_end": t_end, "ball_px": k.get("ball_px"),
            "goal_cross": f.get("goal_cross"), "goal": k.get("goal"),
            "calib": {x: calib.get(x) for x in ("f", "heights", "line_far_inliers", "line_rms_m", "ball_ratio", "reused_scene")},
            # 킥 지점(골대 좌표, m): x 가로(골대 가운데 0) · y 골라인까지(음수) · z 높이 — 페널티 지점(0, -11) 확인에 쓴다
            "p0": [round(float(x), 3) for x in f["P0"]] if f.get("P0") and not f.get("no_goal") else None,
            "no_goal": bool(f.get("no_goal")),      # 골대 없이 잰 킥 (골라인 거리 없음)
            "clip": ({"imageId": clip_i["id"], "start": cl["start"], "step": cl["step"], "count": cl["count"],
                      "fps": cl["fps"]} if clip_i else None),
            "ref_frame": k.get("ref_frame"),
            "excluded_from": k.get("excluded_from") if k.get("status") == "auto_excluded" else None,
            "view": view_of(k),
            **({"truth": truth.get("truth"), "penalty": truth.get("penalty")} if truth else {}),
        },
        "overlayImageId": ov_i["id"] if ov_i else None,
        "frameImageId": fr_i["id"] if fr_i else None,
        "candidateFrames": cands,
    }


STATUS_KO = {"A": "확정", "B": "추정", "review": "확인 필요", "manual": "수동 확정", "rejected": "제외", "not_freekick": "프리킥 아님",
             "not_measurable": "측정 불가", "auto_excluded": "자동 제외"}


def kick_brief(k):
    """수정 전후 비교용: (판정, 속도, 첫 이유)."""
    if not k:
        return None
    sp = (k.get("fit") or {}).get("speed_kmh")
    rs = [r for r in (k.get("reasons") or []) if r]
    return (k.get("status"), None if sp is None else round(float(sp), 1), rs[0] if rs else None)


def edit_result(action, b, k):
    """관리자 화면에 보일 결과 한 줄. 예: '확인 필요 → 확정 · 78.4 km/h', '그대로 확인 필요 — 멈춘 공을 찾지 못함'."""
    if action == "truth":
        return "정답 저장"
    if action == "accept":
        return "확정 기록"
    if action == "reject":
        return "제외 기록"
    a = kick_brief(k)
    if a is None:
        return "다시 계산했지만 이 킥을 다시 찾지 못함 (킥 번호가 바뀌었을 수 있음)"
    st = STATUS_KO.get(a[0], a[0])
    sp = f" · {a[1]:.1f} km/h" if a[1] is not None else ""
    if b is None or b[0] != a[0]:
        head = f"{STATUS_KO.get(b[0], b[0])} → {st}" if b else st
    elif b[1] != a[1]:
        head = f"그대로 {st} (속도 {b[1] if b[1] is not None else '없음'} → {a[1] if a[1] is not None else '없음'})"
        sp = ""
    else:
        head = f"그대로 {st}"
    why = f" — {a[2]}" if a[0] not in ("A", "manual") and a[2] else ""
    return (head + sp + why)[:480]


def source_of(v):
    """유튜브 수집으로 들어온 영상이면 출처(주소·제목·Jev 판단)."""
    try:
        import collect
        return collect.source_for(v["file"])
    except Exception:
        return None


def video_payload(out, fp, v, imgs, truth=None, folder=None):
    stem = Path(v["file"]).stem
    info = dict(v.get("info") or {})
    if folder is not None and not str(v.get("file") or "").startswith("yt_"):
        try:
            info["shot_at"] = shot_at(lib.path_of(folder, v))
        except Exception:  # noqa: BLE001
            pass
    src = source_of(v)
    if src:
        info["source"] = src
    pv = v.get("preview")                          # 킥을 못 찾은 영상의 앞부분
    pv_i = video_bytes(out, pv) if pv else None
    if pv_i:
        imgs.append(pv_i)
        info["clip"] = {"imageId": pv_i["id"], **{x: pv[x] for x in ("start", "step", "count", "fps", "part")}}
    recs = (truth or {}).get(fp)
    return {
        "id": fp, "file": v["file"], "status": v.get("status", "unknown"), "reason": v.get("reason"),
        "meta": v.get("meta"), "info": info, "processedAt": v.get("processed_at"),
        "kicks": [kick_payload(out, stem, k, imgs, default_coord_w(v.get("info")), truth_for(recs, k))
                  for k in v.get("kicks", []) if k.get("kick")],
    }


def digest(v, truth=None):
    keep = {k: v.get(k) for k in ("file", "status", "reason", "meta", "processed_at")}
    keep["kicks"] = [{x: k.get(x) for x in ("kick", "status", "reasons", "fit", "notes", "clip")} for k in v.get("kicks", [])]
    if v.get("preview"):
        keep["preview"] = v["preview"]
    keep["payload"] = PAYLOAD
    keep["truth"] = truth
    keep["source"] = bool(source_of(v))
    return hashlib.sha1(json.dumps(keep, sort_keys=True, default=float).encode()).hexdigest()


# ------------------------------------------------------------ 한 번 돌기
def apply_human_flags(folder, led, log=print):
    """영상 옆 메모(.json)의 사람 결정(제외·확정)을 원장 판정에 맞춘다.
    예전 계산이 실패한 킥에 결정을 적용하지 않아 제외한 킥이 '확인 필요'로 남아 있던 것을 고친다 (다시 계산 없이)."""
    fixed = 0
    for v in led["videos"].values():
        if not v.get("kicks"):
            continue
        video = lib.path_of(folder, v)
        side = video.with_suffix(".json") if video else None
        if not side or not side.exists():
            continue
        try:
            clicks = json.loads(side.read_text(encoding="utf-8")).get("clicks") or {}
        except Exception:
            continue
        for k in v["kicks"]:
            human = clicks.get(str(k.get("kick"))) or {}
            want = None
            if human.get("rejected"):
                want = "rejected"
            elif human.get("accepted") and k.get("fit"):
                want = "manual"
            if want and k.get("status") != want:
                log(f"  사람 결정 반영: {v['file']} 킥{k.get('kick')} {k.get('status')} → {want}")
                k["status"], k["source"] = want, "manual"
                fixed += 1
    return fixed


def heartbeat(base, folder, usb, paused=False):
    """관리자 대시보드가 'Mac 꺼짐'과 'USB 빠짐·일시정지'를 구별하도록 살아 있다는 신호만 보낸다 (실패해도 무시)."""
    tok = token()
    if not tok:
        return
    try:
        Api(base, tok).call("POST", "/api/admin/refauto/sync", {"videos": [], "state": {"heartbeat": {
            "at": datetime.now(timezone.utc).isoformat(), "host": socket.gethostname(),
            "folder": str(folder), "usb": usb, "paused": paused}}}, timeout=20)
    except Exception as e:  # noqa: BLE001 — 신호는 덤이라 분석을 막지 않는다
        print(f"상태 신호 보내기 실패: {e}")


# 서버(DB) 연락 줄이기 — Neon 은 요청이 5분 없어야 잠든다. 5분마다 연락하면 하루 종일 깨어 있어 비용이 든다.
# 그래서 Mac 은 5분마다 USB 를 보되, 서버에는 '올릴 결과가 있을 때'와 '30분마다 한 번'(수정 요청 확인 + 살아 있음)만 연락한다.
CONTACT_EVERY = int(os.environ.get("REFAUTO_CONTACT_MIN", "30")) * 60
CONTACT_FILE = lib.STATE_DIR / "last_contact"


def contact_due():
    try:
        return time.time() - float(CONTACT_FILE.read_text().strip()) >= CONTACT_EVERY - 30
    except (OSError, ValueError):
        return True


def mark_contact():
    try:
        CONTACT_FILE.parent.mkdir(parents=True, exist_ok=True)
        CONTACT_FILE.write_text(str(time.time()))
    except OSError:
        pass


def cycle(folder, base):
    due = contact_due()
    if lib.paused():
        print(f"일시정지 중입니다 ({lib.PAUSE}). USB 안전 분리가 끝나면 풀립니다.")
        if due:
            heartbeat(base, folder, folder.exists(), paused=True)
            mark_contact()
        return
    if not folder.exists():
        print(f"{folder} 가 없습니다 (USB 가 빠졌나요?). 다음 실행에 다시 봅니다.")
        if due:
            heartbeat(base, folder, False)
            mark_contact()
        return
    if due:
        heartbeat(base, folder, True)  # 분석이 길어져도 '돌아가는 중'으로 보이게 시작할 때 한 번
    tok = token()
    if not tok:
        sys.exit("ADMIN_REFERENCE_TOKEN 을 찾지 못했습니다. .env.local 에 넣거나 환경변수로 주세요.")
    api = Api(base, tok)
    out = folder / "_refauto"
    out.mkdir(exist_ok=True)
    with lib.Lock(out / ".cloud.lock"):
        started = time.time()
        led = load_ledger(out)

        # 1) 수정 요청 (30분마다만 확인 — 화면에서 고친 내용은 최대 30분 뒤 반영)
        edits = []
        if due:
            try:
                edits = api.call("GET", "/api/admin/refauto/edits?status=open")["edits"]
            except urllib.error.URLError as e:
                print(f"관리자 서버에 닿지 않습니다 ({e}). 로컬 처리만 합니다.")
                edits, api = [], None
        redo, handled, failed = set(), [], []
        # 다시 계산하는 요청: 화면에 'Mac 계산 중' 으로 보이게 하고, 끝나면 전후를 비교해 결과로 남긴다
        before = {}
        for e in edits:
            v_ = led["videos"].get(e["videoId"])
            k_ = next((k for k in (v_ or {}).get("kicks", []) if k.get("kick") == e["kick"]), None)
            before[e["id"]] = kick_brief(k_)
        work = [{"id": e["id"], "status": "working", "result": "Mac 다시 계산 중"} for e in edits
                if e["action"] in ("recompute", "keep", "restore") and led["videos"].get(e["videoId"])]
        if work and api is not None:
            try:
                api.call("PATCH", "/api/admin/refauto/edits", {"items": work})
            except urllib.error.URLError:
                pass
        for e in edits:
            v_ = led["videos"].get(e["videoId"])
            video = lib.path_of(folder, v_) if v_ else None
            if video is None:
                failed.append(e["id"])
                continue
            name = video.name
            if e["action"] == "truth":
                # 정답은 다시 계산할 필요가 없다 — 결과 폴더의 truth.json 에만 적는다 (DB 에는 화면에서 이미 들어감)
                t = load_truth(out)
                m = e.get("meta") or {}
                recs = t.setdefault(e["videoId"], {})
                if m.get("truth") is None and m.get("penalty") is None:
                    recs.pop(str(e["kick"]), None)
                else:
                    recs[str(e["kick"])] = {"truth": m.get("truth"), "penalty": m.get("penalty"), "t_kick": m.get("t_kick")}
                save_truth(out, t)
                handled.append(e["id"])
                continue
            if e["action"] == "recompute":
                sidecar_update(video, e["kick"], e.get("meta") or {}, e.get("clicks"), recompute=True)
                redo.add(name)
            elif e["action"] in ("keep", "restore"):
                # 자동 제외 되돌리기 → 다시 계산 (keep 표시가 있으면 다시는 자동 제외하지 않는다)
                # restore: 사람이 제외·확정한 것을 지우고 다시 계산
                sidecar_update(video, e["kick"], None, None, e["action"])
                redo.add(name)
            else:
                flag = "accepted" if e["action"] == "accept" else "rejected"
                sidecar_update(video, e["kick"], None, None, flag)
                # 다시 계산하지 않아도 되도록 원장에도 바로 적는다
                for k in led["videos"][e["videoId"]].get("kicks", []):
                    if k.get("kick") == e["kick"]:
                        k["status"] = "manual" if flag == "accepted" else "rejected"
                        k["source"] = "manual"
            handled.append(e["id"])
        if handled:
            save_ledger(out, led)
            # 확정·제외만 바뀐 영상도 판정 폴더를 옮긴다
            lib.organize(folder, led)
            save_ledger(out, led)
        if redo:
            print(f"수정 요청 반영해 다시 계산: {', '.join(sorted(redo))}")
            run(folder, redo=True, only=sorted(redo))

        # 2) 새 영상
        run(folder)

        led = load_ledger(out)
        if apply_human_flags(folder, led):
            save_ledger(out, led)
            lib.organize(folder, led)
            save_ledger(out, led)

        lib.backup(folder, out / "ledger.json")
        if api is None:
            return
        if lib.paused():
            # 수정 요청은 완료로 표시하지 않는다 — 다음 실행에서 다시 반영·계산된다 (같은 값이라 여러 번 반영해도 같다)
            print("일시정지 요청 — 올리기는 다음 실행으로 미룹니다 (USB 안전 분리)")
            return
        # 3) 바뀐 것만 올리기
        led = load_ledger(out)
        truth = load_truth(out)
        pending = [fp for fp, v in led["videos"].items() if v.get("synced") != digest(v, truth.get(fp))]
        if not due and not pending and not handled and not failed:
            print("올릴 것 없음 — 서버 연락은 30분마다만 (DB 가 잠들 수 있게)")
            return
        n = 0
        for fp, v in led["videos"].items():
            d = digest(v, truth.get(fp))
            if v.get("synced") == d:
                continue
            imgs = []
            payload = video_payload(out, fp, v, imgs, truth, folder)
            try:
                push_images(api, imgs)
                api.call("POST", "/api/admin/refauto/sync", {"videos": [payload]}, timeout=120)
                v["synced"] = d
                n += 1
            except urllib.error.URLError as e:
                print(f"✗ {v['file']} 올리기 실패: {e}")
        save_ledger(out, led)

        if handled:
            by_id = {e["id"]: e for e in edits}
            items = []
            for i in handled:
                e = by_id.get(i) or {}
                v_ = led["videos"].get(e.get("videoId"))
                k_ = next((k for k in (v_ or {}).get("kicks", []) if k.get("kick") == e.get("kick")), None)
                items.append({"id": i, "status": "done", "result": edit_result(e.get("action"), before.get(i), k_)})
            api.call("PATCH", "/api/admin/refauto/edits", {"items": items})
        if failed:
            api.call("PATCH", "/api/admin/refauto/edits",
                     {"ids": failed, "status": "failed", "result": "영상 파일을 찾지 못함"})
        cv_want = expected_cv()
        if cv_want and cv_want != cv2.__version__:
            print(f"주의: OpenCV {cv2.__version__} — 검증한 판은 {cv_want}. install_launchd.sh 를 다시 실행해 맞추세요.")
        summary = {}
        for v in led["videos"].values():
            for k in v.get("kicks", []):
                summary[k.get("status")] = summary.get(k.get("status"), 0) + 1
        api.call("POST", "/api/admin/refauto/sync", {"videos": [], "state": {
            "worker": {"at": datetime.now(timezone.utc).isoformat(), "host": socket.gethostname(),
                       "folder": str(folder), "summary": summary, "seconds": round(time.time() - started),
                       "cv": cv2.__version__, "cv_expected": cv_want},
            "manual_refs": led.get("manual_refs", []),
            "heartbeat": {"at": datetime.now(timezone.utc).isoformat(), "host": socket.gethostname(),
                          "folder": str(folder), "usb": True, "paused": False},
        }})
        mark_contact()
        print(f"동기화: 영상 {n}개 올림 · 수정 요청 {len(handled)}건 처리")
