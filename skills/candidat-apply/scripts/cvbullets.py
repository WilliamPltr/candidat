#!/usr/bin/env python3
"""Where each tailored bullet comes from in the master.

    python cvbullets.py <tailored.tex> --master <master.tex>

For each bullet of the tailored resume: `unchanged` (word for word), `reworded` (one master bullet behind it),
`merged` (two master bullets of the same entry) or `no_source` (nothing close in the master: trace every fact or cut
it). Also: entries left with a single bullet when the master gives them more (`lone_bullets`), and the share of
bullets kept word for word (`unchanged_share`: above about half, the rewrite pass was skipped).
"""
from __future__ import annotations

import argparse
import re
import sys
from difflib import SequenceMatcher
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cvlib import STOP, Entry, emit, fold, parse_resume

EDUCATION = re.compile(r"educ|formation|academic|etudes", re.I)


def content(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9€$%+#.&/-]+", fold(text)) if w not in STOP and len(w) > 1}


def score(a: str, b: str) -> float:
    ca, cb = content(a), content(b)
    if not ca or not cb:
        return 0.0
    jacc = len(ca & cb) / len(ca | cb)
    cover = len(ca & cb) / len(ca)
    return max(jacc, 0.6 * cover + 0.4 * SequenceMatcher(None, fold(a), fold(b)).ratio())


def same_entry(e: Entry, m: Entry) -> bool:
    return e.args and m.args and fold(e.args[0]) == fold(m.args[0]) and [fold(x) for x in e.args] == [fold(x) for x in m.args]


def compare(tailored: Path, master: Path) -> dict:
    tr, mr = parse_resume(tailored), parse_resume(master)
    rows, lone = [], []
    unchanged = 0
    total = 0
    for e in tr.entries:
        homes = [m for m in mr.entries if same_entry(e, m)] or [m for m in mr.entries if m.args and e.args and fold(m.args[0]) == fold(e.args[0])]
        pool = [b for m in homes for b in m.bullets] or [b for m in mr.entries for b in m.bullets]
        educ = bool(EDUCATION.search(e.section))
        for b in e.bullets:
            total += 1
            if any(fold(b) == fold(p) for p in pool):
                unchanged += 1
                rows.append({"entry": e.args[0][:50] if e.args else "", "kind": "unchanged", "bullet": b})
                continue
            ranked = sorted(pool, key=lambda p: score(b, p), reverse=True)
            best = ranked[0] if ranked else ""
            s = score(b, best) if best else 0.0
            cb = content(b)
            if len(ranked) > 1 and cb:
                c1 = len(cb & content(ranked[0])) / len(cb)
                c2 = len(cb & (content(ranked[1]) - content(ranked[0]))) / len(cb)
                if c1 >= 0.25 and c2 >= 0.2:
                    rows.append({"entry": e.args[0][:50] if e.args else "", "kind": "merged", "bullet": b, "from": ranked[:2]})
                    continue
            kind = "reworded" if s >= 0.3 else "no_source"
            rows.append({"entry": e.args[0][:50] if e.args else "", "kind": kind, "bullet": b, "from": best, "similarity": round(s, 2)})
        master_count = max((len(m.bullets) for m in homes), default=0)
        if len(e.bullets) == 1 and master_count >= 2 and not educ:
            lone.append(e.label[:100])
    return {
        "bullets": rows,
        "unchanged_share": round(unchanged / total, 2) if total else 0,
        "no_source": [r["bullet"] for r in rows if r["kind"] == "no_source"],
        "lone_bullets": lone,
        "dropped_entries": [m.label[:100] for m in mr.entries if m.macro != "(none)" and not any(same_entry(e, m) for e in tr.entries)],
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("tailored", type=Path)
    ap.add_argument("--master", type=Path, required=True)
    a = ap.parse_args()
    emit(compare(a.tailored, a.master))


if __name__ == "__main__":
    main()
