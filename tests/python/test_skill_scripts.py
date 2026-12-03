"""Tests of the candidat-apply skill's scripts, on the fictitious master CV of examples/cv.

    python3 -m unittest discover -s tests/python      (npm run test:python)

The LaTeX build tests need Tectonic or XeLaTeX and poppler; the tracker tests need openpyxl. Missing tools skip them.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "skills" / "candidat-apply" / "scripts"
MASTER = ROOT / "examples" / "cv" / "main.tex"
sys.path.insert(0, str(SCRIPTS))

from cvbullets import compare  # noqa: E402
from cvfacts import fact_check  # noqa: E402
from cover_letter import check_text  # noqa: E402
import posting  # noqa: E402

ENV = {**os.environ, "PATH": f"{Path.home() / '.local' / 'bin'}{os.pathsep}{os.environ.get('PATH', '')}"}
HAS_LATEX = any(shutil.which(t, path=ENV["PATH"]) for t in ("tectonic", "xelatex")) and shutil.which("pdftotext")
try:
    import openpyxl  # noqa: F401

    HAS_OPENPYXL = True
except ImportError:
    HAS_OPENPYXL = False


def run(script: str, *args: str) -> tuple[int, dict]:
    p = subprocess.run([sys.executable, str(SCRIPTS / script), *map(str, args)], capture_output=True, text=True, env=ENV, timeout=300)
    try:
        return p.returncode, json.loads(p.stdout)
    except json.JSONDecodeError:
        raise AssertionError(f"{script} printed no JSON (exit {p.returncode}): {p.stdout[-400:]} {p.stderr[-400:]}")


class Tailored(unittest.TestCase):
    """A copy of the master, changed the way a tailoring pass may (or must not) change it."""

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="candidat-cv-"))
        self.addCleanup(shutil.rmtree, self.dir, ignore_errors=True)
        shutil.copytree(MASTER.parent, self.dir / "cv")
        self.tex = self.dir / "cv" / "main.tex"
        self.source = self.tex.read_text(encoding="utf-8")

    def edit(self, old: str, new: str) -> Path:
        self.assertIn(old, self.source)
        self.source = self.source.replace(old, new)
        self.tex.write_text(self.source, encoding="utf-8")
        return self.tex


class FactCheck(Tailored):
    def test_the_master_against_itself_is_clean(self):
        r = fact_check(MASTER, MASTER)
        self.assertEqual((r["new_numbers"], r["new_terms"], r["changed_entries"], r["lost_contacts"], r["placeholders"]), ([], [], [], [], []))

    def test_an_invented_number_is_caught(self):
        r = fact_check(self.edit("three mid-cap sell-side mandates", "five mid-cap sell-side mandates worth 2 billion EUR"), MASTER)
        self.assertIn("five", r["new_numbers"])
        self.assertIn("2billion", r["new_numbers"])

    def test_a_number_in_words_or_digits_is_the_same_fact(self):
        r = fact_check(self.edit("for a team of four", "for a team of 4"), MASTER)
        self.assertEqual(r["new_numbers"], [])

    def test_a_changed_title_or_date_is_caught(self):
        self.edit("{M\\&A Analyst Intern}{Jun 2025 -- Dec 2025}", "{M\\&A Associate}{Jun 2025 -- Dec 2025}")
        r = fact_check(self.tex, MASTER)
        self.assertEqual(len(r["changed_entries"]), 1)
        self.assertEqual(r["changed_entries"][0]["differs_from_master"][0]["now"], "M&A Associate")

    def test_a_tool_the_master_never_mentions_is_a_new_term(self):
        r = fact_check(self.edit("SQL, Excel (VBA)", "SQL, Tableau, Excel (VBA)"), MASTER)
        self.assertIn("Tableau", r["new_terms"])

    def test_a_lost_contact_and_a_placeholder(self):
        self.edit("\\href{mailto:alex.martin@example.com}{alex.martin@example.com} \\textbar{}", "")
        r = fact_check(self.edit("for the deal team.", "for the <TEAM>."), MASTER)
        self.assertTrue(any("alex.martin@example.com" in c for c in r["lost_contacts"]))
        self.assertTrue(r["placeholders"])


class Bullets(Tailored):
    def test_unchanged_reworded_and_invented_bullets(self):
        self.edit("Drafted 25 pages of pitch materials and teasers for industrial and consumer clients.",
                  "Drafted 25 pages of pitch materials for industrial clients.")
        self.edit("Screened 150 potential buyers and kept the long list up to date for the deal team.",
                  "Negotiated the share purchase agreement with the buyer's counsel.")
        r = compare(self.tex, MASTER)
        kinds = {b["bullet"][:20]: b["kind"] for b in r["bullets"]}
        self.assertEqual(kinds["Built valuation mode"], "unchanged")
        self.assertEqual(kinds["Drafted 25 pages of "], "reworded")
        self.assertEqual(r["no_source"], ["Negotiated the share purchase agreement with the buyer's counsel."])

    def test_a_dropped_entry_and_a_lone_bullet(self):
        self.edit("\\cventry{Café Exemple}{Paris, France}{Shift Supervisor (part-time)}{Sep 2023 -- May 2024}\n\\begin{itemize}\n  \\item Ran weekend shifts for a team of four and handled the cash count at closing.\n\\end{itemize}\n", "")
        self.edit("  \\item Wrote two investment memos presented to the investment committee.\n", "")
        r = compare(self.tex, MASTER)
        self.assertTrue(any("Café Exemple" in d for d in r["dropped_entries"]))
        self.assertTrue(any("Example Capital" in d for d in r["lone_bullets"]))


@unittest.skipUnless(HAS_LATEX, "needs Tectonic or XeLaTeX, and poppler")
class Build(Tailored):
    def test_the_master_builds_on_one_page_and_reads_cleanly(self):
        posting_md = self.dir / "job-posting.md"
        posting_md.write_text("# M&A Analyst Intern\nWe look for Python, SQL, Excel and valuation skills. Tableau is a plus.\n", encoding="utf-8")
        code, r = run("cvcheck.py", self.tex, "--master", MASTER, "--out", self.dir / "Alex_Martin_CV_Acme.pdf", "--posting", posting_md, "--name", "Alex Martin")
        self.assertEqual(code, 0, r)
        self.assertEqual(r.get("fix"), [], r)
        self.assertTrue((self.dir / "Alex_Martin_CV_Acme.pdf").exists())
        self.assertTrue((self.dir / "Alex_Martin_CV_Acme.pdf.changes.md").exists() or list(self.dir.glob("*.changes.md")))

    def test_an_invented_fact_must_be_fixed(self):
        self.edit("three mid-cap sell-side mandates", "seven mid-cap sell-side mandates")
        code, r = run("cvcheck.py", self.tex, "--master", MASTER, "--out", self.dir / "out.pdf", "--name", "Alex Martin")
        self.assertEqual(code, 0, r)
        self.assertTrue(any("seven" in f for f in r["fix"]), r["fix"])

    def test_a_second_page_reports_the_lines_over(self):
        extra = "\n".join(f"  \\item Filler line {i} that only exists to push the page past its bottom margin." for i in range(30))
        self.edit("  \\item Wrote a backtester", extra + "\n  \\item Wrote a backtester")
        code, r = run("cvcheck.py", self.tex, "--master", MASTER, "--out", self.dir / "long.pdf")
        self.assertEqual(code, 2, r)
        self.assertGreater(r["lines_over"], 0)


@unittest.skipUnless(HAS_OPENPYXL, "needs openpyxl")
class Tracker(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="candidat-tracker-"))
        self.addCleanup(shutil.rmtree, self.dir, ignore_errors=True)
        self.t = self.dir / "tracker.xlsx"

    def test_add_find_update_summary_and_daily_cap(self):
        code, r = run("tracker.py", "add", self.t, "--company", "Acme", "--role", "Analyst Intern", "--link", "https://jobs.example.com/acme/123", "--status", "Ready to submit")
        self.assertEqual((code, r["added"], r["id"]), (0, True, 1))
        code, r = run("tracker.py", "add", self.t, "--company", "Acme", "--role", "Analyst Intern")
        self.assertEqual(r["added"], False, "same company and role: a duplicate")
        run("tracker.py", "add", self.t, "--company", "Beta", "--role", "Quant Intern", "--status", "Needs you", "--next-step", "sign in")
        _, r = run("tracker.py", "find", self.t, "--link", "https://jobs.example.com/acme/123")
        self.assertEqual([row["company"] for row in r["rows"]], ["Acme"])
        code, r = run("tracker.py", "update", self.t, "--id", "1", "--set", "status=Submitted", "--note", "confirmation 42")
        self.assertEqual(code, 0, r)
        code, r = run("tracker.py", "update", self.t, "--id", "1", "--set", "status=Hired")
        self.assertEqual(code, 2, "unknown status refused")
        _, r = run("tracker.py", "summary", self.t)
        self.assertEqual(r["by_status"], {"Submitted": 1, "Needs you": 1})
        self.assertEqual(r["last_7_days"], {"Submitted": 1, "Needs you": 1})
        self.assertEqual(r["needs_you"][0]["next_step"], "sign in")
        _, r = run("tracker.py", "today", self.t, "--company", "acme")
        self.assertEqual(r["count"], 1)


class Queue(unittest.TestCase):
    def test_add_pick_done(self):
        d = Path(tempfile.mkdtemp(prefix="candidat-queue-"))
        self.addCleanup(shutil.rmtree, d, ignore_errors=True)
        jobs = d / "jobs.txt"
        jobs.write_text("https://jobs.lever.co/acme/1  # first\nhttps://www.linkedin.com/jobs/view/9\n", encoding="utf-8")
        run("queue.py", "add", jobs, "https://jobs.lever.co/acme/1", "https://boards.greenhouse.io/beta/jobs/2")
        _, r = run("queue.py", "pick", jobs, "--n", "5")
        picked = [p["link"] for p in r["picks"]]
        self.assertEqual(picked, ["https://jobs.lever.co/acme/1", "https://boards.greenhouse.io/beta/jobs/2"])
        self.assertEqual([h["link"] for h in r["held"]], ["https://www.linkedin.com/jobs/view/9"], "LinkedIn is never picked")
        self.assertEqual(jobs.read_text(encoding="utf-8").count("https://jobs.lever.co/acme/1"), 1, "no duplicate on add")
        run("queue.py", "done", jobs, "https://jobs.lever.co/acme/1", "--reason", "applied")
        text = jobs.read_text(encoding="utf-8")
        self.assertLess(text.index("# done"), text.index("https://jobs.lever.co/acme/1"))


class Letter(unittest.TestCase):
    def test_stock_opening_missing_company_and_length(self):
        fix, review = check_text("Dear Hiring Manager,\n\nI am writing to apply.\n\nBest regards,\nAlex", "Acme Bank", "Analyst Intern", 400, "en")
        self.assertTrue(any("never names the company" in f for f in fix))
        self.assertTrue(any("Stock opening" in f for f in fix))
        self.assertTrue(any("words" in r for r in review))


class Posting(unittest.TestCase):
    def test_language_cover_letter_and_region(self):
        self.assertEqual(posting.language("Nous recherchons un stagiaire pour notre équipe à Paris, avec une lettre de motivation et le CV."), "fr")
        self.assertEqual(posting.cover_letter_from_text("Please attach a cover letter.", "unknown"), "required")
        self.assertEqual(posting.cover_letter_from_text("A cover letter is welcome.", "unknown"), "asked")
        self.assertEqual(posting.region_of("London, United Kingdom"), "UK")
        self.assertIsNone(posting.region_of("London or New York"))


if __name__ == "__main__":
    unittest.main()


class Answers(unittest.TestCase):
    """answers.py: written answers checked against the master CV, the profile and the posting."""

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="candidat-answers-"))
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.profile = self.dir / "profile.json"
        self.profile.write_text(json.dumps({"identity": {"firstName": "Alex", "lastName": "Martin"}, "answers": {}}), encoding="utf-8")
        self.posting = self.dir / "job-posting.md"
        self.posting.write_text("# Analyst Intern at Acme Capital\nJoin the Relative Value desk in London. You will build Python tools for the Macro team.", encoding="utf-8")

    def check(self, text: str, **profile_answers) -> tuple[int, dict]:
        if profile_answers:
            self.profile.write_text(json.dumps({"answers": profile_answers}), encoding="utf-8")
        f = self.dir / "written-answers.md"
        f.write_text(text, encoding="utf-8")
        return run("answers.py", f, "--master", MASTER, "--profile", self.profile, "--posting", self.posting, "--company", "Acme Capital")

    def test_invented_negative_fact_and_bracketed_example_must_be_fixed(self):
        code, res = self.check("## Please detail any specific trading experience, including managing a personal portfolio:\n"
                               "I do not have a personal portfolio. [e.g. mention your brokerage account] I built a backtester in Python.\n")
        self.assertEqual(code, 1)
        fix = " ".join(res["answers"][0]["fix"])
        self.assertIn("lacks or never did", fix)
        self.assertIn("between brackets", fix)

    def test_the_same_negative_fact_is_fine_when_the_profile_says_it(self):
        code, res = self.check("## Trading experience?\nI do not hold a brokerage account; I built a backtester for equity portfolios in Python.\n",
                               personalTrading="No brokerage account, no personal portfolio.")
        self.assertEqual(res["answers"][0]["fix"], [])
        self.assertEqual(code, 0)

    def test_a_personal_account_no_source_holds_and_an_invented_number(self):
        code, res = self.check("## Trading experience?\nI trade on my brokerage account and gained 35% last year.\n")
        fix = " ".join(res["answers"][0]["fix"])
        self.assertIn("Personal fact no source holds", fix)
        self.assertIn("35%", fix)

    def test_word_limit_from_the_question_and_a_generic_why_answer(self):
        long = " ".join(["word"] * 40)
        code, res = self.check(f"## In 30 words or less, why are you interested in this role?\nI am passionate about finance. {long}\n")
        a = res["answers"][0]
        self.assertTrue(any("allows 30" in f for f in a["fix"]))
        self.assertTrue(any("Generic phrase" in r for r in a["review"]))
        self.assertTrue(any("never names Acme Capital" in r for r in a["review"]))
        self.assertTrue(any("No element of the posting" in r for r in a["review"]))

    def test_a_specific_answer_passes(self):
        code, res = self.check("## Why are you interested in Acme Capital?\nLimit: 120 words\n"
                               "The Relative Value desk at Acme Capital builds Python tools, which is the work I did when I wrote a backtester "
                               "for monthly-rebalanced equity portfolios. At Acme Bank I built valuation models for three mandates.\n")
        self.assertEqual(code, 0, res)
        self.assertEqual(res["answers"][0]["review"], [])


class Dates(unittest.TestCase):
    """cvdates.py: a posting's period against roles signed and not started."""

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="candidat-dates-"))
        self.addCleanup(shutil.rmtree, self.dir, True)
        tex = MASTER.read_text(encoding="utf-8").replace(
            "\\cvsection{Experience}\n",
            "\\cvsection{Experience}\n\\cventry{Acme Bank}{Paris, France}{Incoming Debt Capital Markets Intern}{Jan 2027 -- Jul 2027}\n"
            "\\begin{itemize}\n  \\item Trading-floor role on bond issuances.\n\\end{itemize}\n", 1)
        self.master = self.dir / "main.tex"
        self.master.write_text(tex, encoding="utf-8")

    def period(self, text):
        from cvdates import posting_period
        return posting_period(text)

    def test_periods_read_from_postings(self):
        self.assertEqual(self.period("# 2027 Trading and Research Summer Internship\nThe internship runs for ten weeks from June to August.")[
            "start"], "2027-06")
        p = self.period("Summer Analyst 2027. Join us in London.")
        self.assertEqual((p["start"], p["end"]), ("2027-06", "2027-08"))
        p = self.period("Off-cycle internship starting September 2027 for 6 months.")
        self.assertEqual((p["start"], p["end"]), ("2027-09", "2028-02"))
        p = self.period("## Form questions\n- Expected graduation date? [Spring 2027 / Winter 2027]\n\n## Description\nA great role.")
        self.assertIsNone(p)

    def test_a_summer_internship_overlapping_a_signed_role(self):
        f = self.dir / "posting.md"
        f.write_text("# 2027 Summer Internship - Example Fund\nThe programme runs from June to August 2027.", encoding="utf-8")
        code, res = run("cvdates.py", f, "--master", self.master, "--today", "2026-12-03")
        self.assertEqual(code, 0)
        self.assertEqual([c["overlap"] for c in res["conflicts"]], ["2027-06 to 2027-07"])
        self.assertIn("Incoming Debt Capital Markets Intern", res["conflicts"][0]["what"])
        # Past roles are never commitments.
        self.assertEqual(len(res["commitments"]), 1)
        f.write_text("# Autumn 2027 internship\nStarting September 2027 for 3 months.", encoding="utf-8")
        code, res = run("cvdates.py", f, "--master", self.master, "--today", "2026-12-03")
        self.assertEqual(res["conflicts"], [])
