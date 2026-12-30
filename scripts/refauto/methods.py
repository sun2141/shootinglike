"""계산 방법마다의 속도를 한 표로 — `_refauto/methods.csv`.

실제 스피드건 값을 아는 킥이 생기면 `실제 속도` 칸에 적는다. 적은 값은 표를 다시 만들어도 남고, 맨 아래에 방법마다의 오차가 나온다.
방법 설명은 docs/SPEED_METHODS.md. 따로 돌리기: python3 scripts/refauto/methods.py /Volumes/KICKDOSA/freekick
"""
import csv
import json
import sys
from pathlib import Path

FILE = "methods.csv"
COLS = ("영상", "킥", "판정", "기존 방법 (궤적만)", "새 방법 (골망에 닿은 시간까지)", "골대 없이", "닿은 곳", "찬 뒤 닿을 때까지 (초)", "발사각 기존", "발사각 새", "대표로 쓰는 속도", "실제 속도")
TRUE = COLS[-1]
METHODS = {"flight": COLS[3], "arrival": COLS[4], "no_goal": COLS[5]}
AT = {"net": "골망", "frame": "골대", "before": "못 봄 (아직 날고 있었음)"}


def rows(led, known):
    out = []
    for v in led["videos"].values():
        for k in v.get("kicks") or []:
            m = (k.get("app") or {}).get("methods")
            if not m or k.get("status") in ("auto_excluded", "rejected"):
                continue
            hit, new = m.get("hit") or {}, m.get("arrival")
            out.append(dict(zip(COLS, (
                v["file"], k["kick"], k["status"], m["flight"]["kmh"], new["kmh"] if new else "", m.get("no_goal") or "",
                AT.get(hit.get("at"), ""), hit.get("after_kick", ""), m["flight"]["elev"], new["elev"] if new else "",
                round(k["fit"]["speed_kmh"], 1) if k.get("fit") else "", known.get((v["file"], str(k["kick"])), "")))))
    return sorted(out, key=lambda r: (r["영상"], r["킥"]))


def read_known(path):
    """사람이 적어 둔 실제 속도 {(영상, 킥): 값}."""
    if not path.exists():
        return {}
    with path.open(encoding="utf-8-sig", newline="") as f:
        return {(r["영상"], r["킥"]): r[TRUE].strip() for r in csv.DictReader(f) if r.get("킥") and (r.get(TRUE) or "").strip()}


def errors(table):
    """실제 속도를 아는 킥에서 방법마다 {이름: (킥 수, 평균 오차 %, 치우침 %)}. 새 방법이 닿는 순간을 못 찾은 킥은 기존 값과 같다."""
    out = {}
    for name in METHODS.values():
        e = []
        for r in table:
            try:
                true = float(r[TRUE])
            except (TypeError, ValueError):
                continue
            v = r[name] or (r[METHODS["flight"]] if name == METHODS["arrival"] else None)
            if v and true > 0:
                e.append(100 * (float(v) / true - 1))
        if e:
            out[name] = (len(e), sum(map(abs, e)) / len(e), sum(e) / len(e))
    return out


def write(led, out):
    path = Path(out) / FILE
    known = read_known(path)
    table = rows(led, known)
    if not table:
        return None
    # 원장에서 빠진 킥이라도 사람이 적은 실제 속도는 버리지 않는다
    have = {(r["영상"], str(r["킥"])) for r in table}
    table += [{c: "" for c in COLS} | {"영상": f, "킥": k, TRUE: t} for (f, k), t in known.items() if (f, k) not in have]
    tmp = path.with_suffix(".tmp")
    with tmp.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, COLS)
        w.writeheader()
        w.writerows(table)
        for name, (n, mean, bias) in errors(table).items():
            w.writerow({"영상": f"[오차] {name}", "판정": f"{n}개, 평균 {mean:.1f}%, 치우침 {bias:+.1f}%"})
    tmp.replace(path)
    return path


if __name__ == "__main__":
    o = Path(sys.argv[1]) / "_refauto"
    print(write(json.loads((o / "ledger.json").read_text(encoding="utf-8")), o) or "방법별 값이 아직 없습니다")
