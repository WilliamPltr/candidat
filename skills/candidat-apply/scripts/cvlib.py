"""Shared helpers for the resume scripts: reading LaTeX resumes, measuring PDFs, printing results.

Standard library only. PDF measurements use poppler (pdftotext, pdfinfo, pdffonts, pdftoppm) when it is
installed and fall back to pypdf for the text, with fewer checks.
"""
from __future__ import annotations

import html
import json
import re
import shutil
import subprocess
import sys
import unicodedata
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

# ---------------------------------------------------------------------------------------------- output


def emit(result: dict, code: int = 0) -> None:
    """Print a result as JSON (the skill reads it) and exit with the given code."""
    print(json.dumps(result, ensure_ascii=False, indent=1))
    sys.exit(code)


def archive(path: Path) -> Path | None:
    """Move an existing file or folder into _old/ beside it, with the date and time in its name."""
    if not path.exists():
        return None
    old = path.parent / "_old"
    old.mkdir(exist_ok=True)
    stamp = datetime.now().strftime("%Y-%m-%d_%H%M%S")
    target = old / f"{path.stem}_{stamp}{path.suffix}"
    shutil.move(str(path), str(target))
    return target


# ---------------------------------------------------------------------------------------------- text


def fold(text: str) -> str:
    """Lowercase, without accents, with single spaces: for comparing words."""
    text = unicodedata.normalize("NFKD", text)
    text = "".join(c for c in text if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", text.lower()).strip()


WORD = re.compile(r"[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ0-9+#&./'-]*[A-Za-zÀ-ÖØ-öø-ÿ0-9+#]|[A-Za-zÀ-ÖØ-öø-ÿ]")


def words(text: str) -> list[str]:
    return WORD.findall(text)


STOP = set(
    """a an and are as at be been by for from has have in into is it its of on or our that the their this to was were
    will with within your you we us not no all any each per via over under about across after before between during
    le la les un une des du de et en au aux pour par sur dans avec ou ses son sa nos notre vos votre est sont""".split()
)

# ---------------------------------------------------------------------------------------------- LaTeX


def strip_comments(tex: str) -> str:
    """Remove LaTeX comments (an unescaped % to the end of the line)."""
    return "\n".join(re.sub(r"(?<!\\)%.*$", "", line) for line in tex.splitlines())


def split_document(tex: str) -> tuple[str, str]:
    """(preamble, body) of a LaTeX document, comments removed."""
    clean = strip_comments(tex)
    m = re.search(r"\\begin\{document\}(.*?)\\end\{document\}", clean, re.S)
    if not m:
        return clean, ""
    return clean[: m.start()], m.group(1)


def read_group(text: str, i: int, open_c: str = "{", close_c: str = "}") -> tuple[str, int] | None:
    """Read a balanced {...} group starting at text[i] (after optional spaces). Returns (content, end index)."""
    j = i
    while j < len(text) and text[j] in " \t\n":
        j += 1
    if j >= len(text) or text[j] != open_c:
        return None
    depth, k = 0, j
    while k < len(text):
        c = text[k]
        if c == "\\":
            k += 2
            continue
        if c == open_c:
            depth += 1
        elif c == close_c:
            depth -= 1
            if depth == 0:
                return text[j + 1 : k], k + 1
        k += 1
    return None


def macro_arities(preamble: str) -> dict[str, int]:
    """User macros defined in the preamble with \\newcommand / \\renewcommand, and how many arguments they take."""
    found = {}
    for m in re.finditer(r"\\(?:re)?newcommand\*?\s*\{?\\([A-Za-z@]+)\}?\s*(?:\[(\d)\])?", preamble):
        found[m.group(1)] = int(m.group(2) or 0)
    return found


ACCENTS = {"'": "\u0301", "`": "\u0300", "^": "\u0302", '"': "\u0308", "~": "\u0303", "c": "\u0327"}


def plain(tex: str) -> str:
    """LaTeX fragment to plain text, as a reader (or an ATS) would see it."""
    t = tex
    t = re.sub(r"\\href\s*\{[^{}]*\}\s*\{((?:[^{}]|\{[^{}]*\})*)\}", r"\1", t)
    t = re.sub(r"\\url\s*\{([^{}]*)\}", r"\1", t)
    t = re.sub(r"\\([`'^\"~]|c)\s*\{?([A-Za-z])\}?", lambda m: unicodedata.normalize("NFC", m.group(2) + ACCENTS[m.group(1)]), t)
    for esc, val in (("\\&", "&"), ("\\%", "%"), ("\\$", "$"), ("\\#", "#"), ("\\_", "_"), ("\\{", "{"), ("\\}", "}")):
        t = t.replace(esc, val)
    t = t.replace("\\textbullet", "•").replace("\\euro", "€").replace("\\textasciitilde{}", "~")
    t = t.replace("---", "—").replace("--", "–").replace("~", " ").replace("\\\\", " ").replace("\\,", " ")
    # Formatting commands keep their argument; other commands disappear.
    for _ in range(4):
        t = re.sub(r"\\(?:textbf|textit|emph|underline|textsc|textrm|textsf|texttt|mbox|text|small|footnotesize|large|Large|bfseries|itshape)\s*\{((?:[^{}]|\{[^{}]*\})*)\}", r"\1", t)
    t = re.sub(r"\\(?:vspace|hspace)\*?\s*\{[^{}]*\}", " ", t)
    t = re.sub(r"\\fontsize\s*\{[^{}]*\}\s*\{[^{}]*\}", " ", t)
    t = re.sub(r"\\(?:rule|makebox|setlength)\s*(\[[^\]]*\])*\s*\{[^{}]*\}(\s*\{[^{}]*\})?", " ", t)
    t = re.sub(r"\\[A-Za-z@]+\*?(\[[^\]]*\])?", " ", t)
    t = t.replace("{", "").replace("}", "")
    return re.sub(r"[ \t]+", " ", t).strip()


@dataclass
class Entry:
    macro: str
    args: list[str]  # plain text of each argument
    section: str = ""
    bullets: list[str] = field(default_factory=list)  # plain text
    raw_bullets: list[str] = field(default_factory=list)  # LaTeX source of each bullet

    @property
    def label(self) -> str:
        return " | ".join(a for a in self.args if a)


@dataclass
class Resume:
    path: Path
    preamble: str
    body: str
    sections: list[str]
    entries: list[Entry]
    loose_lines: list[str]  # plain text lines outside entries and bullets (skills lines, header)

    @property
    def bullets(self) -> list[tuple[Entry | None, str]]:
        return [(e, b) for e in self.entries for b in e.bullets]

    def text(self) -> str:
        parts = [*self.sections, *self.loose_lines]
        for e in self.entries:
            parts += e.args + e.bullets
        return "\n".join(parts)


SECTION_HINT = re.compile(r"section|heading|title", re.I)


def parse_resume(path: Path) -> Resume:
    """Read a LaTeX resume: sections, entries (user macros with two or more arguments), their bullets, other lines.

    Works with most resume templates: an "entry" is any macro defined in the preamble that takes two or more
    arguments (\\cventry{Org}{Place}{Title}{Dates}, \\resumeSubheading{...}{...}{...}{...}); a "section" is a
    one-argument macro whose name says so (\\cvsection, \\section, \\resumeSection); a bullet is an \\item, or a
    one-argument macro whose name contains "item" (\\resumeItem{...}).
    """
    tex = path.read_text(encoding="utf-8", errors="replace")
    preamble, body = split_document(tex)
    arities = macro_arities(preamble)
    sections: list[str] = []
    entries: list[Entry] = []
    loose: list[str] = []
    current: Entry | None = None
    section = ""
    i = 0
    buf = ""

    def flush_loose(text: str) -> None:
        for line in re.split(r"\\par\b|\n\s*\n|\\\\", text):
            p = plain(line)
            if p and not re.fullmatch(r"[\s•|]*", p):
                loose.append(p)

    while i < len(body):
        m = re.compile(r"\\([A-Za-z@]+)\*?").match(body, i)
        if not m:
            buf += body[i]
            i += 1
            continue
        name = m.group(1)
        j = m.end()
        n = arities.get(name)
        if name in ("section", "subsection") or (n == 1 and SECTION_HINT.search(name) and "item" not in name.lower()):
            g = read_group(body, j)
            if g:
                flush_loose(buf); buf = ""
                section = plain(g[0])
                sections.append(section)
                current = None
                i = g[1]
                continue
        if n and n >= 2 and "item" not in name.lower():
            args, k = [], j
            for _ in range(n):
                g = read_group(body, k)
                if not g:
                    break
                args.append(plain(g[0]))
                k = g[1]
            if len(args) == n:
                flush_loose(buf); buf = ""
                current = Entry(name, args, section)
                entries.append(current)
                i = k
                continue
        if name == "item" or (n == 1 and "item" in name.lower()):
            if name == "item":
                k = j
                if k < len(body) and body[k] == "[":
                    k = body.index("]", k) + 1
                end = re.compile(r"\\item\b|\\end\{itemize\}|\\end\{enumerate\}|\\(?:" + "|".join(map(re.escape, [*arities, "begin"])) + r")\b").search(body, k)
                text = body[k : end.start() if end else len(body)]
                nxt = end.start() if end else len(body)
            else:
                g = read_group(body, j)
                if not g:
                    i = j
                    continue
                text, nxt = g
            flush_loose(buf); buf = ""
            if current is None:
                current = Entry("(none)", [section], section)
                entries.append(current)
            current.bullets.append(plain(text))
            current.raw_bullets.append(text.strip())
            i = nxt
            continue
        if name in ("begin", "end"):
            g = read_group(body, j)
            i = g[1] if g else j
            if name == "end" and g and g[0] in ("itemize", "enumerate"):
                pass
            continue
        buf += body[i:j]
        i = j
    flush_loose(buf)
    return Resume(path, preamble, body, sections, entries, loose)


def find_main_tex(folder: Path) -> Path | None:
    """The main .tex of an Overleaf project: the one with \\documentclass (main.tex first, then a resume-like name)."""
    if folder.is_file():
        return folder
    cands = [p for p in folder.rglob("*.tex") if "\\documentclass" in p.read_text(errors="ignore")]
    if not cands:
        return None
    cands.sort(key=lambda p: (p.name != "main.tex", not re.search(r"cv|resume|r[ée]sum[ée]", p.name, re.I), len(str(p))))
    return cands[0]


def geometry(preamble: str) -> dict[str, float]:
    """Margins in points from the geometry package options (left/right/top/bottom/margin)."""
    unit = {"in": 72.27, "cm": 28.4528, "mm": 2.84528, "pt": 1.0, "bp": 1.00375}
    out = {}
    for m in re.finditer(r"\b(left|right|top|bottom|margin|hmargin|vmargin)\s*=\s*([\d.]+)\s*(in|cm|mm|pt|bp)", preamble):
        v = float(m.group(2)) * unit[m.group(3)]
        k = m.group(1)
        keys = {"margin": ["left", "right", "top", "bottom"], "hmargin": ["left", "right"], "vmargin": ["top", "bottom"]}.get(k, [k])
        for key in keys:
            out[key] = v
    return out


# ---------------------------------------------------------------------------------------------- PDF


def have(tool: str) -> bool:
    return shutil.which(tool) is not None


def run(cmd: list[str], timeout: int = 120, cwd: Path | None = None) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, cwd=cwd)


