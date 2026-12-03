#!/usr/bin/env python3
"""Fetch a job posting as markdown, through the application system's public job API when it has one.

    python posting.py <link> --out-dir <folder> [--profile profile.json] [--tracker tracker.xlsx] [--master master.tex]

Covers Greenhouse, Lever, Ashby, SmartRecruiters, Workable and Workday (their public job-board endpoints, the
ones their career pages read), then any page that carries schema.org JobPosting data. Never LinkedIn.
Writes <out-dir>/<Company> - <Role>.md (URL, company, role, location, language, cover letter, questions, then the
description) and prints a summary:

- cover_letter: required | optional | asked (the text asks for one) | none | unknown
- questions: the form's own questions where the system publishes them (Greenhouse), with required flags
- visa: the extension's visa check against profile.json (verdict yes | no | maybe | null, with the sentences)
- dates: the posting's period and the roles of the master CV and profile starting later that it overlaps (cvdates.py)
- in_tracker: rows of the tracker for the same company, same_posting when the link (or job id) is already there
- closed: the system says the posting no longer exists

Exit codes: 0 fetched, 4 closed, 5 could not read it (use the browser), 6 LinkedIn (never automated).
"""
from __future__ import annotations

import argparse
import html as htmllib
import json
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from datetime import date

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cvdates import check as dates_check  # noqa: E402
from cvlib import emit, fold

UA = "Mozilla/5.0 (compatible; candidat-posting/1.0; +https://github.com/WilliamPltr/candidat)"
REPO = Path(__file__).resolve().parents[3]


class Closed(Exception):
    pass


def get(url: str, data: bytes | None = None, headers: dict | None = None, timeout: int = 20) -> str:
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA, "Accept": "application/json, text/html;q=0.9", **(headers or {})})
    for attempt in range(2):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read().decode("utf-8", errors="replace")
        except urllib.error.HTTPError as e:
            if e.code in (404, 410):
                raise Closed(f"HTTP {e.code}")
            if e.code in (429, 503) and attempt == 0:
                time.sleep(2)
                continue
            raise
    raise RuntimeError("unreachable")


def html_to_text(h: str) -> str:
    h = htmllib.unescape(h or "")
    h = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", "", h)
    h = re.sub(r"(?i)<li[^>]*>", "\n- ", h)
    h = re.sub(r"(?i)<h[1-6][^>]*>", "\n\n### ", h)
    h = re.sub(r"(?i)</(p|div|ul|ol|h[1-6]|section|tr)>|<br\s*/?>", "\n", h)
    h = re.sub(r"<[^>]+>", "", h)
    h = htmllib.unescape(h).replace("\xa0", " ")
    h = re.sub(r"[ \t]+", " ", h)
    h = re.sub(r"\n\s*\n\s*\n+", "\n\n", h)
    return "\n".join(l.strip() for l in h.splitlines()).strip()


# ------------------------------------------------------------------------------------------- systems


def greenhouse(url: str) -> dict:
    m = re.search(r"greenhouse\.io/(?:embed/job_app\?for=)?([\w-]+)/jobs/(\d+)", url) or re.search(r"for=([\w-]+).*?token=(\d+)", url)
    if not m:
        raise ValueError("Greenhouse link without board and job id")
    board, jid = m.groups()
    d = json.loads(get(f"https://boards-api.greenhouse.io/v1/boards/{board}/jobs/{jid}?questions=true"))
    qs = []
    letter = "none"
    for q in d.get("questions", []):
        label = q.get("label", "")
        kinds = [f.get("type") for f in q.get("fields", [])]
        if re.search(r"cover letter|lettre de motivation", label, re.I):
            letter = "required" if q.get("required") else "optional"
            continue
        if re.fullmatch(r"(first|last) name|email|phone|resume/cv|resume|cv|linkedin profile", label.strip(), re.I):
            continue
        opts = [v.get("label") for f in q.get("fields", []) for v in f.get("values", []) or []]
        qs.append({"label": label, "required": bool(q.get("required")), "type": "/".join(k for k in kinds if k), **({"options": opts[:12]} if opts else {})})
    company = d.get("company_name") or board.replace("-", " ").title()
    return {"company": company, "role": d.get("title", ""), "location": (d.get("location") or {}).get("name", ""), "text": html_to_text(d.get("content", "")), "questions": qs, "cover_letter": letter}


