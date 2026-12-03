#!/usr/bin/env python3
"""Build and check a tailored LaTeX resume in one call. Prints only what needs attention.

    python cvcheck.py <tailored.tex> --master <master.tex> --out <Firstname_Lastname_CV_Company.pdf>
                      [--posting job-posting.md] [--name "Full Name"] [--rules cv-rules.json] [--known notes.txt]
                      [--expect "phrase you just added"] [--docx]

Exit codes: 0 built (read `fix` and `review`), 1 compile error (`errors`, `suspect_lines`, `hints`), 2 longer than
the page limit (`lines_over`: cut about that many lines, nothing else is checked yet), 3 no LaTeX here.

- fix: must change before saving (invented numbers, changed titles/dates/organisations, lost contact details,
  placeholders, ATS problems, bullets wrapping onto a second line when the house rules want one line, margins or
  text size past the limits, an entry left with one bullet, house-rule breaches).
- review: change each, or say in changes.md why it stays (free lines at the bottom, word-for-word bullets,
  bullets with no source, new terms, master keywords left out, dropped entries).

It also writes <out>.changes.md beside the PDF: a changes.md with the Reworded list filled in and <...> slots to
complete, and (with --docx and a docx_script in the rules) the Word version made by the user's own script.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cvats import ats_check
from cvbuild import build
from cvbullets import compare
from cvfacts import fact_check, load_rules
from cvlib import emit, fold, parse_resume, pdf_fonts, pdf_text, run


def master_pdf_fonts(master: Path) -> set[str]:
    for pdf in [master.with_suffix(".pdf"), *master.parent.glob("*.pdf")]:
        if pdf.exists():
            return {re.sub(r"^[A-Z]{6}\+", "", f["name"]) for f in pdf_fonts(pdf)}
    return set()


def changes_skeleton(path: Path, title: str, page_line: str, bullets: dict) -> None:
    rew = []
    for r in bullets["bullets"]:
        if r["kind"] == "reworded":
            rew.append(f"- {r['from']} → {r['bullet']}")
        elif r["kind"] == "merged":
            rew.append(f"- {r['from'][0]} + {r['from'][1]} → {r['bullet']}")
    text = f"""# Tailoring notes: {title}

## Angle
<the three to five things this posting judges on, in its own words>

## What changed
- Order: <entries moved up or down, and why>
- Experience: <entries kept, bullets cut or added, entries dropped and why>
- Skills: <what comes first>
- {page_line}

## Reworded
{chr(10).join(rew) or "- (none)"}

## Requirements covered
- <requirement>: <where it shows on the CV>

## ATS keywords
- Covered: <posting skills the page shows>
- Gaps: <posting skills the user doesn't have>

