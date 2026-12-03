#!/usr/bin/env python3
"""Dates of a posting against the user's commitments: a summer internship overlapping a signed off-cycle one is
reported before anything is tailored.

    python cvdates.py job-posting.md --master master.tex [--profile profile.json] [--today YYYY-MM-DD]

- posting_period: what the posting says of its dates ("Summer 2027", "June to August 2027", "starting September 2027
  for 6 months"), as months (YYYY-MM), with the words it was read from. None when the posting gives no year.
- commitments: roles of the master CV (outside its education section) and of the profile's experiences that start
  after today: signed roles not started yet ("Incoming ... Intern, Jan 2027 - Jul 2027").
- conflicts: the commitments the posting's period overlaps, with the months in common.

Exit code 0; 2 when a file is missing. posting.py includes the same result as `dates`.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cvlib import emit, fold, parse_resume, plain  # noqa: E402

MONTHS = {
    **{m: i + 1 for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split())},
    **{m: i + 1 for i, m in enumerate("january february march april may june july august september october november december".split())},
    "sept": 9,
    **{m: i + 1 for i, m in enumerate("janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre".split())},
    "janv": 1, "fevr": 2, "avr": 4, "juil": 7, "oct": 10, "nov": 11, "dec": 12,
}
MONTH = r"(jan(?:uary|vier|v)?|feb(?:ruary)?|fevr(?:ier)?|mar(?:ch|s)?|apr(?:il)?|avr(?:il)?|may|mai|june?|juin|july?|juil(?:let)?|aug(?:ust)?|aout|sept?(?:ember|embre)?|oct(?:ober|obre)?|nov(?:ember|embre)?|dec(?:ember|embre)?)\.?"
SEASONS = {"summer": (6, 8), "ete": (6, 8), "spring": (3, 5), "printemps": (3, 5), "fall": (9, 12), "autumn": (9, 12), "automne": (9, 12), "winter": (1, 3), "hiver": (1, 3)}
DURATION = re.compile(r"\b(\d{1,2})\s*(?:-|to|a)?\s*(?:\d{1,2}\s*)?(weeks?|semaines?|months?|mois)\b")
FUTURE_WORDS = re.compile(r"\b(incoming|upcoming|future|starting|a venir|signed)\b")


def ym(year: int, month: int) -> str:
    return f"{year:04d}-{month:02d}"


def add_months(year: int, month: int, n: int) -> tuple[int, int]:
    total = year * 12 + (month - 1) + n
    return total // 12, total % 12 + 1


def month_of(word: str) -> int | None:
    w = fold(word).rstrip(".")
    return MONTHS.get(w) or MONTHS.get(w[:4]) or MONTHS.get(w[:3])


def entry_range(text: str, today: date) -> tuple[str, str] | None:
    """'Jan 2027 - Jul 2027', 'Sep 2026 - Present', '2025' -> (start, end) as YYYY-MM."""
    t = fold(text)
    pairs = re.findall(MONTH + r"\s+(\d{4})", t)
    years = re.findall(r"\b(20\d\d|19\d\d)\b", t)
    if pairs:
        start = (int(pairs[0][1]), month_of(pairs[0][0]))
        if len(pairs) > 1:
            end = (int(pairs[-1][1]), month_of(pairs[-1][0]))
        elif re.search(r"\b(present|now|today|aujourd|current|en cours)\b", t):
            end = (today.year + 5, 12)
        else:
            end = start
        return ym(*start), ym(*end)
    if years:
        return ym(int(years[0]), 1), ym(int(years[-1]), 12)
    return None


def posting_period(text: str) -> dict | None:
    """The posting's own dates, as months. Only what it states with a year."""
    # Form questions and their options ("expected graduation date? [Spring 2027 / ...]") are not the posting's dates.
    text = re.sub(r"(?ms)^## Form questions\n.*?(?=^## |\Z)", "", text)
    lines = [ln for ln in text.splitlines() if not re.search(r"graduat|diplom|\[[^\]]*/[^\]]*\]", ln, re.I)]
    t = fold("\n".join(lines))
    year_hint = re.search(r"\b(20\d\d)\b", t)
    # "June 2027 to August 2027", "from June to August 2027", "June - August 2027".
    m = re.search(MONTH + r"\s*(\d{4})?\s*(?:-|–|to|until|through|a|au|jusqu'?en)\s*" + MONTH + r"\s*(\d{4})", t)
    if m:
        y2 = int(m.group(4))
        y1 = int(m.group(2)) if m.group(2) else y2
        s, e = (y1, month_of(m.group(1))), (y2, month_of(m.group(3)))
        if s[1] and e[1] and s <= e:
            return {"start": ym(*s), "end": ym(*e), "from": m.group(0)}
    # "from June to August" with the year in the title ("2027 Summer Internship").
    m = re.search(r"\b(?:from|de|d)\s+" + MONTH + r"\s*(?:-|–|to|until|through|a|au)\s*" + MONTH + r"\b", t)
    if m and year_hint:
        y = int(year_hint.group(1))
        s, e = (y, month_of(m.group(1))), (y, month_of(m.group(2)))
        if s[1] and e[1] and s <= e:
            return {"start": ym(*s), "end": ym(*e), "from": f"{m.group(0)} ({y})"}
    # "Summer 2027", "summer internship 2027", "été 2027", "2027 Trading and Research Summer Internship".
    m = re.search(r"\b(summer|ete|spring|printemps|fall|autumn|automne|winter|hiver)\s+(?:\w+\s+){0,2}?(20\d\d)\b", t) or re.search(r"\b(20\d\d)\s+(?:[\w&-]+\s+){0,4}?(summer|spring|fall|autumn|winter)\b", t)
    if m:
        season, year = (m.group(1), m.group(2)) if not m.group(1).isdigit() else (m.group(2), m.group(1))
        a, b = SEASONS[season]
        return {"start": ym(int(year), a), "end": ym(int(year), b), "from": m.group(0)}
    # "starting September 2027", "start date: January 2027", with a length when given.
    m = re.search(r"\b(?:start(?:ing|s)?|commenc\w*|debut\w*|from|a partir de|des)\b[^.\n]{0,30}?" + MONTH + r"\s+(\d{4})", t)
    if m:
        y, mo = int(m.group(2)), month_of(m.group(1))
        d = DURATION.search(t)
        if d:
            n = int(d.group(1))
            months = max(1, round(n / 4.3)) if fold(d.group(2)).startswith(("week", "semaine")) else n
            ey, em = add_months(y, mo, months - 1)
            return {"start": ym(y, mo), "end": ym(ey, em), "from": f"{m.group(0)} ... {d.group(0)}"}
        return {"start": ym(y, mo), "end": ym(y, mo), "from": m.group(0)}
    return None


