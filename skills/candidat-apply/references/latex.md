# Working on the LaTeX master

The master is `cv/` in the job-search folder (Overleaf: Menu > Download > Source, unzipped). Never edit it: copy the
whole folder into scratch space, tailor the copy, check it, and only then save into the job folder.

## Edit only the words

- The main file is the .tex with `\documentclass` (main.tex first, else the one named like a CV). Files pulled in with
  `\input` or `\include` are part of it: edit them in the copy too.
- Leave the preamble and every `\newcommand` alone, except the spacing numbers you may lower when squeezing
  (tailoring.md). If the user's notes say "don't touch the preamble", don't, even to squeeze.
- Change only the text inside the template's commands and plain body text. Reorder by moving whole items (one `\item`
  line, or an entry heading with its item list); trim by deleting whole items. Keep every `{` matched.
- Keep the master's conventions: date format ("Jan 2026 - Mar 2026"), separators, capitalisation, where bold and italics
  go. When the user's notes give format rules (one `\item` per source line, a macro per line), follow them: the user's
  Word converter may depend on them.
- Write LaTeX with the Write or Edit tool, never through a shell command or heredoc.
- Lines starting with `%` are comments. An old bullet left commented out is fair to use if it fits the posting better
  (it is still the master's fact).

## Escape what you write

| Write | As |
|---|---|
| & | `\&` |
| % | `\%` (an unescaped % comments out the rest of the line, braces included) |
| $ | `\$` |
| # | `\#` |
| _ | `\_` |
| ~ ^ | `\textasciitilde{}` `\textasciicircum{}` |

`€` works as is with XeLaTeX. Copy the master's quotes and dashes (and nothing longer than "-" when the house rules ban
long dashes).

## The engine

`cvbuild.py` (called by `cvcheck.py`) compiles in a temporary copy: Tectonic when installed (XeTeX, downloads packages
itself), else XeLaTeX when the master loads fontspec or says `% !TEX program = xelatex`, else pdfLaTeX. Fonts matter for
line breaks: the check warns when the PDF's fonts differ from the master PDF's ("Fonts differ"); then line-break checks
may not match what the user sees in Overleaf. Install the master's font (Overleaf's Times is TeX Gyre Termes:
`brew install --cask font-tex-gyre-termes`, or `fonts-texgyre` on Linux).

## Exit codes of cvcheck.py

- **0**: built. Handle `fix` and `review`.
- **2** with `lines_over` (and `spill`, the lines on page 2): trim (tailoring.md) or squeeze, then run again.
- **1**, compile error: read `errors`, `suspect_lines`, `hints`. Almost always a special character or a brace in your text.
  After three failed tries, undo your last edits, build that, and tell the user what you could not change.
- **3**, no LaTeX here: handle what can be checked without a PDF (`cvfacts.py`, `cvbullets.py` on the .tex), save the copy
  as `cv-src/` in the job folder, and tell the user to compile it in Overleaf (New Project > Upload Project with cv-src
  zipped). Keep filling the application, leave the CV upload to the user, log `Needs you` ("compile the CV in Overleaf,
  then attach it").

## Word version

When cv-rules.json names a `docx_script` (the user's own converter from .tex to .docx), `cvcheck.py --docx` runs it on
the tailored copy and reports any WARNING it prints as a `fix` (usually a line the converter can't parse: follow the
master's line format). Some forms read a Word file better than a PDF (their pre-fill parses it): the user's notes say which
file goes where.