## Gaps
- <requirement>: not on the CV. One way to address it: <cover letter line, interview example>.
"""
    path.write_text(text, encoding="utf-8")


def master_free_lines(master: Path) -> int | None:
    """Free lines at the bottom of the master's own PDF (the user's choice of layout), if there is one."""
    from cvlib import line_pitch, pdf_layout, geometry, split_document
    for pdf in [master.with_suffix(".pdf"), *sorted(master.parent.glob("*.pdf"))]:
        if pdf.exists():
            lay = pdf_layout(pdf)
            if not lay:
                return None
            page1 = [l for l in lay.lines if l.page == 1]
            if not page1:
                return None
            pre, _ = split_document(master.read_text(encoding="utf-8", errors="replace"))
            bottom = geometry(pre).get("bottom", 36.135) * 72 / 72.27
            return max(0, int(((lay.height - bottom) - max(l.y1 for l in page1)) // line_pitch(lay.lines)))
    return None


def check(tex: Path, master: Path, out: Path, posting: Path | None, name: str | None, rules: dict, known: list[Path], expect: list[str], docx: bool) -> tuple[int, dict]:
    tex, master, out = tex.resolve(), master.resolve(), out.resolve()
    code, built = build(tex, out)
    if code in (1, 3):
        return code, built
    fix: list[str] = []
    review: list[str] = []
    max_pages = int(rules.get("max_pages", 1))
    if built.get("pages", 1) > max_pages:
        return 2, {"pdf": built.get("pdf"), "pages": built["pages"], "lines_over": built.get("lines_over"), "spill": built.get("spill"), "image": built.get("image")}
    # Page measurements
    min_margin = float(rules.get("min_margin_in", 0.4))
    m = built.get("margins_in") or {}
    if m and min(m.values()) < min_margin - 0.01:
        fix.append(f"Margins below {min_margin} inch ({m}). Undo the last squeeze.")
    if built.get("smallest_text_height_pt") and built["smallest_text_height_pt"] < float(rules.get("min_text_pt", 9)) - 0.3:
        fix.append(f"Text smaller than {rules.get('min_text_pt', 9)}pt ({built['smallest_text_height_pt']}pt). Undo the last squeeze.")
    for o in built.get("overfull_lines", []):
        fix.append(f"Line past the margin (tex line {o['tex_line']}, {o['too_wide_pt']}pt too wide): shorten it.")
    if rules.get("one_line_bullets", False):
        for w in built.get("wrapped_bullets", []):
            fix.append(f"Bullet on two lines ({w['words_on_second_line']} words on the second): '{w['bullet'][:70]}...' Shorten it to one line, keeping every fact.")
    else:
        for w in built.get("wrapped_bullets", []):
            if w["words_on_second_line"] <= 2:
                review.append(f"Orphan words on a second line ({w['second_line']}): tighten '{w['bullet'][:60]}...'.")
    free = built.get("free_lines", 0)
    base = master_free_lines(master)
    if free >= max(2, (base or 0) + 1):
        review.append(f"{free} empty lines at the bottom: add about that many from the master (tailoring.md, 'Filling the page'), or say why in changes.md.")
    mfonts = master_pdf_fonts(master)
    tfonts = {re.sub(r"^[A-Z]{6}\+", "", f["name"]) for f in built.get("fonts", [])}
    if mfonts and tfonts and not (tfonts & mfonts):
        review.append(f"Fonts differ from the master PDF ({sorted(tfonts)} vs {sorted(mfonts)}): line breaks may differ from Overleaf.")
    # Facts
    facts = fact_check(tex, master, known, posting, rules)
    for n in facts["new_numbers"]:
        (review if n.endswith("(from posting)") else fix).append(f"New number not in the master: {n}. Remove it unless it is the same number reworded.")
    for e in facts["changed_entries"]:
        fix.append(f"Entry changed (organisations, titles, places and dates never change): {e['entry']} {e['differs_from_master']}")
    for c in facts["lost_contacts"]:
        fix.append(f"Contact detail of the master missing: {c}")
    for p in facts["placeholders"]:
        fix.append(f"Placeholder left: {p}")
    for h in facts["house_rules"]:
        fix.append(f"House rule: {json.dumps(h, ensure_ascii=False)}")
    if facts["new_terms"]:
        review.append(f"New terms not in the master: {', '.join(facts['new_terms'])}. Keep only an honest rewording of something the master shows.")
    if facts["terms_from_posting"]:
        review.append(f"Terms taken from the posting: {', '.join(facts['terms_from_posting'])}. Fine only when they describe what the master shows.")
    # Bullets
    bl = compare(tex, master)
    if bl["unchanged_share"] > 0.5:
        review.append(f"{int(bl['unchanged_share'] * 100)}% of bullets are word for word: redo the rewrite pass (or say in changes.md why the master already fits).")
    for b in bl["no_source"]:
        review.append(f"Bullet with no clear source in the master: '{b[:80]}'. Trace every fact to the master or cut it.")
    for e in bl["lone_bullets"]:
        fix.append(f"Entry left with one bullet (the master gives it more): {e}. Add a second or drop the entry.")
    keep = [k for k in rules.get("keep_entries", [])]
    tr = parse_resume(tex)
    for k in keep:
        if not any(fold(k) in fold(e.label) for e in tr.entries):
            fix.append(f"Entry the house rules always keep is missing: {k}")
    # ATS
    ats = ats_check(Path(built["pdf"]), tex, master, posting, name)
    fix += ats["problems"]
    if ats.get("headings_not_standard"):
        review.append(f"Section titles an ATS may not recognise: {ats['headings_not_standard']}")
    kw = ats.get("keywords")
    if kw and kw["in_master_not_resume"]:
        review.append(f"Posting keywords you have (master) but this page leaves out: {', '.join(kw['in_master_not_resume'])}. Bring back the ones that matter.")
    text = fold(pdf_text(Path(built["pdf"])))
    for phrase in expect:
        if fold(phrase) not in text:
            fix.append(f"Expected text not readable in the PDF: '{phrase}'.")
    # changes.md skeleton
    title = out.stem
    page_line = "Page: filled to the bottom." if free < 2 else f"Page: {free} lines free, because <reason>."
    changes = out.with_suffix(".changes.md")
    changes_skeleton(changes, title, page_line, bl)
    res = {
        "pdf": built["pdf"],
        "image": built.get("image"),
        "pages": built.get("pages"),
        "free_lines": free,
        "fix": fix,
        "review": review,
        "keywords": kw,
        "dropped_entries": bl["dropped_entries"],
        "changes": str(changes),
    }
    if docx and rules.get("docx_script"):
        script = (master.parent / rules["docx_script"])
        if script.exists():
            tmp_tex = out.with_suffix(".tex")
            if tmp_tex != tex:
                shutil.copy2(tex, tmp_tex)
            p = run([sys.executable, str(script), str(tmp_tex), str(out.with_suffix(".docx"))], cwd=out.parent)
            res["docx"] = str(out.with_suffix(".docx")) if out.with_suffix(".docx").exists() else None
            warnings = [l for l in (p.stdout + p.stderr).splitlines() if "WARNING" in l.upper()]
            if p.returncode or warnings:
                fix.append(f"Word version: {('; '.join(warnings) or p.stderr.strip())[:300]}")
    return 0, res


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("tex", type=Path)
    ap.add_argument("--master", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--posting", type=Path)
    ap.add_argument("--name")
    ap.add_argument("--rules", type=Path)
    ap.add_argument("--known", type=Path, action="append", default=[])
    ap.add_argument("--expect", action="append", default=[])
    ap.add_argument("--docx", action="store_true", help="also make the Word version with the user's docx_script")
    a = ap.parse_args()
    code, res = check(a.tex, a.master, a.out, a.posting, a.name, load_rules(a.master, a.rules), a.known, a.expect, a.docx)
    emit(res, code)


if __name__ == "__main__":
    main()
