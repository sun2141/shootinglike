#!/usr/bin/env python3
"""프리킥 레퍼런스 자동 작업.

    python3 scripts/refauto/refauto.py <영상 폴더>            # 새 영상만 처리
    python3 scripts/refauto/refauto.py <영상 폴더> --all      # 전부 다시
    python3 scripts/refauto/refauto.py <영상 폴더> --review   # 확인 페이지 (브라우저)
    python3 scripts/refauto/refauto.py <영상 폴더> --upload   # 확정된 레퍼런스를 앱 DB 로

결과는 <영상 폴더>/_refauto/ 에 쌓인다:
    ledger.json      전체 원장 (영상별·킥별 모든 값)
    references.csv   확정(A)·추정(B) 레퍼런스 표
    methods.csv      계산 방법마다의 속도 (실제 속도를 적으면 방법마다의 오차)
    overlays/*.jpg   보정·궤적 확인 이미지
영상 옆에 <영상이름>.json 을 두면 기본값 대신 쓴다 (예: {"kicker_cm": 182, "goal": "youth", "ball": 4}).
"""
import argparse
import csv
import datetime as dt
import hashlib
import json
import sys
import time
import traceback
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))



def fingerprint(p):
    """앞 4MB + 크기. 이름이 달라도 같은 영상이면 같은 값 (예: 05 와 10)."""
    h = hashlib.md5()
    with open(p, "rb") as f:
        h.update(f.read(4 << 20))
    h.update(str(p.stat().st_size).encode())
    return h.hexdigest()[:16]


def load_ledger(out):
    p = out / "ledger.json"
    led = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {"version": 1, "videos": {}}
    # 사람이 직접 분석해 확정한 레퍼런스 (2026-09 수동 분석). 한 번만 들여온다
    if "manual_refs" not in led:
        seed = HERE / "manual_refs.json"
        led["manual_refs"] = json.loads(seed.read_text(encoding="utf-8")) if seed.exists() else []
    return led


def save_ledger(out, led):
    import time
    for attempt in range(4):          # 외장 디스크·동기화 폴더에서 가끔 쓰기가 한 번 실패한다
        try:
            tmp = out / "ledger.json.tmp"
            tmp.write_text(json.dumps(led, ensure_ascii=False, indent=1, default=float), encoding="utf-8")
            tmp.replace(out / "ledger.json")
            write_csv(out, led)
            return
        except OSError:
            if attempt == 3:
                raise
            time.sleep(1.0)


def rows(led):
    for m in led.get("manual_refs", []):
        yield {
            "file": m["file"], "kick": m["kick"], "status": m["status"], "speed_kmh": m["speed_kmh"],
            "launch_deg": m.get("elev_deg"), "kick_to_goalline_m": m.get("dist_m"),
            "goal_cross_z_m": m.get("goal_cross_z") if m.get("goal_cross_z") is not None else "",
            "kick_time_s": m.get("t_kick"), "track_points": "", "fit_rms_px": "", "focal_px": "",
            "reasons": (m.get("result", "") + " / " + m.get("method", "")) + (f" / 범위 {m['speed_range'][0]}~{m['speed_range'][1]}" if m.get("speed_range") else ""),
            "source": "manual", "fingerprint": "",
        }
    for fp, v in sorted(led["videos"].items(), key=lambda kv: kv[1]["file"]):
        for k in v.get("kicks", []):
            if "fit" not in k:
                continue
            f = k["fit"]
            yield {
                "file": v["file"], "kick": k["kick"], "status": k["status"],
                "speed_kmh": round(f["speed_kmh"], 1), "launch_deg": round(f["elev_deg"], 1),
                "kick_to_goalline_m": "" if f.get("no_goal") else round(-f["P0"][1], 1),
                "goal_cross_z_m": round(f["goal_cross"]["z"], 2) if f.get("goal_cross") else "",
                "kick_time_s": round(f["t_kick"], 3), "track_points": k.get("track_points"),
                "fit_rms_px": round(f["rms_px"], 2), "focal_px": round(k["calib"]["f"]),
                "reasons": " / ".join(k.get("reasons", [])), "source": k.get("source", "auto"),
                "fingerprint": fp,
            }