def lever(url: str) -> dict:
    m = re.search(r"jobs\.(eu\.)?lever\.co/([\w.-]+)/([0-9a-f-]{36})", url)
    if not m:
        raise ValueError("Lever link without company and id")
    eu, co, jid = m.groups()
    d = json.loads(get(f"https://api.{'eu.' if eu else ''}lever.co/v0/postings/{co}/{jid}"))
    parts = [d.get("openingPlain") or "", d.get("descriptionPlain") or ""]
    for l in d.get("lists", []):
        parts.append(f"### {l.get('text', '')}\n{html_to_text(l.get('content', ''))}")
    parts.append(d.get("additionalPlain") or "")
    cats = d.get("categories", {})
    return {"company": re.sub(r"-\d+$", "", co).replace("-", " ").title(), "role": d.get("text", ""), "location": cats.get("location", ""), "text": "\n\n".join(p for p in parts if p), "questions": [], "cover_letter": "unknown"}


def ashby(url: str) -> dict:
    m = re.search(r"jobs\.ashbyhq\.com/([^/?#]+)/([0-9a-f-]{36})", url)
    if not m:
        raise ValueError("Ashby link without organisation and id")
    org, jid = m.groups()
    d = json.loads(get(f"https://api.ashbyhq.com/posting-api/job-board/{org}?includeCompensation=true"))
    job = next((j for j in d.get("jobs", []) if j.get("id") == jid or jid in (j.get("jobUrl") or "")), None)
    if not job:
        raise Closed("not on the job board any more")
    return {"company": urllib.parse.unquote(org).replace("-", " ").title(), "role": job.get("title", ""), "location": job.get("location", ""), "text": job.get("descriptionPlain") or html_to_text(job.get("descriptionHtml", "")), "questions": [], "cover_letter": "unknown"}


def smartrecruiters(url: str) -> dict:
    m = re.search(r"smartrecruiters\.com/([^/]+)/(\d+)", url)
    if not m:
        raise ValueError("SmartRecruiters link without company and id")
    co, jid = m.groups()
    d = json.loads(get(f"https://api.smartrecruiters.com/v1/companies/{co}/postings/{jid}"))
    if d.get("active") is False:
        raise Closed("inactive")
    secs = (d.get("jobAd") or {}).get("sections", {})
    text = "\n\n".join(f"### {s.get('title', '')}\n{html_to_text(s.get('text', ''))}" for s in secs.values() if isinstance(s, dict) and s.get("text"))
    loc = d.get("location") or {}
    return {"company": (d.get("company") or {}).get("name", co), "role": d.get("name", ""), "location": ", ".join(x for x in [loc.get("city"), loc.get("country")] if x), "text": text, "questions": [], "cover_letter": "unknown"}


def workable(url: str) -> dict:
    m = re.search(r"apply\.workable\.com/([^/]+)/j/([A-Z0-9]+)", url, re.I)
    if not m:
        raise ValueError("Workable link without account and shortcode")
    acct, code = m.groups()
    d = json.loads(get(f"https://apply.workable.com/api/v2/accounts/{acct}/jobs/{code}"))
    text = "\n\n".join(html_to_text(d.get(k, "")) for k in ("description", "requirements", "benefits") if d.get(k))
    loc = d.get("location") or {}
    return {"company": acct.replace("-", " ").title(), "role": d.get("title", ""), "location": ", ".join(x for x in [loc.get("city"), loc.get("country")] if x), "text": text, "questions": [], "cover_letter": "unknown"}


