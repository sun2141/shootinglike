"""Read-only window survey. JSON lines use ordinal indices, no file names or video."""
import json
import sys
import unicodedata
from collections import Counter
from pathlib import Path

import cv2
import numpy as np
import detect
import field_lines
import library
from refauto import fingerprint


def consistent(focals):
    return (len(focals) >= 3 and all(np.isfinite(f) and f > 0 for f in focals)
            and max(focals) <= 1.02 * min(focals))


def scan(path, kick):
    cap = cv2.VideoCapture(str(path))
    try:
        fps = cap.get(cv2.CAP_PROP_FPS) or 30
        anchor = kick['frame']
        frames = {max(0, anchor+round(t*fps)) for t in (-1.2,-.8,-.4,-.2,0,.2,.4,.8,1.2)}
        first = min(frames)
        cap.set(cv2.CAP_PROP_POS_FRAMES, first)
        observations = []
        for i in range(first,max(frames)+1):
            if not cap.grab():
                break
            if i not in frames:
                continue
            ok, raw = cap.retrieve()
            if not ok:
                continue
            height = round(raw.shape[0]*640/raw.shape[1])
            image = cv2.resize(raw,(640,height),interpolation=cv2.INTER_AREA)
            gray = cv2.cvtColor(image[:int(.55*height)],cv2.COLOR_BGR2GRAY).astype(np.float32)
            goal = detect.goal(image)
            corners = goal['corners'] if goal and all(goal['bottom_ok']) else None
            lines = field_lines.separate(image,corners)
            observations.append((i,gray,corners,lines,image if corners and lines else None))
    finally:
        cap.release()
    if not observations:
        return dict(n=0,state='decode')
    ref = next((o[1] for o in observations if o[0] == anchor), None)
    if ref is None:
        return dict(n=len(observations),state='decode')
    best = (0,0)
    fits = []
    stable = 0
    for i,gray,g,lines,image in observations:
        stage = 1 if lines else 0
        score = sum(map(len,lines)) if lines else 0
        if g and lines:
            stage = 2
            delta,response = cv2.phaseCorrelate(ref,gray)
            if np.linalg.norm(delta)<=4 and response>.35:
                stage = 3
                stable += 1
                result = field_lines.solve(image,g,None,lines)
                if result:
                    c,err,diag = result
                    if max(err)<.2 and max(diag['goal_px'])<=4:
                        fits.append((score,i-anchor,c.f))
        best = max(best,(stage,score))
    row = dict(n=len(observations),stable=stable,passed=len(fits),
               state=['no_pair','no_goal','no_stable_pair','geometry_failed'][best[0]])
    if fits:
        row['state'] = 'review' if consistent([f for _,_,f in fits]) else 'unconfirmed'
        row['offset'] = max(fits)[1]
        row['f'] = [round(float(f),2) for _,_,f in fits]
    return row


def main(root):
    counts = Counter()
    n = total = 0
    for v in json.loads((root/'_refauto/ledger.json').read_text())['videos'].values():
        kicks = [k for k in v.get('kicks',[]) if k['status']=='auto_excluded']
        if not kicks:
            continue
        path = library.path_of(root,v)
        valid = path and fingerprint(path)==v.get('fingerprint')
        for k in kicks:
            n += 1
            row = scan(path,k) if valid else dict(n=0,state='file')
            total += row['n']
            counts[row['state']] += 1
            print(json.dumps(dict(index=n,**row)),flush=True)
    print(json.dumps(dict(counts=counts,frames=total)))


def controls(root):
    """Compare automatic and supplied goal corners, with and without ball scale."""
    videos = json.loads((root/'_refauto/ledger.json').read_text())['videos'].values()
    for v in videos:
        name = unicodedata.normalize('NFC',v['file'])
        if name not in {f'연습A_킥{i}.mp4' for i in (4,5,6)}:
            continue
        path = library.path_of(root,v)
        if not path or fingerprint(path) != v['fingerprint']:
            raise ValueError("Reference file mismatch")
        print(name[-5],scan(path,dict(frame=0)))
        cap = cv2.VideoCapture(str(path))
        try:
            ok,image = cap.read()
        finally:
            cap.release()
        if not ok:
            raise ValueError("Reference decode failed")
        meta = v['meta']['kick']
        found = detect.goal(image)
        for source,g in [('auto',found and found['corners']),('preset',meta['goal'])]:
            lines = field_lines.separate(image,g) if g else None
            for ball in [None,meta['ball']]:
                r = field_lines.solve(image,g,ball,lines) if lines else None
                print(source,bool(ball),None if not r else
                      (round(r[0].f,2),r[1],max(r[2]['goal_px'])))


if __name__ == '__main__':
    cv2.setNumThreads(1)
    (controls if '--controls' in sys.argv else main)(Path(sys.argv[1]))
