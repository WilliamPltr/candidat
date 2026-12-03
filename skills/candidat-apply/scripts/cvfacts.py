#!/usr/bin/env python3
"""Fact check of a tailored resume (or any text) against the master: nothing may appear that the master doesn't say.

    python cvfacts.py <tailored.tex|.txt> --master <master.tex> [--known extra.txt ...] [--posting job-posting.md]
                      [--rules cv-rules.json]

Reports, as JSON:
- new_numbers: numbers, amounts, percentages and ranks the master doesn't have (never allowed, unless honest
  rewording of the same number: "30%" for "30 %").
- new_terms: proper nouns, acronyms and tool names the master doesn't have; `from_posting` when the posting says
  them (the company's own words: fine in a cover letter about the company, never as the user's skill).
- changed_entries: an entry's organisation, place, title or dates differing from every master entry (titles,
  organisations, places and dates never change).
- lost_contacts: an email, phone or profile link of the master missing from the tailored version.
- placeholders: <...>, TODO, XXX, lorem.
- house_rules: breaches of the user's own rules (cv-rules.json beside the master, see references/latex.md).
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cvlib import Resume, emit, fold, parse_resume, plain, split_document

# A number, with its unit or magnitude ("30%", "2 billion", "12k"). Digits glued to letters are names, not
# numbers: a language level (B2), a quarter (Q3), a model (A320).
NUMBER = re.compile(r"(?<![A-Za-z])[€$£]?\d[\d,.\s]*(?:\d)?(?:%|\s?%|\s?(?:thousand|million|billion|trillion|milliers?|millions?|milliards?)\b|[kKmMbB]n?\b|x\b|st|nd|rd|th|h)?(?:/\d+[\w]*)?")
# Numbers written as words count too ("three deals" must not become "five deals"). "One"/"un" is too common.
NUMBER_WORDS = set("two three four five six seven eight nine ten eleven twelve fifteen twenty thirty forty fifty hundred dozen dozens hundreds thousands "
                   "deux trois quatre cinq six sept huit neuf dix onze douze quinze vingt trente quarante cinquante cent centaine centaines dizaine dizaines".split())
ACRONYM = re.compile(r"\b[A-Z][A-Z0-9&+]{1,}[a-z]?\b")
CAPWORD = re.compile(r"\b[A-ZÀ-Ö][a-zà-öø-ÿ]+(?:[A-Z][a-z]+)*\b")
COMMON_CAPS = set(
    """I A The An And Or Of In On For With To From By At As Our My Built Led Took Integrated Added Priced Analyzed Engineered
    Created Developed Designed Managed Worked Organized Launched Ran Wrote Implemented Delivered Prepared Supported Conducted
    Performed Automated Modeled Modelled Building Leading Coursework Languages Technical Competitions Leadership Distinctions
    Travel Awards Skills Education Experience Projects Activities Present Dear Sincerely Best Regards Kind Yours Hello""".split()
)
MONTHS = set("jan feb mar apr may jun jul aug sep sept oct nov dec january february march april june july august september october november december janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre".split())


def norm_number(tok: str) -> str:
    t = tok.strip().rstrip(".,;:")
    t = re.sub(r"\s+", "", t)
    t = t.replace("€", "").replace("$", "").replace("£", "")
    return t.lower()


# A number word and its digits are the same fact ("three" in a letter, "3" in the master).
WORD_DIGITS = dict(zip("two three four five six seven eight nine ten eleven twelve fifteen twenty thirty forty fifty".split(),
                       "2 3 4 5 6 7 8 9 10 11 12 15 20 30 40 50".split()))
WORD_DIGITS.update(zip("deux trois quatre cinq six sept huit neuf dix onze douze quinze vingt trente quarante cinquante".split(),
                       "2 3 4 5 6 7 8 9 10 11 12 15 20 30 40 50".split()))


def numbers(text: str) -> set[str]:
    """Numbers of the text, as written; a number word also brings its digits (so either form matches the other)."""
    out = {w for w in re.findall(r"[a-z]+", fold(text)) if w in NUMBER_WORDS}
    out |= {WORD_DIGITS[w] for w in out if w in WORD_DIGITS}
    for m in NUMBER.finditer(text):
        tok = norm_number(m.group(0))
        if re.search(r"\d", tok):
            out.add(tok)
            core = re.sub(r"[^\d.,]", "", tok).strip(".,")
            if core:
                out.add(core)
    return out


def terms(text: str) -> set[str]:
    """Proper nouns, acronyms and product names (as written)."""
    out = set(ACRONYM.findall(text))
    for sentence in re.split(r"(?<=[.!?:;])\s+|\n+", text):
        first = re.match(r"\W*([\wÀ-ÿ]+)", sentence)
        for m in CAPWORD.finditer(sentence):
            w = m.group(0)
            if first and m.start() == first.start(1):
                continue  # a sentence's first word is capitalised anyway
            if w not in COMMON_CAPS and fold(w) not in MONTHS:
                out.add(w)
    return out


def contacts(text: str) -> set[str]:
    found = set(re.findall(r"[\w.+-]+@[\w-]+\.[\w.]+", text))
    found |= {re.sub(r"\D", "", p) for p in re.findall(r"\+?\d[\d .()-]{7,}\d", text) if len(re.sub(r"\D", "", p)) >= 9}
    found |= {fold(u).rstrip("/") for u in re.findall(r"(?:linkedin\.com|github\.com)/[\w/-]+", text, re.I)}
    return found


def load_known(paths: list[Path]) -> str:
    out = []
    for p in paths or []:
        if p.exists():
            raw = p.read_text(encoding="utf-8", errors="replace")
            out.append(plain(split_document(raw)[1]) if p.suffix == ".tex" else raw)
    return "\n".join(out)


def resume_or_text(path: Path) -> tuple[Resume | None, str]:
    if path.suffix == ".tex":
        r = parse_resume(path)
        raw = path.read_text(encoding="utf-8", errors="replace")
        hrefs = " ".join(re.findall(r"\\href\{([^}]*)\}", raw))
        return r, r.text() + "\n" + hrefs
    return None, path.read_text(encoding="utf-8", errors="replace")


def check_rules(r: Resume | None, text: str, rules: dict, kind: str = "cv") -> list[dict]:
    """The user's house rules (cv-rules.json). Locked phrases with "scope": "cv" are not checked in letters."""
    out = []
    if not rules:
        return out
    if rules.get("no_long_dash") and re.search("[—–]", text):
        out.append({"rule": "no_long_dash", "where": [l.strip()[:100] for l in text.splitlines() if re.search("[—–]", l)][:5]})
    for ch in rules.get("forbidden_chars", []):
        hits = [l.strip()[:100] for l in text.splitlines() if ch in l]
        if hits:
            out.append({"rule": f"forbidden_char {ch!r}", "where": hits[:5]})
    for phrase in rules.get("forbidden_phrases", []):
        if fold(phrase) in fold(text):
            out.append({"rule": f"forbidden_phrase {phrase!r}"})
    for lock in rules.get("locked_phrases", []):
        if lock.get("scope", kind) != kind:
            continue
        if fold(lock["if"]) in fold(text) and fold(lock["must"]) not in fold(text):
            out.append({"rule": "locked_phrase", "when": lock["if"], "must_contain": lock["must"]})
    if r:
        sections = [fold(s) for s in rules.get("no_bold_in_bullets_of", [])]
        for e in r.entries:
            for b, raw in zip(e.bullets, e.raw_bullets):
                if rules.get("no_trailing_period") and b.rstrip().endswith("."):
                    out.append({"rule": "no_trailing_period", "bullet": b[:100]})
                if fold(e.section) in sections and re.search(r"\\textbf|\\bfseries", raw):
                    out.append({"rule": "no_bold_in_bullets", "section": e.section, "bullet": b[:100]})
                bold = re.search(r"\\textbf\{", raw)
                if bold and rules.get("bold_only_after_colon_or_comma", True) and bold.start() > 0:
                    before = raw[: bold.start()].rstrip()
                    if before and before[-1] not in ":,":
                        out.append({"rule": "bold_must_start_after_colon_or_comma", "bullet": b[:100]})
    return out


