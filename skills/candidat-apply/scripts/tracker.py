#!/usr/bin/env python3
"""The applications tracker: one row per application in tracker.xlsx (Excel, Numbers and Google Sheets open it).

    python tracker.py add     tracker.xlsx --company C --role R [--link URL] [--location L] [--status S]
                              [--cv FILE] [--letter FILE] [--next-step TEXT] [--deadline YYYY-MM-DD] [--note TEXT]
    python tracker.py update  tracker.xlsx --id N --set status=Submitted [--set next_step=...] [--note TEXT]
    python tracker.py find    tracker.xlsx [--company C] [--link URL] [--role R]
    python tracker.py summary tracker.xlsx
    python tracker.py today   tracker.xlsx --company C      # applications to this company today (daily cap)

Statuses: To apply, Ready to submit, Submitted, Needs you, Skipped, Interview, Offer, Rejected, Withdrawn.
Writes are locked (several subagents may log at once). Before rewriting the file, a copy goes to _old/ once a day.
Needs openpyxl (pip install openpyxl).
"""
from __future__ import annotations

import argparse
import contextlib
import hashlib
import os
import re
import shutil
import sys
import tempfile
import time
from datetime import date, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cvlib import emit, fold

COLUMNS = ["id", "date", "company", "role", "location", "link", "status", "cv", "letter", "next_step", "follow_up", "deadline", "notes", "updated"]
HEADERS = ["ID", "Date", "Company", "Role", "Location", "Link", "Status", "CV", "Cover letter", "Next step", "Follow up on", "Deadline", "Notes", "Updated"]
WIDTHS = [5, 11, 24, 34, 18, 30, 15, 26, 26, 34, 12, 11, 40, 16]
STATUSES = ["To apply", "Ready to submit", "Submitted", "Needs you", "Skipped", "Interview", "Offer", "Rejected", "Withdrawn"]
COLOURS = {"Submitted": "DDEBF7", "Ready to submit": "E2EFDA", "Needs you": "FCE4D6", "Skipped": "EDEDED", "Interview": "FFF2CC", "Offer": "C6EFCE", "Rejected": "F4CCCC", "Withdrawn": "EDEDED"}
FOLLOW_UP_DAYS = 10


@contextlib.contextmanager
def locked(path: Path):
    # hashlib, not hash(): str hashes change from one Python process to the next.
    key = hashlib.sha1(str(path.resolve()).encode()).hexdigest()[:16]
    lock = Path(tempfile.gettempdir()) / f"candidat-tracker-{key}.lock"
    with open(lock, "w") as f:
        try:
            import fcntl

            for _ in range(300):
                try:
                    fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except BlockingIOError:
                    time.sleep(0.1)
            yield
        except ImportError:  # Windows: no fcntl, rare enough to go unlocked
            yield


def openpyxl():
    try:
        import openpyxl as ox  # type: ignore

        return ox
    except ImportError:
        emit({"error": "openpyxl is missing: pip install openpyxl"}, 3)


def create(path: Path):
    ox = openpyxl()
    from openpyxl.styles import Font, PatternFill  # type: ignore
    from openpyxl.worksheet.datavalidation import DataValidation  # type: ignore
    from openpyxl.formatting.rule import FormulaRule  # type: ignore

    wb = ox.Workbook()
    ws = wb.active
    ws.title = "Applications"
    ws.append(HEADERS)
    for i, w in enumerate(WIDTHS, 1):
        ws.column_dimensions[ox.utils.get_column_letter(i)].width = w
        ws.cell(1, i).font = Font(bold=True)
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{ox.utils.get_column_letter(len(COLUMNS))}1"
    dv = DataValidation(type="list", formula1='"' + ",".join(STATUSES) + '"', allow_blank=True)
    ws.add_data_validation(dv)
    dv.add("G2:G2000")
    for status, colour in COLOURS.items():
        ws.conditional_formatting.add("A2:N2000", FormulaRule(formula=[f'$G2="{status}"'], fill=PatternFill("solid", fgColor=colour)))
    wb.save(path)


def load(path: Path):
    ox = openpyxl()
    if not path.exists():
        create(path)
    wb = ox.load_workbook(path)
    return wb, wb.active


def rows(ws) -> list[dict]:
    out = []
    for r in ws.iter_rows(min_row=2, values_only=True):
        if r and r[0] is not None:
            out.append({k: (v if v is not None else "") for k, v in zip(COLUMNS, r)})
    return out


def save(wb, path: Path) -> None:
    old = path.parent / "_old"
    stamp = date.today().isoformat()
    if path.exists() and not any(old.glob(f"{path.stem}_{stamp}*")):
        old.mkdir(exist_ok=True)
        shutil.copy2(path, old / f"{path.stem}_{stamp}{path.suffix}")
    tmp = path.with_suffix(".tmp.xlsx")
    wb.save(tmp)
    os.replace(tmp, path)