def pdf_pages(pdf: Path) -> int | None:
    if have("pdfinfo"):
        m = re.search(r"^Pages:\s+(\d+)", run(["pdfinfo", str(pdf)]).stdout, re.M)
        if m:
            return int(m.group(1))
    try:
        from pypdf import PdfReader  # type: ignore

        return len(PdfReader(str(pdf)).pages)
    except Exception:
        return None


def pdf_text(pdf: Path, layout: bool = False) -> str:
    if have("pdftotext"):
        args = ["pdftotext", "-enc", "UTF-8"] + (["-layout"] if layout else []) + [str(pdf), "-"]
        return run(args).stdout
    try:
        from pypdf import PdfReader  # type: ignore

        return "\n".join((p.extract_text() or "") for p in PdfReader(str(pdf)).pages)
    except Exception:
        return ""


@dataclass
class Line:
    page: int
    x0: float
    y0: float
    x1: float
    y1: float
    words: list[tuple[float, float, float, float, str]]

    @property
    def text(self) -> str:
        return " ".join(w[4] for w in self.words)


@dataclass
class Layout:
    width: float
    height: float
    lines: list[Line]


def pdf_layout(pdf: Path) -> Layout | None:
    """Text lines with their boxes (poppler's pdftotext -bbox-layout). None without poppler."""
    if not have("pdftotext"):
        return None
    out = run(["pdftotext", "-enc", "UTF-8", "-bbox-layout", str(pdf), "-"]).stdout
    lines: list[Line] = []
    width = height = 0.0
    page = 0
    for pm in re.finditer(r'<page width="([\d.]+)" height="([\d.]+)">(.*?)</page>', out, re.S):
        page += 1
        width, height = float(pm.group(1)), float(pm.group(2))
        for lm in re.finditer(r'<line xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</line>', pm.group(3), re.S):
            ws = [
                (float(a), float(b), float(c), float(d), html.unescape(t))
                for a, b, c, d, t in re.findall(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</word>', lm.group(5))
            ]
            if ws:
                lines.append(Line(page, float(lm.group(1)), float(lm.group(2)), float(lm.group(3)), float(lm.group(4)), ws))
    if not page:
        return None
    lines.sort(key=lambda l: (l.page, round(l.y0, 1), l.x0))
    # Merge pieces poppler split on one baseline (left text and right-aligned dates).
    merged: list[Line] = []
    for l in lines:
        if merged and merged[-1].page == l.page and abs(merged[-1].y1 - l.y1) < 1.0:
            m = merged[-1]
            m.words += l.words
            m.words.sort(key=lambda w: w[0])
            m.x0, m.x1 = min(m.x0, l.x0), max(m.x1, l.x1)
            m.y0, m.y1 = min(m.y0, l.y0), max(m.y1, l.y1)
        else:
            merged.append(l)
    return Layout(width, height, merged)


def line_pitch(lines: list[Line]) -> float:
    """Typical distance between two consecutive text lines (points)."""
    gaps = sorted(b.y1 - a.y1 for a, b in zip(lines, lines[1:]) if a.page == b.page and 6 < b.y1 - a.y1 < 30)
    return gaps[len(gaps) // 2] if gaps else 12.0


def render_png(pdf: Path, out: Path, dpi: int = 80) -> Path | None:
    if not have("pdftoppm"):
        return None
    stem = out.with_suffix("")
    run(["pdftoppm", "-png", "-r", str(dpi), "-f", "1", "-l", "1", "-singlefile", str(pdf), str(stem)])
    png = stem.with_suffix(".png")
    return png if png.exists() else None


def pdf_fonts(pdf: Path) -> list[dict]:
    if not have("pdffonts"):
        return []
    rows = run(["pdffonts", str(pdf)]).stdout.splitlines()[2:]
    fonts = []
    for r in rows:
        parts = r.split()
        if len(parts) >= 7:
            fonts.append({"name": parts[0], "embedded": parts[-5] == "yes", "unicode": parts[-3] == "yes"})
    return fonts