def workday(url: str) -> dict:
    m = re.search(r"https://([\w-]+)\.(wd\d+)\.myworkdayjobs\.com/(?:[a-z]{2}-[A-Z]{2}/)?([^/]+)/job/(.+?)(?:/apply.*)?$", url.split("?")[0])
    if not m:
        raise ValueError("Workday link not understood")
    tenant, wd, site, path = m.groups()
    api = f"https://{tenant}.{wd}.myworkdayjobs.com/wday/cxs/{tenant}/{site}/job/{path}"
    try:
        d = json.loads(get(api))
    except urllib.error.HTTPError as e:
        if e.code == 403:
            raise Closed("Workday says the job is not available")
        raise
    info = d.get("jobPostingInfo") or {}
    if not info:
        raise Closed("no jobPostingInfo")
    org = (d.get("hiringOrganization") or {}).get("name") or tenant.replace("-", " ").title()
    return {"company": org, "role": info.get("title", ""), "location": info.get("location", ""), "text": html_to_text(info.get("jobDescription", "")), "questions": [], "cover_letter": "unknown", "start_date": info.get("startDate", "")}


def json_ld(url: str) -> dict:
    page = get(url, headers={"Accept": "text/html"})
    for block in re.findall(r'(?is)<script[^>]+application/ld\+json[^>]*>(.*?)</script>', page):
        try:
            data = json.loads(block.strip())
        except json.JSONDecodeError:
            continue
        items = data if isinstance(data, list) else data.get("@graph", [data]) if isinstance(data, dict) else []
        for it in items:
            if isinstance(it, dict) and "JobPosting" in str(it.get("@type")):
                loc = it.get("jobLocation") or {}
                loc = loc[0] if isinstance(loc, list) and loc else loc
                addr = (loc.get("address") or {}) if isinstance(loc, dict) else {}
                org = it.get("hiringOrganization") or {}
                return {"company": org.get("name", "") if isinstance(org, dict) else str(org), "role": it.get("title", ""), "location": ", ".join(x for x in [addr.get("addressLocality"), addr.get("addressCountry") if isinstance(addr.get("addressCountry"), str) else ""] if x), "text": html_to_text(it.get("description", "")), "questions": [], "cover_letter": "unknown", "deadline": it.get("validThrough", "")}
    raise ValueError("no JobPosting data on the page")


SYSTEMS = [
    (r"greenhouse\.io", greenhouse),
    (r"lever\.co", lever),
    (r"ashbyhq\.com", ashby),
    (r"smartrecruiters\.com", smartrecruiters),
    (r"apply\.workable\.com", workable),
    (r"myworkdayjobs\.com", workday),
]


# ------------------------------------------------------------------------------------------- analysis


def language(text: str) -> str:
    ws = re.findall(r"[a-zà-ÿ]+", text.lower()[:4000])
    fr = sum(w in {"le", "la", "les", "des", "une", "vous", "nous", "et", "du", "pour", "avec", "stage"} for w in ws)
    return "fr" if ws and fr / len(ws) > 0.06 else "en"


def cover_letter_from_text(text: str, current: str) -> str:
    if current in ("required", "optional"):
        return current
    t = fold(text)
    if re.search(r"(cover letter|lettre de motivation|motivation letter)[^.\n]{0,60}(required|mandatory|must|obligatoire|indispensable)|(required|must|please)[^.\n]{0,40}(cover letter|lettre de motivation|motivation letter)", t):
        return "required"
    if re.search(r"cover letter|lettre de motivation|motivation letter|letter of motivation", t):
        return "asked"
    return current


REGIONS = [
    ("UK", r"\b(london|united kingdom|uk|england|scotland|edinburgh|manchester|gb)\b"),
    ("Switzerland", r"\b(switzerland|suisse|schweiz|zurich|zürich|geneva|geneve|genève|lausanne|basel)\b"),
    ("US", r"\b(united states|usa|new york|nyc|chicago|boston|san francisco|ny|ca|tx)\b"),
    ("EU", r"\b(france|paris|luxembourg|germany|frankfurt|munich|amsterdam|netherlands|dublin|ireland|madrid|milan|brussels|belgium|spain|italy)\b"),
]


def region_of(location: str) -> str | None:
    found = [r for r, rx in REGIONS if re.search(rx, location or "", re.I)]
    return found[0] if len(found) == 1 else None


def visa(md_path: Path, profile: Path | None, region: str | None = None) -> dict | None:
    tool = REPO / "scripts" / "eligibility.mjs"
    if not profile or not profile.exists() or not tool.exists() or not shutil.which("node"):
        return None
    try:
        p = subprocess.run(["node", str(tool), str(md_path.resolve()), str(profile.resolve()), *(["--region", region] if region else [])], capture_output=True, text=True, timeout=60, cwd=REPO)
        return json.loads(p.stdout) if p.returncode == 0 else {"error": p.stderr.strip()[:200]}
    except Exception as e:  # noqa: BLE001
        return {"error": str(e)[:200]}