def job_id(link: str) -> str:
    uuid = re.search(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", link or "", re.I)
    if uuid:
        return uuid.group(0).lower()
    ids = re.findall(r"(?:/jobs?/|job_?id=|gh_jid=|/j/|requisitions?/|/postings?/|_)([A-Za-z]*-?\d[\w-]{3,})", link or "", re.I)
    return ids[-1].lower() if ids else ""


def same(a: dict, company: str, role: str, link: str) -> bool:
    if link and a["link"] and (a["link"] == link or (job_id(link) and job_id(link) == job_id(a["link"]))):
        return True
    return fold(str(a["company"])) == fold(company) and fold(str(a["role"])) == fold(role)


def cmd_add(a) -> None:
    with locked(a.tracker):
        wb, ws = load(a.tracker)
        existing = rows(ws)
        dup = [r for r in existing if same(r, a.company, a.role, a.link or "")]
        if dup and not a.again:
            emit({"added": False, "duplicate_of": dup[0]["id"], "row": dup[0]}, 0)
        new_id = max((int(r["id"]) for r in existing), default=0) + 1
        status = a.status or "To apply"
        follow = ""
        if status == "Submitted":
            follow = date.fromordinal(date.today().toordinal() + FOLLOW_UP_DAYS).isoformat()
        ws.append([new_id, date.today().isoformat(), a.company, a.role, a.location or "", a.link or "", status, a.cv or "", a.letter or "", a.next_step or "", follow, a.deadline or "", a.note or "", datetime.now().strftime("%Y-%m-%d %H:%M")])
        if a.link:
            ws.cell(ws.max_row, 6).hyperlink = a.link
        save(wb, a.tracker)
    emit({"added": True, "id": new_id})


def cmd_update(a) -> None:
    with locked(a.tracker):
        wb, ws = load(a.tracker)
        for row in ws.iter_rows(min_row=2):
            if row[0].value == a.id:
                for kv in a.set or []:
                    k, _, v = kv.partition("=")
                    if k not in COLUMNS or k in ("id", "notes"):
                        emit({"error": f"unknown or protected column {k} (notes: use --note, which appends)"}, 2)
                    if k == "status" and v not in STATUSES:
                        emit({"error": f"status must be one of {STATUSES}"}, 2)
                    row[COLUMNS.index(k)].value = v
                    if k == "status" and v == "Submitted" and not row[COLUMNS.index("follow_up")].value:
                        row[COLUMNS.index("follow_up")].value = date.fromordinal(date.today().toordinal() + FOLLOW_UP_DAYS).isoformat()
                if a.note:
                    cell = row[COLUMNS.index("notes")]
                    cell.value = (f"{cell.value}\n" if cell.value else "") + f"{date.today().isoformat()}: {a.note}"
                row[COLUMNS.index("updated")].value = datetime.now().strftime("%Y-%m-%d %H:%M")
                save(wb, a.tracker)
                emit({"updated": True, "id": a.id})
    emit({"error": f"no row with id {a.id}"}, 2)


def cmd_find(a) -> None:
    if not a.tracker.exists():
        emit({"rows": []})
    _, ws = load(a.tracker)
    out = []
    for r in rows(ws):
        if a.link and same(r, "\0", "\0", a.link):
            out.append(r)
        elif a.company and fold(a.company) in fold(str(r["company"])) and (not a.role or fold(a.role) == fold(str(r["role"]))):
            out.append(r)
    emit({"rows": out})


def cmd_summary(a) -> None:
    if not a.tracker.exists():
        emit({"total": 0})
    _, ws = load(a.tracker)
    rs = rows(ws)
    today = date.today().isoformat()
    week_ago = date.fromordinal(date.today().toordinal() - 6).isoformat()
    emit({
        "total": len(rs),
        "by_status": {s: sum(r["status"] == s for r in rs) for s in STATUSES if any(r["status"] == s for r in rs)},
        "follow_up_due": [{"id": r["id"], "company": r["company"], "role": r["role"]} for r in rs if r["status"] == "Submitted" and r["follow_up"] and str(r["follow_up"]) <= today],
        "needs_you": [{"id": r["id"], "company": r["company"], "next_step": r["next_step"]} for r in rs if r["status"] == "Needs you"],
        "last_7_days": {s: n for s in STATUSES if (n := sum(r["status"] == s and str(r["date"]) >= week_ago for r in rs))},
    })


def cmd_today(a) -> None:
    if not a.tracker.exists():
        emit({"count": 0})
    _, ws = load(a.tracker)
    today = date.today().isoformat()
    n = sum(1 for r in rows(ws) if str(r["date"]) == today and fold(str(r["company"])) == fold(a.company) and r["status"] not in ("Skipped",))
    emit({"count": n})


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("add")
    p.add_argument("tracker", type=Path)
    p.add_argument("--company", required=True)
    p.add_argument("--role", required=True)
    for f in ("link", "location", "status", "cv", "letter", "next-step", "deadline", "note"):
        p.add_argument(f"--{f}")
    p.add_argument("--again", action="store_true", help="add even when the same role is already there")
    p = sub.add_parser("update")
    p.add_argument("tracker", type=Path)
    p.add_argument("--id", type=int, required=True)
    p.add_argument("--set", action="append")
    p.add_argument("--note")
    p = sub.add_parser("find")
    p.add_argument("tracker", type=Path)
    p.add_argument("--company")
    p.add_argument("--role")
    p.add_argument("--link")
    p = sub.add_parser("summary")
    p.add_argument("tracker", type=Path)
    p = sub.add_parser("today")
    p.add_argument("tracker", type=Path)
    p.add_argument("--company", required=True)
    a = ap.parse_args()
    if a.cmd == "add" and a.status and a.status not in STATUSES:
        emit({"error": f"status must be one of {STATUSES}"}, 2)
    {"add": cmd_add, "update": cmd_update, "find": cmd_find, "summary": cmd_summary, "today": cmd_today}[a.cmd](a)


if __name__ == "__main__":
    main()
