#!/usr/bin/env python3
"""How an applicant tracking system (ATS) reads the PDF, and which of the posting's keywords it finds.

    python cvats.py <resume.pdf> [--tex tailored.tex] [--master master.tex] [--posting job-posting.md] [--name "Full Name"]

Reports:
- problems (fix before sending): name not readable near the top, ligatures (ﬁ ﬂ) that break word search, words run
  together, a two-column page, fonts not embedded, contact details not readable as text.
- headings: section titles an ATS may not recognise (fine to keep, worth knowing).
- keywords (with --posting): `in_resume` the posting's skills this page shows; `in_master_not_resume` skills the user
  has (master) that this page leaves out: bring back the ones that matter; `not_in_master` skills the user doesn't
  have: gaps for changes.md, never resume content.
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cvlib import emit, fold, parse_resume, pdf_fonts, pdf_layout, pdf_text, plain, split_document

HEADINGS = re.compile(
    r"education|experience|employment|work|projects?|skills|activities|leadership|languages|certifications?|awards|honou?rs|"
    r"interests|publications|research|summary|profile|volunteer|competences|formation|experiences?|langues|centres d.interet|projets|activites",
    re.I,
)


def load_keywords(path: Path | None = None) -> list[tuple[str, list[str]]]:
    path = path or Path(__file__).with_name("keywords.txt")
    out = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        names = [n.strip() for n in line.split("|") if n.strip()]
        out.append((names[0], names))
    return out


def has_term(text: str, folded: str, alias: str) -> bool:
    """Whole-word search; short or all-caps terms (R, AI, SQL, ABS) must match their case exactly."""
    if len(alias) <= 3 or (alias.isupper() and len(alias) <= 5):
        return re.search(rf"(?<![\w&]){re.escape(alias)}(?![\w&])", text) is not None
    return re.search(rf"(?<!\w){re.escape(fold(alias))}(?!\w)", folded) is not None


def posting_body(text: str) -> str:
    """The posting without legal boilerplate, benefits and equal-opportunity paragraphs."""
    keep = []
    for line in text.splitlines():
        l = fold(line)
        if re.search(r"equal opportunit|without regard to|discriminat|privacy notice|data protection|benefits?:|we offer|salary|compensation|cookie|reasonable accommodation|egalite des chances|handicap", l):
            continue
        keep.append(line)
    return "\n".join(keep)


def keyword_split(resume_text: str, master_text: str, posting_text: str, vocab) -> dict:
    p = posting_body(posting_text)
    pf, rf, mf = fold(p), fold(resume_text), fold(master_text)
    out = {"in_resume": [], "in_master_not_resume": [], "not_in_master": []}
    for name, aliases in vocab:
        if not any(has_term(p, pf, a) for a in aliases):
            continue
        if any(has_term(resume_text, rf, a) for a in aliases):
            out["in_resume"].append(name)
        elif any(has_term(master_text, mf, a) for a in aliases):
            out["in_master_not_resume"].append(name)
        else:
            out["not_in_master"].append(name)
    return out


def glued_words(pdf_words: list[str], source_words: set[str]) -> list[str]:
    """PDF words that are two source words stuck together ("issuancesand")."""
    found = []
    for w in pdf_words:
        lw = w.lower().strip(".,;:()")
        if len(lw) < 8 or lw in source_words or not lw.isalpha():
            continue
        for i in range(3, len(lw) - 2):
            if lw[:i] in source_words and lw[i:] in source_words:
                found.append(w)
                break
    return sorted(set(found))[:10]


def two_columns(layout) -> bool:
    """Many lines with a wide gap in the middle and real text on both sides."""
    if not layout:
        return False
    lines = [l for l in layout.lines if l.page == 1]
    mid = layout.width / 2
    split = 0
    for l in lines:
        ws = l.words
        for a, b in zip(ws, ws[1:]):
            if b[0] - a[2] > layout.width * 0.12 and a[2] < mid + 40 and b[0] > mid - 40:
                left = [w for w in ws if w[2] <= a[2]]
                right = [w for w in ws if w[0] >= b[0]]
                if len(left) >= 4 and len(right) >= 4:
                    split += 1
                break
    return len(lines) > 10 and split / len(lines) > 0.25


def ats_check(pdf: Path, tex: Path | None = None, master: Path | None = None, posting: Path | None = None, name: str | None = None) -> dict:
    text = pdf_text(pdf)
    layout = pdf_layout(pdf)
    problems = []
    first = "\n".join(text.splitlines()[:6])
    if name and fold(name) not in fold(first):
        problems.append(f"The name '{name}' is not readable as text in the first lines (an ATS may not find it).")
    lig = sorted(set(re.findall("[ﬀ-ﬆ]", text)))
    if lig:
        problems.append(f"Ligatures in the text layer ({' '.join(lig)}): words with fi/fl won't match a search. Disable ligatures.")
    if re.search(r"\(cid:\d+\)|�", text):
        problems.append("Unreadable characters in the text layer (cid codes): a font has no Unicode map.")
    if tex and tex.exists():
        src = plain(split_document(tex.read_text(encoding="utf-8", errors="replace"))[1])
        source_words = {w.lower() for w in re.findall(r"[A-Za-zÀ-ÿ]+", src)}
        glued = glued_words(re.findall(r"[A-Za-zÀ-ÿ]+", text), source_words)
        if glued:
            problems.append(f"Words run together in the text layer: {', '.join(glued)}.")
    if two_columns(layout):
        problems.append("The page reads as two columns: many ATS mix the columns' lines. One column parses reliably.")
    fonts = pdf_fonts(pdf)
    not_embedded = [f["name"] for f in fonts if not f["embedded"]]
    if not_embedded:
        problems.append(f"Fonts not embedded: {', '.join(not_embedded)}.")
    if not re.search(r"[\w.+-]+@[\w-]+\.[\w.]+", text):
        problems.append("No email address readable as text.")
    res: dict = {"problems": problems}
    if tex and tex.exists():
        r = parse_resume(tex)
        res["headings_not_standard"] = [s for s in r.sections if not HEADINGS.search(fold(s))]
    if posting and posting.exists():
        mtext = parse_resume(master).text() if master and master.suffix == ".tex" else (master.read_text() if master else "")
        res["keywords"] = keyword_split(text, mtext, posting.read_text(encoding="utf-8", errors="replace"), load_keywords())
    return res


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pdf", type=Path)
    ap.add_argument("--tex", type=Path)
    ap.add_argument("--master", type=Path)
    ap.add_argument("--posting", type=Path)
    ap.add_argument("--name")
    a = ap.parse_args()
    res = ats_check(a.pdf, a.tex, a.master, a.posting, a.name)
    emit(res, 1 if res["problems"] else 0)


if __name__ == "__main__":
    main()
