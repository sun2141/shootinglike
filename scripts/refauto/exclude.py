"""측정이 안 될 것 같은 킥을 '자동 제외'로 (2026-12-15 사용자 결정).

규칙 (사람이 손대지 않은 킥만 — 확정·제외·되돌리기 표시, 찍은 점, 정답이 있으면 건드리지 않는다):
  1. 계산한 속도가 40 km/h 미만 또는 160 km/h 초과 (추정·확인 필요)
  2. 손으로 든 영상 + 자유 비행 짧음 + 초점거리 불확실이 겹친 '확인 필요'
  3. 수정 요청으로 두 번 넘게 다시 계산해도 확인 필요·측정 불가 (찍은 점이 있어도)
자동 제외는 원장의 판정만 바꾼다. 관리자 화면 '되돌리기'(keep)를 누르면 다시 계산하고 다시는 자동 제외하지 않는다.
"""
import json

STATUS = "auto_excluded"
PREFIX = "자동 제외: "
SPEED_MIN, SPEED_MAX = 40, 160
TOUCH = ("goal", "goal_partial", "ball", "kicker")


def reason(k, mk, has_truth):
    st = k.get("status")
    if st not in ("review", "B", "not_measurable"):
        return None
    if has_truth or mk.get("accepted") or mk.get("rejected") or mk.get("keep"):
        return None
    if (mk.get("recomputes") or 0) >= 2 and st in ("review", "not_measurable"):
        return "두 번 다시 계산해도 측정되지 않음"
    if any(t in mk for t in TOUCH):
        return None
    sp = (k.get("fit") or {}).get("speed_kmh")
    if sp is not None and st in ("review", "B") and not SPEED_MIN <= sp <= SPEED_MAX:
        return f"속도 {sp:.0f} km/h — {SPEED_MIN}~{SPEED_MAX} km/h 밖"
    rs = k.get("reasons") or []
    if (st == "review" and (k.get("camera_motion_px") or 0) > 4
            and any("자유 비행" in r for r in rs) and any("초점거리" in r for r in rs)):
        return "손으로 든 영상 + 짧은 비행 + 초점거리 불확실"
    return None


def apply(led, folder, path_of, load_meta, out):
    """원장 전체에 규칙을 적용한다. 바꾼 킥 수를 돌려준다."""
    try:
        truth = json.loads((out / "truth.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        truth = {}
    n = 0
    for fp, v in led["videos"].items():
        kicks = v.get("kicks") or []
        if not kicks:
            continue
        p = path_of(folder, v)
        if p is None:
            continue
        clicks = (load_meta(p).get("clicks") or {})
        for k in kicks:
            mk = clicks.get(str(k.get("kick")), {})
            why = reason(k, mk, str(k.get("kick")) in (truth.get(fp) or {}))
            if why:
                k["excluded_from"] = k.get("status")
                k["status"] = STATUS
                k["reasons"] = [PREFIX + why] + [r for r in (k.get("reasons") or []) if not r.startswith(PREFIX)]
                n += 1
    return n
