#!/usr/bin/env python3
"""Lay out and check a cover letter written as plain text (greeting to sign-off, blank line between paragraphs).

    python cover_letter.py letter.txt --profile profile.json --master master.tex --company "Company" --role "Role"
                           --out Firstname_Lastname_Cover_Letter_Company.pdf [--posting job-posting.md]
                           [--rules cv-rules.json] [--combine resume.pdf] [--max-words N]

The header (name, contact line, city and date, company) comes from the Candidat profile (profile.json, the
extension's export), so the text holds only the letter itself. The date and the "Objet / Re" line follow the letter's
language (French or English, detected from the text).

Exit codes: 0 built (read `fix` and `review`), 1 compile error, 3 no LaTeX here (make the letter as .docx instead).
With --combine, also writes <resume>_and_Cover_Letter.pdf (resume first) for forms with a single upload box.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import tempfile
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cvbuild import build
from cvfacts import fact_check, load_rules, check_rules
from cvlib import emit, fold

FR_MONTHS = "janvier février mars avril mai juin juillet août septembre octobre novembre décembre".split()
EN_MONTHS = "January February March April May June July August September October November December".split()
GREETING = re.compile(r"^(dear|madame|monsieur|hello|bonjour|to the|to whom)\b")
STOCK_OPENINGS = re.compile(
    r"^(dear [^\n]*\n+)?\s*(i am writing to|i'm writing to|i am excited|i'm excited|i am thrilled|i am applying|i'm applying|"
    r"i would like to apply|please accept|it is with great|je me permets|par la presente|actuellement (etudiant|en)|"
    r"je suis ravi|c'est avec (un grand )?(plaisir|enthousiasme)|je vous ecris|je souhaite postuler|je souhaiterais postuler)",
    re.I,
)
FR_WORDS = set("je vous votre nous le la les des une est pour dans avec sur mon ma mes cette chez".split())


def tex_escape(s: str) -> str:
    rep = {"\\": r"\textbackslash{}", "&": r"\&", "%": r"\%", "$": r"\$", "#": r"\#", "_": r"\_", "{": r"\{", "}": r"\}", "~": r"\textasciitilde{}", "^": r"\textasciicircum{}"}
    return "".join(rep.get(c, c) for c in s)


def language(text: str) -> str:
    ws = re.findall(r"[a-zà-ÿ]+", text.lower())
    return "fr" if ws and sum(w in FR_WORDS for w in ws) / len(ws) > 0.06 else "en"


def get(p: dict, *path, default=""):
    for k in path:
        if not isinstance(p, dict):
            return default
        p = p.get(k)
    return p if p not in (None, "") else default


def header_lines(profile: dict) -> tuple[str, list[str], str]:
    ident = profile.get("identity", {})
    name = get(profile, "identity", "fullName") or " ".join(x for x in [ident.get("firstName"), ident.get("lastName")] if x)
    phone = get(profile, "identity", "phone")
    code = get(profile, "identity", "phoneCountryCode")
    if phone and code and not phone.startswith("+"):
        digits = re.sub(r"\D", "", phone).lstrip("0")
        if code == "+33" and len(digits) == 9:
            digits = digits[0] + " " + " ".join(digits[i : i + 2] for i in range(1, 9, 2))
        phone = f"{code} {digits}"
    city = get(profile, "address", "city")
    country = get(profile, "address", "country")
    linkedin = re.sub(r"^https?://(www\.)?", "", get(profile, "links", "linkedin")).rstrip("/")
    contact = [x for x in [phone, ", ".join(x for x in [city, country] if x), get(profile, "identity", "email"), linkedin] if x]
    return name, contact, city


def master_header(master: Path) -> tuple[str, list[str], str] | None:
    """Name and contact line as the master CV shows them, so the letter and the CV agree."""
    if master.suffix != ".tex":
        return None
    from cvlib import parse_resume

    r = parse_resume(master)
    lines = r.loose_lines[:4]
    contact_line = next((l for l in lines if "@" in l), None)
    if not contact_line:
        return None
    name = next((l for l in lines if l != contact_line and len(l.split()) <= 5), "")
    parts = [p.strip() for p in contact_line.split("|") if p.strip()]
    place = next((p for p in parts if re.fullmatch(r"[A-ZÀ-Ö][\w' -]+, [A-ZÀ-Ö][\w' -]+", p)), "")
    return name, parts, place.split(",")[0] if place else ""


def letter_tex(body: str, profile: dict, company: str, role: str, lang: str, today: date, header=None) -> str:
    name, contact, city = header or header_lines(profile)
    if lang == "fr":
        when = f"{city + ', le ' if city else ''}{today.day if today.day > 1 else '1er'} {FR_MONTHS[today.month - 1]} {today.year}"
        subject = f"Objet : candidature au poste de {role}"
    else:
        when = f"{city + ', ' if city else ''}{EN_MONTHS[today.month - 1]} {today.day}, {today.year}"
        subject = f"Re: {role}"
    paras = [p.strip() for p in re.split(r"\n\s*\n", body.strip()) if p.strip()]

    def para(p: str) -> str:
        lines = [l.strip() for l in p.splitlines() if l.strip()]
        # Short lines (sign-off and name, an address) keep their breaks; prose lines are joined.
        if len(lines) > 1 and all(len(l) < 60 for l in lines):
            return "\\\\\n".join(tex_escape(l) for l in lines)
        return tex_escape(" ".join(lines))

    tex_paras = "\n\n".join(para(p) for p in paras)
    return rf"""% !TEX program = xelatex
