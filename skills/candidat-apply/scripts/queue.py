#!/usr/bin/env python3
"""The queue of postings to apply to: jobs.txt, one link per line, a note after "#", finished links below "# done".

    python queue.py add  jobs.txt <link> [<link> ...]            # appends new links (skips ones already there)
    python queue.py pick jobs.txt --n N [--tracker tracker.xlsx] # the next N links to apply to
    python queue.py done jobs.txt <link> [--reason TEXT]         # moves a link below "# done"
    python queue.py list jobs.txt

pick goes down the queue in order and:
- moves below "# done" a link already in the tracker (same link or job id), marked "(already in tracker)";
- holds a third posting of one company in a day (two per company per day, so recruiters don't see a flood), counting
  today's tracker rows;
- never picks LinkedIn links (marked "(LinkedIn: find the company's own link)").
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cvlib import emit, fold
from tracker import job_id

DONE = "# done"


def company_of(link: str) -> str:
    pats = [
        r"greenhouse\.io/(?:embed/job_app\?for=)?([\w-]+)/", r"lever\.co/([\w.-]+)/", r"ashbyhq\.com/([^/?#]+)/",
        r"https://([\w-]+)\.wd\d+\.myworkdayjobs", r"workable\.com/([^/]+)/", r"smartrecruiters\.com/([^/]+)/",
        r"https://([\w-]+)\.(?:icims|taleo|tal|avature|recruitee|teamtailor)\.", r"https?://(?:careers?\.|jobs?\.|www\.)?([\w-]+)\.",
    ]
    for p in pats:
        m = re.search(p, link, re.I)
        if m:
            return fold(re.sub(r"[-_]?\d+$", "", m.group(1)).replace("-", " "))
    return ""


def read(path: Path) -> tuple[list[str], list[str]]:
    if not path.exists():
        return [], []
    lines = path.read_text(encoding="utf-8").splitlines()
    if DONE in [l.strip().lower() for l in lines]:
        i = [l.strip().lower() for l in lines].index(DONE)
        return lines[:i], lines[i + 1 :]
    return lines, []


def write(path: Path, todo: list[str], done: list[str]) -> None:
    text = "\n".join(todo).rstrip() + "\n\n" + DONE + "\n" + "\n".join(done).strip() + "\n"
    path.write_text(text.lstrip("\n"), encoding="utf-8")


def link_of(line: str) -> str:
    m = re.search(r"https?://\S+", line)
    return m.group(0).rstrip(").,") if m else ""


def tracker_rows(tracker: Path | None) -> list[dict]:
    if not tracker or not tracker.exists():
        return []
    try:
        import openpyxl  # type: ignore

        ws = openpyxl.load_workbook(tracker, read_only=True).active
        heads = [c.value for c in next(ws.iter_rows(max_row=1))]
        out = []
        for r in ws.iter_rows(min_row=2, values_only=True):
            if r and r[0] is not None:
                out.append({str(h).lower(): v for h, v in zip(heads, r)})
        return out
    except Exception:  # noqa: BLE001
        return []


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("add"); p.add_argument("jobs", type=Path); p.add_argument("links", nargs="+")
    p = sub.add_parser("pick"); p.add_argument("jobs", type=Path); p.add_argument("--n", type=int, required=True); p.add_argument("--tracker", type=Path)
    p = sub.add_parser("done"); p.add_argument("jobs", type=Path); p.add_argument("link"); p.add_argument("--reason", default="")
    p = sub.add_parser("list"); p.add_argument("jobs", type=Path)
    a = ap.parse_args()
    todo, done = read(a.jobs)

    if a.cmd == "add":
        known = {link_of(l) for l in todo + done if link_of(l)} | {job_id(link_of(l)) for l in todo + done if job_id(link_of(l))}
        added = []
        for link in a.links:
            if link in known or (job_id(link) and job_id(link) in known):
                continue
            todo.append(link)
            added.append(link)
        write(a.jobs, todo, done)
        emit({"added": added, "queued": sum(bool(link_of(l)) for l in todo)})

    if a.cmd == "list":
        emit({"queued": [l for l in todo if link_of(l)], "done": len([l for l in done if link_of(l)])})

    if a.cmd == "done":
        keep = [l for l in todo if link_of(l) != a.link]
        line = next((l for l in todo if link_of(l) == a.link), a.link)
        done.append(f"{line.split('#')[0].strip()}  # {date.today().isoformat()} {a.reason}".rstrip())
        write(a.jobs, keep, done)
        emit({"moved": a.link})

    if a.cmd == "pick":
        rows = tracker_rows(a.tracker)
        tracked = {str(r.get("link") or "") for r in rows} | {job_id(str(r.get("link") or "")) for r in rows if job_id(str(r.get("link") or ""))}
        today = date.today().isoformat()
        per_company: dict[str, int] = {}
        for r in rows:
            if str(r.get("date")) == today and r.get("status") != "Skipped":
                c = fold(str(r.get("company") or ""))
                per_company[c] = per_company.get(c, 0) + 1
        picks, held, moved, keep = [], [], [], []
        for line in todo:
            link = link_of(line)
            if not link:
                keep.append(line)
                continue
            if "linkedin.com" in link:
                held.append({"link": link, "why": "LinkedIn: find the company's own link"})
                keep.append(line)
                continue
            if link in tracked or (job_id(link) and job_id(link) in tracked):
                moved.append(link)
                done.append(f"{line.split('#')[0].strip()}  # {today} already in tracker")
                continue
            keep.append(line)
            if len(picks) >= a.n:
                continue
            c = company_of(link)
            # A row in the tracker counts under its real name; the link's slug is close enough for most systems.
            count = per_company.get(c, 0) + sum(1 for k, v in per_company.items() if c and k != c and (c in k or k in c)) + sum(1 for p in picks if p["company"] == c)
            if c and count >= 2:
                held.append({"link": link, "why": f"third posting from {c} today"})
                continue
            picks.append({"link": link, "company": c, "note": line.split("#", 1)[1].strip() if "#" in line else ""})
        write(a.jobs, keep, done)
        emit({"picks": picks, "held": held, "moved_below_done": moved, "left_in_queue": sum(bool(link_of(l)) for l in keep) - len(picks)})


if __name__ == "__main__":
    main()