def tracker_rows(tracker: Path | None, company: str, link: str) -> dict:
    if not tracker or not tracker.exists():
        return {}
    script = Path(__file__).with_name("tracker.py")
    out = {}
    try:
        p = subprocess.run([sys.executable, str(script), "find", str(tracker), "--company", company], capture_output=True, text=True, timeout=60)
        out["in_tracker"] = json.loads(p.stdout).get("rows", [])
        p = subprocess.run([sys.executable, str(script), "find", str(tracker), "--link", link], capture_output=True, text=True, timeout=60)
        out["same_posting"] = bool(json.loads(p.stdout).get("rows"))
    except Exception:  # noqa: BLE001
        pass
    return out


def safe(name: str) -> str:
    return re.sub(r'[\\/:*?"<>|]+', " ", name).strip()[:80]


def tidy(d: dict) -> dict:
    """Names as the system gives them, without stray spaces ("Point72 ")."""
    for k in ("company", "role", "location"):
        if isinstance(d.get(k), str):
            d[k] = re.sub(r"\s+", " ", d[k]).strip()
    return d


def fetch(url: str) -> dict:
    for pattern, fn in SYSTEMS:
        if re.search(pattern, url):
            try:
                return tidy({"system": fn.__name__, **fn(url)})
            except (ValueError, urllib.error.URLError, json.JSONDecodeError):
                break
    return tidy({"system": "page", **json_ld(url)})


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("link")
    ap.add_argument("--out-dir", type=Path, required=True)
    ap.add_argument("--profile", type=Path)
    ap.add_argument("--tracker", type=Path)
    ap.add_argument("--master", type=Path, help="the master CV (.tex): its roles starting later are compared with the posting's dates")
    a = ap.parse_args()
    if re.search(r"linkedin\.com", a.link, re.I):
        emit({"error": "LinkedIn is never automated. Find the same role on the company's careers site, or ask the user for the description."}, 6)
    try:
        d = fetch(a.link)
    except Closed as e:
        emit({"closed": True, "reason": str(e), "link": a.link}, 4)
    except Exception as e:  # noqa: BLE001
        emit({"error": f"could not read the posting ({type(e).__name__}: {str(e)[:160]}). Read it in the browser.", "link": a.link}, 5)
    d["cover_letter"] = cover_letter_from_text(d["text"], d.get("cover_letter", "unknown"))
    d["language"] = language(d["text"])
    a.out_dir.mkdir(parents=True, exist_ok=True)
    md = a.out_dir / f"{safe(d['company'])} - {safe(d['role'])}.md"
    lines = [f"# {d['role']} - {d['company']}", "", f"URL: {a.link}", f"Company: {d['company']}", f"Role: {d['role']}", f"Location: {d.get('location', '')}", f"Language: {d['language']}", f"Cover letter: {d['cover_letter']}"]
    if d.get("deadline"):
        lines.append(f"Deadline: {d['deadline']}")
    if d.get("questions"):
        lines += ["", "## Form questions"] + [f"- {q['label']}{' (required)' if q['required'] else ''}{' [' + ' / '.join(q['options']) + ']' if q.get('options') else ''}" for q in d["questions"]]
    lines += ["", "## Description", "", d["text"]]
    md.write_text("\n".join(lines) + "\n", encoding="utf-8")
    res = {"file": str(md), "system": d["system"], "company": d["company"], "role": d["role"], "location": d.get("location", ""), "language": d["language"], "cover_letter": d["cover_letter"], "questions": d.get("questions", []), "visa": visa(md, a.profile, region_of(d.get("location", "")))}
    res.update(tracker_rows(a.tracker, d["company"], a.link))
    # The posting's dates against roles the user has signed and not started (cvdates.py).
    res["dates"] = dates_check(md.read_text(encoding="utf-8"), a.master, a.profile, date.today())
    emit(res)


if __name__ == "__main__":
    main()