\documentclass[11pt]{{article}}
\usepackage{{iftex}}
\ifPDFTeX
  \usepackage[T1]{{fontenc}}\usepackage[utf8]{{inputenc}}\usepackage{{tgtermes}}
  \input{{glyphtounicode}}\pdfgentounicode=1
\else
  \usepackage{{fontspec}}
  \IfFontExistsTF{{Times New Roman}}{{\setmainfont{{Times New Roman}}[Ligatures=NoCommon]}}
    {{\IfFontExistsTF{{TeX Gyre Termes}}{{\setmainfont{{TeX Gyre Termes}}[Ligatures=NoCommon]}}{{}}}}
\fi
\usepackage[a4paper,left=1in,right=1in,top=0.9in,bottom=0.9in]{{geometry}}
\usepackage[hidelinks]{{hyperref}}
\pagestyle{{empty}}
\setlength{{\parindent}}{{0pt}}
\setlength{{\parskip}}{{9pt}}
\raggedright
\begin{{document}}
{{\fontsize{{17pt}}{{20pt}}\selectfont {tex_escape(name)}\par}}
\vspace{{2pt}}
{tex_escape(" | ".join(contact))}\par
\vspace{{14pt}}
{tex_escape(when)}\par
{tex_escape(company)}\par
\vspace{{4pt}}
\textbf{{{tex_escape(subject)}}}\par
\vspace{{6pt}}
{tex_paras}
\end{{document}}
"""


def role_words(role: str) -> list[str]:
    return [w for w in re.findall(r"[a-zà-ÿ&]+", fold(role)) if len(w) > 3 and w not in {"intern", "internship", "stage", "stagiaire", "summer", "with", "pour", "analyst"}]


def check_text(text: str, company: str, role: str, max_words: int, lang: str) -> tuple[list[str], list[str]]:
    fix, review = [], []
    body_words = len(re.findall(r"\w+", text))
    min_words = 150 if lang == "en" else 180
    if body_words > max_words:
        fix.append(f"{body_words} words: cut to {max_words} or fewer.")
    if body_words < min_words:
        review.append(f"Only {body_words} words: a letter this short may read as generic.")
    if fold(company.split()[0]) not in fold(text):
        fix.append(f"The letter never names the company ({company}).")
    rw = role_words(role)
    if rw and not any(w in fold(text) for w in rw):
        review.append(f"The letter never names the role ({role}).")
    paras = [p for p in re.split(r"\n\s*\n", text.strip()) if p.strip()]
    # The first paragraph after the greeting (fold() joins lines, so the greeting is skipped here).
    opening = next((p for p in paras if not GREETING.match(fold(p))), "")
    if STOCK_OPENINGS.search(fold(opening)):
        fix.append("Stock opening ('I am writing to', 'Je me permets'...): open with something specific from the posting and the work that connects to it.")
    if not GREETING.match(fold(paras[0]) if paras else ""):
        review.append("No greeting line at the top (Dear ... / Madame, Monsieur,).")
    if not re.search(r"(sincerely|best regards|kind regards|yours|cordialement|salutations|respectueusement|veuillez agreer)", fold(text)):
        review.append("No sign-off at the end.")
    return fix, review


def combine(resume: Path, letter: Path) -> Path | None:
    try:
        from pypdf import PdfWriter  # type: ignore
    except Exception:
        return None
    out = resume.with_name(resume.stem.replace("_CV_", "_CV_and_Cover_Letter_").replace("_Resume_", "_Resume_and_Cover_Letter_") + ".pdf")
    if out == resume:
        out = resume.with_name(resume.stem + "_and_Cover_Letter.pdf")
    w = PdfWriter()
    for p in (resume, letter):
        w.append(str(p))
    with open(out, "wb") as f:
        w.write(f)
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("letter", type=Path)
    ap.add_argument("--profile", type=Path, required=True)
    ap.add_argument("--master", type=Path, required=True)
    ap.add_argument("--company", required=True)
    ap.add_argument("--role", required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--posting", type=Path)
    ap.add_argument("--rules", type=Path)
    ap.add_argument("--combine", type=Path)
    ap.add_argument("--max-words", type=int)
    ap.add_argument("--date", help="YYYY-MM-DD (default today)")
    a = ap.parse_args()
    text = a.letter.read_text(encoding="utf-8")
    profile = json.loads(a.profile.read_text(encoding="utf-8"))
    lang = language(text)
    max_words = a.max_words or (320 if lang == "en" else 380)
    fix, review = check_text(text, a.company, a.role, max_words, lang)
    rules = load_rules(a.master, a.rules)
    facts = fact_check(a.letter, a.master, [a.profile], a.posting, {})
    for n in facts["new_numbers"]:
        fix.append(f"Number not in the master or profile: {n}.")
    if facts["new_terms"]:
        review.append(f"Terms not in the master, profile or posting: {', '.join(facts['new_terms'])}. Remove any that claims a skill or fact the user doesn't have.")
    if facts["terms_from_posting"]:
        review.append(f"Terms from the posting: {', '.join(facts['terms_from_posting'])}. Fine for the company's work, never as the user's skill.")
    for h in check_rules(None, text, rules, "letter"):
        fix.append(f"House rule: {json.dumps(h, ensure_ascii=False)}")
    today = date.fromisoformat(a.date) if a.date else date.today()
    with tempfile.TemporaryDirectory(prefix="letter-") as tmp:
        tex = Path(tmp) / "letter.tex"
        tex.write_text(letter_tex(text, profile, a.company, a.role, lang, today, master_header(a.master)), encoding="utf-8")
        code, built = build(tex, a.out.resolve())
    if code in (1, 3):
        emit(built, code)
    if built.get("pages", 1) > 1:
        fix.append("The letter runs onto a second page: shorten it.")
    res = {"pdf": built.get("pdf"), "image": built.get("image"), "language": lang, "words": len(re.findall(r"\w+", text)), "fix": fix, "review": review}
    if a.combine and built.get("pdf"):
        both = combine(a.combine.resolve(), Path(built["pdf"]))
        res["combined"] = str(both) if both else "pypdf not installed: pip install pypdf"
    emit(res, 0)


if __name__ == "__main__":
    main()