def write_csv(out, led):
    rs = list(rows(led))
    if not rs:
        return
    with open(out / "references.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=list(rs[0].keys()))
        w.writeheader()
        w.writerows(rs)


def run(folder, redo=False, only=None):
    """처리한 영상 이름 목록을 돌려준다. 끝나면 영상을 판정별 폴더로 정리한다."""
    import pipeline
    import library as lib
    out = folder / "_refauto"
    out.mkdir(exist_ok=True)
    led = load_ledger(out)
    vids = list(lib.iter_videos(folder))
    if only:
        want = {lib.nfc(o) for o in only}
        vids = [p for p in vids if lib.nfc(p.name) in want or lib.nfc(p.stem) in want]
    # 사람이 찍어 둔 기준(키커 등)이 있는 영상을 먼저: 그 카메라를 같은 삼각대의 다른 영상이 재사용한다
    def has_clicks(p):
        m = p.with_suffix(".json")
        try:
            return bool(json.loads(m.read_text(encoding="utf-8")).get("clicks")) if m.exists() else False
        except Exception:
            return False
    vids.sort(key=lambda p: (not has_clicks(p), p.name))
    import time as _time
    fresh = [p for p in vids if _time.time() - p.stat().st_mtime < 60]
    for p in fresh:
        print(f"- {p.name}: 복사 중일 수 있어 다음 실행으로 미룸")
    vids = [p for p in vids if p not in fresh]
    seen, done, dups = {}, [], []
    known = {fp: lib.path_of(folder, v) for fp, v in led["videos"].items()}
    # 골대 없이 재기용 렌즈 프로필: 확정 킥으로 카메라별 초점거리·공 크기 보정 (처리 전에 만들어 이번 실행에 쓴다)
    try:
        import goalless
        goalless.update_lenses(out, led, folder, lib.path_of)
    except Exception:
        traceback.print_exc()
    for p in vids:
        if lib.paused():
            print("일시정지 요청 — 여기서 멈춥니다 (USB 안전 분리)")
            break
        fp = fingerprint(p)
        if fp in seen:
            print(f"- {p.name}: {seen[fp]} 과 같은 영상 — 건너뜀")
            dups.append(p)
            continue
        old = led["videos"].get(fp)
        if old and known.get(fp) is not None and known[fp].exists() and not lib.same(known[fp], p):
            print(f"- {p.name}: 이미 처리한 {old.get('file')} 과 같은 영상 — 건너뜀")
            dups.append(p)
            continue
        seen[fp] = p.name
        meta_p = p.with_suffix(".json")
        meta_m = meta_p.stat().st_mtime if meta_p.exists() else 0
        if old and not redo and old.get("meta_mtime", 0) >= meta_m and old.get("pipeline") == pipeline.VERSION:
            if old.get("file") != p.name:
                print(f"- {p.name}: 이미 처리한 {old.get('file')} 과 같은 영상 — 건너뜀")
            old["path"] = lib.rel(folder, p)
            continue
        print(f"▶ {lib.rel(folder, p)}")
        try:
            r = pipeline.process(p, out / "overlays", log=print)
        except Exception as e:
            traceback.print_exc()
            r = {"file": p.name, "status": "error", "reason": str(e), "kicks": []}
        # 업로드 기록은 다시 계산해도 유지
        if old:
            up = {k.get("kick"): k.get("uploaded_id") for k in old.get("kicks", []) if k.get("uploaded_id")}
            for k in r.get("kicks", []):
                if k.get("kick") in up:
                    k["uploaded_id"] = up[k["kick"]]
            if old.get("synced"):
                r["synced"] = old["synced"]
        r.update(fingerprint=fp, meta_mtime=meta_m, pipeline=pipeline.VERSION, path=lib.rel(folder, p),
                 processed_at=dt.datetime.now().isoformat(timespec="seconds"))
        led["videos"][fp] = r
        save_ledger(out, led)
        print(f"  → {status_ko(r)}")
        done.append(p.name)
    try:
        import goalless
        goalless.update_lenses(out, led, folder, lib.path_of)    # 이번에 새로 확정된 킥도 반영 (다음 실행부터 쓴다)
    except Exception:
        traceback.print_exc()
    try:
        import appmeasure                          # 앱의 측정 코드로도 잰다 (측정 불가·확인 필요는 살려 보고, 확정은 견주기만)
        appmeasure.apply(led, folder, out, lambda: save_ledger(out, led))
    except Exception:
        traceback.print_exc()
    try:
        import exclude
        n_ex = exclude.apply(led, folder, lib.path_of, pipeline.load_meta, out)
        if n_ex:
            print(f"자동 제외: {n_ex}개 킥 (측정이 안 될 것 같은 킥 — 관리자 화면에서 되돌릴 수 있음)")
    except Exception:
        traceback.print_exc()
    try:
        backfill_clips(folder, led, out)           # 판정이 다 정해진 뒤 (제외한 킥은 작게 만든다)
    except Exception:
        traceback.print_exc()
    try:
        lib.organize(folder, led, dups, should_stop=lib.paused)
    except Exception:
        traceback.print_exc()                      # 정리가 실패해도 분석 결과 저장·업로드는 계속한다
    save_ledger(out, led)
    try:
        import methods                             # 계산 방법마다의 속도 표 (methods.csv)
        methods.write(led, out)
    except Exception:
        traceback.print_exc()
    summary(led)
    return done


def backfill_clips(folder, led, out, max_seconds=240):
    """관리자 화면에서 바로 볼 짧은 영상이 없거나 판정에 맞는 길이가 아닌 킥에 만들어 준다.
    실행이 길어지지 않게 max_seconds 까지만 하고 나머지는 다음 실행에. 확정·추정처럼 먼저 볼 것, 제외 중 속도가 나온 것부터.
    한 번 해 보고 못 만든 것은 clip_tried 에 적어 되풀이하지 않는다."""
    import clip
    import library as lib

    def needs(k):
        want = clip.kind_of(k)
        return (k.get("kick") and k.get("frame") is not None
                and clip.made_kind(k.get("clip")) != want and k.get("clip_tried") != want)

    jobs = []
    for v in led["videos"].values():
        need = [k for k in v.get("kicks", []) if needs(k)]
        if need:
            jobs.append((min(("full", "short", "small").index(clip.kind_of(k)) for k in need), v, need))
        elif not v.get("kicks") and v.get("status") == "not_freekick" and "preview" not in v:
            jobs.append((3, v, []))
    jobs.sort(key=lambda j: j[0])
    t0 = time.time()
    done = 0
    for _, v, need in jobs:
        if time.time() - t0 > max_seconds or lib.paused():
            break
        p = lib.path_of(folder, v)
        if p is None and (folder / v["file"]).exists():
            p = folder / v["file"]                 # 이름이 _ 로 시작해 훑지 않는 파일
        if p is None or not p.exists():
            continue
        try:
            for k in need:
                kind = clip.kind_of(k)
                new = clip.write_clip(p, k["kick"], int(k["frame"]), out / "clips", kind)
                if new:
                    k["clip"] = new
                    k.pop("clip_tried", None)
                else:
                    k["clip_tried"] = kind         # 전에 만든 영상이 있으면 그대로 쓴다
            if not need:
                v["preview"] = clip.write_preview(p, out / "clips")
        except Exception as e:
            print(f"- {v.get('file')}: 확인용 짧은 영상 실패 ({e})")
            for k in need:
                if needs(k):
                    k["clip_tried"] = clip.kind_of(k)
            if not need:
                v["preview"] = None
        done += 1
    if done:
        print(f"확인용 짧은 영상: 영상 {done}개 만듦 (남음 {len(jobs) - done})")
        save_ledger(out, led)


def status_ko(r):
    s = r.get("status")
    if s == "not_freekick":
        return "프리킥 아님 — " + r.get("reason", "")
    if s == "error":
        return "오류 — " + r.get("reason", "")
    parts = []
    for k in r.get("kicks", []):
        if "fit" in k:
            parts.append(f"킥{k['kick']} {k['fit']['speed_kmh']:.0f} km/h [{GRADE_KO.get(k['status'], k['status'])}]")
        else:
            parts.append(f"킥{k.get('kick')} [{GRADE_KO.get(k.get('status'), k.get('status'))}] {'; '.join(k.get('reasons', []))}")
    return ", ".join(parts) or s


GRADE_KO = {"A": "확정", "B": "추정", "review": "확인 필요", "not_measurable": "측정 불가", "manual": "수동 확정", "auto_excluded": "자동 제외"}


def summary(led):
    n = {"A": 0, "B": 0, "review": 0, "other": 0}
    for v in led["videos"].values():
        for k in v.get("kicks", []):
            n[k.get("status") if k.get("status") in n else "other"] += 1
    print(f"\n원장: 확정 {n['A']} · 추정 {n['B']} · 확인 필요 {n['review']} · 기타 {n['other']}")
    if n["review"]:
        print("확인 필요한 킥은 --review 로 확인 페이지를 여세요.")


def main():
    ap = argparse.ArgumentParser(description="프리킥 레퍼런스 자동 작업")
    ap.add_argument("folder")
    ap.add_argument("--all", action="store_true", help="이미 처리한 영상도 다시")
    ap.add_argument("--only", nargs="*", help="이 파일들만")
    ap.add_argument("--review", action="store_true", help="확인 페이지 열기")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--upload", action="store_true", help="확정·추정 레퍼런스를 앱 DB 로 업로드")
    ap.add_argument("--api", default="https://shooting-like.vercel.app")
    ap.add_argument("--include-b", action="store_true", help="업로드에 추정(B)도 포함")
    ap.add_argument("--dry-run", action="store_true", help="업로드 내용만 보여 주고 올리지 않음")
    ap.add_argument("--cloud", action="store_true",
                    help="관리자 화면과 동기화: 수정 요청 반영 → 새 영상 처리 → 결과 올리기 (자동 실행용)")
    ap.add_argument("--collect", action="store_true",
                    help="유튜브에서 속도를 아는 킥 영상을 찾아 받아 이 폴더에 넣기 (자동 실행용, collect.py)")
    ap.add_argument("--queries", type=int, help="--collect: 한 번에 쓸 검색어 수 (기본 4)")
    ap.add_argument("--max-downloads", type=int, help="--collect: 하루에 받을 최대 영상 수 (기본 12)")
    a = ap.parse_args()
    import library
    folder = library.resolve(Path(a.folder).expanduser())
    if a.collect:
        import collect
        opts = {k: v for k, v in (("queries", a.queries), ("daily_downloads", a.max_downloads)) if v}
        collect.cycle(folder, a.api, dry_run=a.dry_run, opts=opts)
    elif a.cloud:
        import cloud
        due = cloud.contact_due()          # cycle 이 연락 시각을 새로 적기 전에 본다
        cloud.cycle(folder, a.api)
        # 관리자 화면 '가상 영상 실험실' (scripts/virtual-lab) — 실패해도 레퍼런스 작업에는 영향이 없다
        sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "virtual-lab"))
        try:
            import lab
            lab.cycle(folder, a.api, due)
        except Exception as e:  # noqa: BLE001
            print(f"가상 영상 실험 실패: {type(e).__name__}: {e}")
    elif a.review:
        import review
        review.serve(folder, a.port)
    elif a.upload:
        import upload
        upload.run(folder, a.api, a.include_b, a.dry_run)
    else:
        run(folder, redo=a.all, only=a.only)


if __name__ == "__main__":
    main()
