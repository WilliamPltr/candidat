#!/usr/bin/env python3
"""Compile a LaTeX resume and measure the page: page count, lines over or free at the bottom, margins, text size,
bullets that wrap onto a second line, and a PNG of page 1 to look at.

    python cvbuild.py <main.tex> [--out resume.pdf] [--master master.tex] [--png page1.png] [--one-line-bullets]

Exit codes: 0 built and fits on one page, 1 compile error, 2 built but longer than one page, 3 no LaTeX engine.

The engine follows the document: XeLaTeX when it loads fontspec (or says "% !TEX program = xelatex"), otherwise
pdfLaTeX. Tectonic (one file, downloads packages itself) is used first when installed; it always runs XeTeX, which
also reads most pdfLaTeX resumes. Compiling happens in a temporary copy of the project folder, never in place.
"""
from __future__ import annotations

import argparse
import re
import shutil
import tempfile
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cvlib import Layout, archive, emit, geometry, have, line_pitch, parse_resume, pdf_fonts, pdf_layout, pdf_pages, render_png, run, split_document

MIN_MARGIN_IN = 0.4
PT_PER_IN = 72.0  # PDF points


def wants_xetex(tex: str) -> bool:
    return bool(re.search(r"%\s*!TEX\s+(TS-)?program\s*=\s*(xe|lua)latex|\\usepackage(\[[^\]]*\])?\{fontspec\}", tex, re.I))


def compile_tex(main: Path, workdir: Path) -> tuple[Path | None, str, str]:
    """Compile main.tex inside workdir (a copy of its folder). Returns (pdf or None, engine, log)."""
    tex = main.read_text(encoding="utf-8", errors="replace")
    xe = wants_xetex(tex)
    target = workdir / main.name
    if have("tectonic"):
        p = run(["tectonic", "-X", "compile", "--keep-logs", "--untrusted", target.name], timeout=600, cwd=workdir)
        log = (p.stdout + p.stderr)
        logfile = target.with_suffix(".log")
        if logfile.exists():
            log += "\n" + logfile.read_text(errors="replace")
        pdf = target.with_suffix(".pdf")
        return (pdf if p.returncode == 0 and pdf.exists() else None), "tectonic", log
    engine = ("xelatex" if xe else "pdflatex")
    if not have(engine) and have("lualatex") and xe:
        engine = "lualatex"
    if not have(engine):
        return None, "", "no LaTeX engine"
    if have("latexmk"):
        flag = {"xelatex": "-xelatex", "lualatex": "-lualatex", "pdflatex": "-pdf"}[engine]
        p = run(["latexmk", flag, "-interaction=nonstopmode", "-halt-on-error", target.name], timeout=600, cwd=workdir)
    else:
        p = None
        for _ in range(2):
            p = run([engine, "-interaction=nonstopmode", "-halt-on-error", target.name], timeout=300, cwd=workdir)
    logfile = target.with_suffix(".log")
    log = (p.stdout if p else "") + (logfile.read_text(errors="replace") if logfile.exists() else "")
    pdf = target.with_suffix(".pdf")
    return (pdf if p and p.returncode == 0 and pdf.exists() else None), engine, log


def compile_errors(log: str, main: Path) -> dict:
    errors = re.findall(r"^! (.*)$|^error: (.*)$", log, re.M)
    msgs = [a or b for a, b in errors if (a or b) and "something bad happened" not in (a or b)]
    lines = sorted({int(n) for n in re.findall(r"^l\.(\d+)", log, re.M)} | {int(n) for n in re.findall(rf"{re.escape(main.name)}:(\d+):", log)})
    src = main.read_text(errors="replace").splitlines()
    hints = []
    if any("Undefined control sequence" in m for m in msgs):
        hints.append("A command is misspelled or a special character is unescaped (\\& \\% \\$ \\# \\_).")
    if any("Missing" in m and "inserted" in m for m in msgs):
        hints.append("Unescaped $, _ or ^ in text: escape it.")
    if any("Runaway argument" in m or "File ended" in m for m in msgs):
        hints.append("A { is not closed: an unescaped % may have commented out the closing brace.")
    if any("cannot be found" in m and "font" in m.lower() for m in msgs):
        hints.append("A font is missing on this machine (install it, e.g. fonts-texgyre) or compile in Overleaf.")
    return {
        "errors": msgs[:6],
        "suspect_lines": [{"line": n, "text": src[n - 1].strip()[:160]} for n in lines[:6] if 0 < n <= len(src)],
        "hints": hints,
    }


