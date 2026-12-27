"""가상 영상 실험실 Mac 작업: 관리자 화면(/admin/lab)에서 만든 실험을 가져와 영상을 만들고, 앱과 같은 코드로 재고, 결과를 올린다.

refauto.py --cloud 끝에 이어서 불린다 (5분마다). 한 번에 BUDGET 초만 일하고 나머지는 다음 실행에서 잇는다 —
새 영상 분석이 밀리지 않게. 서버(DB)에는 30분 확인 때와 실험이 끝났을 때만 연락한다.
영상·중간 결과: <영상 폴더>/_lab/  (같은 조건이면 영상을 다시 만들지 않는다)

손으로 돌리기 (서버 없이):
    python3 scripts/virtual-lab/lab.py /tmp/lab '{"mode":"virtual","goal":"adult","conds":["fps"],"sources":[]}'
"""
import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import time
import urllib.error
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "refauto"))
sys.path.insert(0, str(HERE))
import cv2  # noqa: E402

import library as lib  # noqa: E402

CONDS = json.loads((REPO / "lib/virtual-lab/conditions.json").read_text(encoding="utf-8"))
BUDGET = int(os.environ.get("VLAB_BUDGET_SEC", "240"))
WORKERS = int(os.environ.get("VLAB_WORKERS", "2"))
RENDER_V = "r2"              # 그리는 방식이 바뀌면 올린다 → 영상을 새로 만든다
IMG_W = 720
NODE_MIN = 18                # 이보다 낮은 node 는 측정 프로그램(TypeScript)을 읽지 못한다
BROKEN_STOP = 3              # 처음부터 이만큼 잇달아 프로그램이 멈추면 영상 탓이 아니다 → 실험을 멈추고 이유를 올린다


def plan(cfg):
    """설정 → 영상 목록 (lib/virtual-lab/index.ts stepsOf 와 같은 순서). steps 가 있으면 그 단계만, round 는 킥 묶음. 변형은 원본도 함께 재서 '원래 얼마나 맞는지' 를 같이 보인다."""
    out = []
    only = cfg.get("steps")
    n = CONDS["kicksPerStep"]
    first = (cfg.get("round") or 0) * n + 1
    if cfg["mode"] == "virtual":
        for c in CONDS["virtual"]:
            if c["id"] in cfg["conds"]:
                out += [{"cond": c["id"], "step": s["id"], "kick": k, "goal": cfg["goal"]}
                        for s in c["steps"] if not only or f"{c['id']}-{s['id']}" in only for k in range(first, first + n)]
    else:
        src = [s for s in CONDS["sources"] if s["id"] in cfg["sources"]]
        out += [{"cond": "orig", "step": "orig", "kick": s["id"], "file": s["file"]} for s in src]
        for c in CONDS["degrade"]:
            if c["id"] in cfg["conds"]:
                out += [{"cond": c["id"], "step": st["id"], "kick": s["id"], "file": s["file"]} for st in c["steps"] for s in src]
    for i in out:
        i["id"] = f"{i['cond']}-{i['step']}-{i['kick']}".replace("_", "-").lower()
    return out


def nodes():
    """이 Mac 에 있는 node 들의 (npx 경로, 버전, 이 컴퓨터용인가). npx 만 있고 node 가 없는 폴더는 뺀다 — PATH 의 옛 node 로 넘어가 죽는다."""
    here = shutil.which("npx")
    dirs = [Path(here).parent] if here else []
    dirs += [Path("/opt/homebrew/bin"), Path("/usr/local/bin"), Path.home() / ".volta/bin", *Path.home().glob(".nvm/versions/node/*/bin")]
    arch = {"x86_64": "x64", "amd64": "x64", "aarch64": "arm64"}.get(platform.machine().lower(), platform.machine().lower())
    out = []
    for d in dict.fromkeys(dirs):
        if not (d / "npx").exists() or not (d / "node").exists():
            continue
        try:
            v, a = subprocess.run([str(d / "node"), "-p", "process.versions.node + ' ' + process.arch"], capture_output=True, text=True, timeout=20).stdout.split()
            out.append((str(d / "npx"), tuple(int(x) for x in v.split(".")[:3]), a == arch))
        except (OSError, ValueError, subprocess.SubprocessError):
            continue
    return out