def commitments(master: Path | None, profile: Path | None, today: date) -> list[dict]:
    """Roles that start after today: the master's (outside education) and the profile's experiences."""
    now = ym(today.year, today.month)
    out = []
    if master and master.exists():
        r = parse_resume(master)
        for e in r.entries:
            if e.macro == "(none)" or re.search(r"educat|formation|etudes|academic", fold(e.section)):
                continue
            args = [plain(a) for a in e.args]
            rng = next((entry_range(a, today) for a in reversed(args) if entry_range(a, today)), None)
            if rng and rng[0] > now:
                out.append({"what": ", ".join(a for a in args[:3] if a)[:140], "start": rng[0], "end": rng[1], "source": "master CV"})
    if profile and profile.exists():
        try:
            exps = json.loads(profile.read_text(encoding="utf-8")).get("experience") or []
        except ValueError:
            exps = []
        for e in exps:
            start = str(e.get("startDate") or "")[:7]
            if re.fullmatch(r"\d{4}-\d{2}", start) and start > now:
                end = str(e.get("endDate") or start)[:7]
                what = ", ".join(x for x in (e.get("title"), e.get("company")) if x)
                if not any(c["start"] == start and fold(str(e.get("company") or "x"))[:12] in fold(c["what"]) for c in out):
                    out.append({"what": what[:140], "start": start, "end": end, "source": "profile"})
    return out


def check(posting_text: str, master: Path | None, profile: Path | None, today: date) -> dict:
    period = posting_period(posting_text)
    commits = commitments(master, profile, today)
    conflicts = []
    if period:
        for c in commits:
            s, e = max(period["start"], c["start"]), min(period["end"], c["end"])
            if s <= e:
                conflicts.append({**c, "overlap": f"{s} to {e}"})
    return {"posting_period": period, "commitments": commits, "conflicts": conflicts}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("posting", type=Path)
    ap.add_argument("--master", type=Path)
    ap.add_argument("--profile", type=Path)
    ap.add_argument("--today", help="YYYY-MM-DD (default today)")
    a = ap.parse_args()
    if not a.posting.exists():
        emit({"error": f"no file {a.posting}"}, 2)
    today = date.fromisoformat(a.today) if a.today else date.today()
    emit(check(a.posting.read_text(encoding="utf-8", errors="replace"), a.master, a.profile, today))


if __name__ == "__main__":
    main()