def fact_check(tailored: Path, master: Path, known: list[Path] | None = None, posting: Path | None = None, rules: dict | None = None) -> dict:
    tr, ttext = resume_or_text(tailored)
    mr, mtext = resume_or_text(master)
    extra = load_known(known or [])
    source = mtext + "\n" + extra
    ptext = posting.read_text(encoding="utf-8", errors="replace") if posting and posting.exists() else ""
    snums, pnums = numbers(source), numbers(ptext)
    tnums = numbers(ttext)
    # A word whose digits are known is known; digits that only stand for a word of the text are not reported twice.
    from_words = {WORD_DIGITS[w] for w in tnums if w in WORD_DIGITS}
    new_numbers = sorted(n for n in tnums if n not in snums and WORD_DIGITS.get(n) not in snums
                         and not (n in from_words and n not in numbers(re.sub(r"[A-Za-z]+", " ", ttext)))
                         and not re.fullmatch(r"(19|20)\d\d", n))
    sfold = fold(source)
    new_terms, from_posting = [], []
    for t in sorted(terms(ttext)):
        if fold(t) in sfold:
            continue
        (from_posting if fold(t) in fold(ptext) else new_terms).append(t)
    changed = []
    if tr and mr:
        master_args = [tuple(fold(a) for a in e.args) for e in mr.entries if e.macro != "(none)"]
        for e in tr.entries:
            if e.macro == "(none)":
                continue
            key = tuple(fold(a) for a in e.args)
            if key not in master_args:
                best = max(mr.entries, key=lambda m: sum(fold(a) == fold(b) for a, b in zip(m.args, e.args)), default=None)
                diff = [{"was": b, "now": a} for a, b in zip(e.args, best.args) if fold(a) != fold(b)] if best else []
                changed.append({"entry": e.label[:120], "differs_from_master": diff})
    lost = sorted(contacts(mtext) - contacts(ttext)) if tr or tailored.suffix == ".tex" else []
    placeholders = sorted(set(re.findall(r"<[^<>\n]{1,40}>|\bTODO\b|\bXXX+\b|\blorem ipsum\b|\[\.\.\.\]", ttext, re.I)))
    return {
        "new_numbers": [n for n in new_numbers if n not in pnums] + [f"{n} (from posting)" for n in new_numbers if n in pnums],
        "new_terms": new_terms,
        "terms_from_posting": from_posting,
        "changed_entries": changed,
        "lost_contacts": lost,
        "placeholders": placeholders,
        "house_rules": check_rules(tr, ttext, rules or {}, "cv" if tailored.suffix == ".tex" else "letter"),
    }


def load_rules(master: Path, explicit: Path | None = None) -> dict:
    for p in [explicit, master.parent / "cv-rules.json", master.parent.parent / "cv-rules.json"]:
        if p and p.exists():
            return json.loads(p.read_text(encoding="utf-8"))
    return {}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("tailored", type=Path)
    ap.add_argument("--master", type=Path, required=True)
    ap.add_argument("--known", type=Path, action="append", default=[], help="other sources of facts (profile notes, transcript text)")
    ap.add_argument("--posting", type=Path)
    ap.add_argument("--rules", type=Path)
    a = ap.parse_args()
    res = fact_check(a.tailored, a.master, a.known, a.posting, load_rules(a.master, a.rules))
    bad = res["new_numbers"] or res["changed_entries"] or res["lost_contacts"] or res["placeholders"]
    emit(res, 1 if bad else 0)


if __name__ == "__main__":
    main()