def measure_cmd(npx, *args, timeout=600, script=HERE / "measure.mts"):
    env = {**os.environ, "PATH": f"{Path(npx).parent}:{os.environ.get('PATH', '')}"}
    return subprocess.run([npx, "--yes", "tsx", str(script), *args], cwd=REPO, env=env, capture_output=True, text=True, timeout=timeout)


@lru_cache(maxsize=1)
def node():
    """측정에 쓸 (npx 경로, 안 되는 이유). launchd 의 PATH 에는 옛 node(v14)가 먼저 잡혀 측정이 모두 실패한 일이 있다(2026-12-24)
    → 이 컴퓨터용·새 버전부터 측정 프로그램을 빈손으로 켜 보고, 실제로 켜지는 것을 쓴다."""
    found = nodes()
    if not found:
        return None, "Mac 에서 node(npx) 를 찾지 못했습니다."
    ok = sorted((n for n in found if n[1][0] >= NODE_MIN), key=lambda n: (n[2], n[1]), reverse=True)
    if not ok:
        return None, f"Mac 의 node 가 오래됐습니다 (v{'.'.join(map(str, max(n[1] for n in found)))}). {NODE_MIN} 이상을 설치해 주세요: https://nodejs.org"
    last = ""
    for npx, _, _ in ok:
        try:
            p = measure_cmd(npx, timeout=120)
        except (OSError, subprocess.SubprocessError) as e:
            last = str(e)[:160]
            continue
        if p.returncode == 0:
            return npx, None
        last = why(p.stderr)
    return None, f"측정 프로그램이 켜지지 않습니다: {last}"


class Broken(RuntimeError):
    """측정 프로그램 자체가 돌지 않음 (영상이나 측정식 문제가 아님)."""


def why(stderr):
    """node 오류 글에서 이유가 적힌 줄. 마지막 줄은 '}' 나 node 버전일 때가 많다."""
    rows = [x.strip() for x in stderr.splitlines() if x.strip()]
    hit = next((x for x in rows if re.match(r"(\w*Error|npm (error|ERR!)|.*: (command not found|Operation not permitted))\b", x)), None)
    return (hit or next((x for x in reversed(rows) if len(x) > 3 and not x.startswith(("at ", "Node.js v"))), "이유 모름"))[:200]


def code_id():
    """측정 코드(lib/rearview)만의 지문. 화면만 바뀐 배포로는 달라지지 않는다. 커밋하지 않은 수정이 있으면 + 를 붙인다."""
    git = lambda *a: subprocess.run(["git", "-C", str(REPO), *a], capture_output=True, text=True).stdout.strip()
    h = git("rev-parse", "HEAD:lib/rearview")[:7]
    return f"{h}+" if h and git("status", "--porcelain", "lib/rearview") else h or None


def version():
    r = subprocess.run(["git", "-C", str(REPO), "rev-parse", "--short", "HEAD"], capture_output=True, text=True)
    return r.stdout.strip() or None


def video_for(item, folder, lab):
    key = json.dumps({k: v for k, v in item.items() if k != "id"}, sort_keys=True) + RENDER_V
    d = lab / "videos"
    d.mkdir(parents=True, exist_ok=True)
    out = d / f"{item['id']}-{hashlib.sha1(key.encode()).hexdigest()[:8]}.mp4"
    if out.exists() and Path(f"{out}.json").exists():
        return out
    tmp = out.with_suffix(".tmp.mp4")
    if "file" in item:
        from degrade import degrade
        src = lib.find(folder, item["file"])
        if src is None:
            raise RuntimeError(f"원본 {item['file']} 이 영상 폴더에 없습니다")
        degrade(src, item["kick"], item["cond"], item["step"], tmp)
    else:
        from render import render
        render(item, tmp)
    os.replace(f"{tmp}.json", f"{out}.json")
    os.replace(tmp, out)                     # 영상이 마지막 — 중간에 꺼져도 반쪽 영상을 쓰지 않는다
    return out