def wrapped_bullets(layout: Layout) -> list[dict]:
    """Bullets whose text goes onto a second line (the line after a "•" line starts at its text's left edge)."""
    out = []
    lines = [l for l in layout.lines if l.page == 1]
    for a, b in zip(lines, lines[1:]):
        if not a.words or a.words[0][4] not in ("•", "◦", "▪", "–", "-") or len(a.words) < 2:
            continue
        text_x = a.words[1][0]
        if b.words and b.words[0][4] not in ("•", "◦", "▪") and abs(b.x0 - text_x) < 2.5 and b.y1 - a.y1 < 20:
            out.append({"bullet": " ".join(w[4] for w in a.words[1:])[:140], "second_line": b.text[:140], "words_on_second_line": len(b.words)})
    return out


def measure(pdf: Path, preamble: str, log: str) -> dict:
    pages = pdf_pages(pdf) or 0
    res: dict = {"pages": pages}
    layout = pdf_layout(pdf)
    if not layout:
        res["note"] = "Install poppler (pdftotext) for layout checks: free lines, margins, wrapped bullets."
        return res
    pitch = line_pitch(layout.lines)
    res["line_pitch_pt"] = round(pitch, 2)
    margins = geometry(preamble)
    bottom = margins.get("bottom", 0.5 * PT_PER_IN) * PT_PER_IN / 72.27
    if pages > 1:
        over = [l for l in layout.lines if l.page > 1]
        res["lines_over"] = len(over)
        res["spill"] = [l.text[:100] for l in over[:6]]
    page1 = [l for l in layout.lines if l.page == 1]
    if page1:
        last = max(l.y1 for l in page1)
        free = (layout.height - bottom) - last
        res["free_lines"] = max(0, int(free // pitch))
        left = min(l.x0 for l in page1)
        right = layout.width - max(l.x1 for l in page1)
        res["margins_in"] = {"left": round(left / PT_PER_IN, 2), "right": round(right / PT_PER_IN, 2)}
        heights = sorted(round(w[3] - w[1], 2) for l in page1 for w in l.words if w[4].isalpha())
        if heights:
            res["smallest_text_height_pt"] = heights[max(0, len(heights) // 50)]
            res["body_text_height_pt"] = heights[len(heights) // 2]
        res["wrapped_bullets"] = wrapped_bullets(layout)
    overfull = re.findall(r"Overfull \\hbox \(([\d.]+)pt too wide\)[^\n]*lines? (\d+)", log)
    res["overfull_lines"] = [{"tex_line": int(n), "too_wide_pt": float(w)} for w, n in overfull if float(w) > 1.0][:8]
    res["fonts"] = pdf_fonts(pdf)
    return res


def build(main: Path, out: Path | None = None, png: Path | None = None) -> tuple[int, dict]:
    main = main.resolve()
    if not (have("tectonic") or have("xelatex") or have("pdflatex") or have("lualatex")):
        return 3, {"error": "No LaTeX here. Install Tectonic (tectonic-typesetting.github.io) or compile in Overleaf."}
    with tempfile.TemporaryDirectory(prefix="cvbuild-") as tmp:
        work = Path(tmp) / "src"
        shutil.copytree(main.parent, work, ignore=shutil.ignore_patterns("_old", "*.pdf", "*.aux", "*.log", ".git", "*.zip", "*.docx"))
        pdf, engine, log = compile_tex(main, work)
        if not pdf:
            info = compile_errors(log, main)
            missing = re.search(r"File `([^']+)' not found|font \"([^\"]+)\" cannot be found", log)
            code = 3 if missing and not have("tectonic") else 1
            return code, {"built": False, "engine": engine, **info}
        out = out or main.with_suffix(".pdf")
        out.parent.mkdir(parents=True, exist_ok=True)
        if out.exists():
            archive(out)
        shutil.copy2(pdf, out)
        preamble, _ = split_document(main.read_text(encoding="utf-8", errors="replace"))
        res = {"built": True, "engine": engine, "pdf": str(out), **measure(out, preamble, log)}
        image = render_png(out, png or out.with_suffix(".png"))
        if image:
            res["image"] = str(image)
        return (2 if res.get("pages", 1) > 1 else 0), res


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("tex", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--png", type=Path)
    a = ap.parse_args()
    code, res = build(a.tex, a.out, a.png)
    emit(res, code)


if __name__ == "__main__":
    main()