def thin(path, n=36):
    if not path:
        return None
    st = max(1, -(-len(path) // n))
    keep = path[::st]
    return [[round(p[0], 3), round(p[1], 1), round(p[2], 1)] for p in (keep if keep[-1] == path[-1] else [*keep, path[-1]])]


def track_score(truth, res):
    """정답 궤적과 비교: 골라인까지 장면 중 제자리(공 반지름 정도)를 잡은 수, 엉뚱한 것을 잡은 수."""
    got, tr = res.get("track") or [], truth.get("track")
    if not tr:
        return {"n": None, "good": len(got), "bad": 0}
    s, half = max(truth["width"], truth["height"]) / 1920, 0.5 / truth["fps"]
    good = bad = 0
    for t, u, v in got:
        m = min(tr, key=lambda p: abs(p[0] - t))
        if abs(m[0] - t) > half:
            continue
        if (m[1] - u) ** 2 + (m[2] - v) ** 2 <= (12 * s) ** 2:
            good += 1
        else:
            bad += 1
    return {"n": len(tr), "good": good, "bad": bad}


VAL = ("speedKmh", "distanceM", "elevDeg", "crossZ")


def one(item, folder, lab):
    r = {"id": item["id"], "cond": item["cond"], "step": item["step"], "kick": item["kick"]}
    none = {k: None for k in VAL}
    try:
        v = video_for(item, folder, lab)
        truth = json.loads(Path(f"{v}.json").read_text(encoding="utf-8"))
        res_p = Path(f"{v}.result.json")
        res_p.unlink(missing_ok=True)
        npx, bad = node()
        if bad:
            raise Broken(bad)
        p = measure_cmd(npx, str(v))
        if not res_p.exists():
            raise Broken("측정 프로그램이 멈췄습니다: " + why(p.stderr))
        res = json.loads(res_p.read_text(encoding="utf-8"))
        if "error" in res:
            raise RuntimeError("측정 오류: " + res["error"][:160])
    except Exception as e:  # noqa: BLE001 — 하나가 실패해도 나머지는 잰다
        return {**r, "error": str(e)[:240], "broken": isinstance(e, Broken), "truth": none, "app": {**none, "grade": "failed", "reasons": []}}
    rnd = lambda x: None if x is None else round(float(x), 2)
    return {
        **r, "video": v.name, "width": truth["width"], "height": truth["height"],
        "truth": {**{k: rnd(truth[k]) for k in VAL}, "bounced": truth["bounced"]},
        "app": {**{k: rnd(res[k]) for k in VAL}, "grade": res["grade"], "reasons": res["reasons"][:3]},
        "goalAuto": {k: res["goalAuto"][k] for k in ("found", "used", "errPx")},
        "ballAuto": res["ballAuto"], "tracking": track_score(truth, res),
        "truthPath": thin(truth["track"]), "appPath": thin(res["track"]), "M": truth.get("M"),
        "mix": (truth.get("spec") or {}).get("mix"),
    }


def link_originals(items):
    """변형 영상의 비교 궤적 = 원본에서 잡은 궤적을 그 변형 화면으로 옮긴 것."""
    orig = {i["kick"]: i for i in items if i["cond"] == "orig"}
    for i in items:
        o, M = orig.get(i["kick"]), i.pop("M", None)
        if not M or not o or o is i or not o.get("appPath"):
            continue
        out = []
        for t, x, y in o["appPath"]:
            q = [M[r][0] * x + M[r][1] * y + M[r][2] for r in range(3)]
            out.append([t, round(q[0] / q[2], 1), round(q[1] / q[2], 1)])
        i["truthPath"] = out
    return items


def still(v):
    """화면에 보일 한 장 (공을 고른 장면)."""
    tap = json.loads(Path(f"{v}.json").read_text(encoding="utf-8"))["tap"]
    c = cv2.VideoCapture(str(v))
    c.set(cv2.CAP_PROP_POS_MSEC, tap * 1000)
    ok, im = c.read()
    c.release()
    if not ok:
        return None
    im = cv2.resize(im, (IMG_W, round(im.shape[0] * IMG_W / im.shape[1])), interpolation=cv2.INTER_AREA)
    b = cv2.imencode(".jpg", im, [cv2.IMWRITE_JPEG_QUALITY, 72])[1].tobytes()
    return {"id": hashlib.sha1(b).hexdigest(), "mime": "image/jpeg", "bytes": b, "width": im.shape[1], "height": im.shape[0]}


def work(run, folder, lab, deadline, log=print):
    """남은 영상을 시간 안에서 처리. 다 끝났으면 True. 측정 프로그램이 아예 안 돌면 Broken."""
    p = lab / "runs" / f"{run['id']}.json"
    items = plan(run["config"])
    done = run.setdefault("results", {})

    def dead():
        """잰 것이 모두 프로그램 멈춤이면 그 이유."""
        bad = [r["error"] for r in done.values() if r.get("broken")]
        return bad[-1] if len(bad) >= BROKEN_STOP and len(bad) == len(done) else None

    def go(it):
        if time.time() > deadline or lib.paused() or dead():
            return None
        return one(it, folder, lab)

    todo = [i for i in items if i["id"] not in done]
    with ThreadPoolExecutor(WORKERS) as ex:
        for it, r in zip(todo, ex.map(go, todo)):
            if r is None:
                continue
            done[it["id"]] = r
            write(p, run)
    if dead():
        raise Broken(dead())
    log(f"가상 영상 실험 {run['id']}: {len(done)}/{len(items)}")
    return len(done) == len(items)


def write(p, v):
    p.parent.mkdir(parents=True, exist_ok=True)
    t = p.with_suffix(".tmp")
    t.write_text(json.dumps(v, ensure_ascii=False), encoding="utf-8")
    t.replace(p)


def finish(run, lab, api):
    from cloud import push_images
    items = link_originals([dict(run["results"][i["id"]]) for i in plan(run["config"])])
    imgs = []
    for i in items:
        v = i.pop("video", None)
        im = still(lab / "videos" / v) if v and (lab / "videos" / v).exists() else None
        if im:
            imgs.append(im)
            i["imageId"] = im["id"]
    push_images(api, imgs)
    return api.call("POST", "/api/admin/lab", {"op": "finish", "id": run["id"], "items": items, "version": run.get("version"), "code": run.get("code")},
                    timeout=120).get("runs") or []


def cycle(folder, base, due):
    """refauto 한 바퀴 뒤에 부른다. due = 이번이 30분마다의 서버 확인 차례인가."""
    from cloud import Api, mark_contact
    from upload import token
    if not folder.exists() or lib.paused():
        return
    lab = folder / "_lab"
    runs = lab / "runs"
    local = {}
    for p in sorted(runs.glob("*.json")) if runs.exists() else []:
        try:
            local[p.stem] = json.loads(p.read_text(encoding="utf-8"))
        except ValueError:
            continue
    if not due and all(r.get("sent") for r in local.values()):
        return
    tok = token()
    if not tok:
        return
    api = Api(base, tok)
    lab.mkdir(exist_ok=True)
    code = code_id()

    def take(opened):
        """서버가 준 실험을 이 Mac 의 할 일로 적는다."""
        for r in opened:
            if r["id"] not in local:
                local[r["id"]] = {"id": r["id"], "config": r["config"], "version": version(), "code": code, "results": {}}
                write(runs / f"{r['id']}.json", local[r["id"]])
                api.call("POST", "/api/admin/lab", {"op": "start", "id": r["id"], "code": code})

    with lib.Lock(lab / ".lock"):
        if due:
            try:
                take(api.call("POST", "/api/admin/lab", {"op": "next", "code": code, "version": version()})["runs"])
            except urllib.error.URLError as e:
                print(f"가상 영상 실험 목록을 받지 못했습니다 ({e})")
        deadline = time.time() + BUDGET
        while time.time() < deadline:
            run = next((r for _, r in sorted(local.items()) if not r.get("sent")), None)
            if run is None:
                break
            if run.get("code") != code and run["results"]:
                run.update(results={}, code=code, version=version())      # 재는 사이 측정 코드가 바뀌었다 — 섞지 않고 처음부터
            try:
                more = []
                _, bad = node()
                if bad is None:
                    try:
                        if not work(run, folder, lab, deadline):
                            break
                        more = finish(run, lab, api)
                    except Broken as e:
                        bad = str(e)
                if bad:
                    print(f"가상 영상 실험 {run['id']} 을 멈춥니다: {bad}")
                    api.call("POST", "/api/admin/lab", {"op": "fail", "id": run["id"], "error": bad, "version": version(), "code": code})
                mark_contact()
                run["sent"] = True
                write(runs / f"{run['id']}.json", run)
                take(more)                       # 자동 진행: 끝나면 서버가 고른 다음 실험을 바로 잇는다
            except urllib.error.URLError as e:
                print(f"가상 영상 실험 결과를 올리지 못했습니다 — 다음 실행에 다시 ({e})")
                break


if __name__ == "__main__":
    d = Path(sys.argv[1])
    d.mkdir(parents=True, exist_ok=True)
    run_ = {"id": "local", "config": json.loads(sys.argv[2])}
    work(run_, Path(sys.argv[3]) if len(sys.argv) > 3 else d, d, time.time() + 36000)
    write(d / "items.json", {"items": link_originals([dict(run_["results"][i["id"]]) for i in plan(run_["config"])])})
