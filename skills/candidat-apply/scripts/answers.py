#!/usr/bin/env python3
"""Check the written answers of an application against the master CV, the profile and the posting.

    python answers.py written-answers.md --master master.tex --profile profile.json [--posting job-posting.md]
                      [--company "Company"] [--rules cv-rules.json]

written-answers.md holds one section per question, its exact wording as the title, then an optional limit line, then
the answer as it will be pasted:

    ## In 300 words or less, why are you interested in this programme?
    Limit: 300 words
    Capula's macro and relative-value funds ...

Per answer, as JSON (`fix`: must change; `review`: change, or keep for a reason you can give):
- placeholders and text between brackets ("[...]", "<...>", "e.g."), copied from an example or a prompt: never a fact;
- numbers that neither the master CV nor the profile holds;
- claims about the user that no source holds: what they don't have or never did ("I do not have a personal
  portfolio"), or personal facts such as a trading account or a portfolio that the master and profile never mention;
- the limit of the question (words or characters), and over 150 words when no limit is given;
- generic phrasing, and for "why us / why this role" questions, no element of the posting or of the company.

Exit codes: 0 nothing to fix, 1 something to fix, 2 bad input.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cvfacts import check_rules, fact_check, load_rules, terms  # noqa: E402
from cvlib import emit, fold  # noqa: E402

LIMIT_LINE = re.compile(r"^\s*(limit|limite)\s*:\s*(\d+)\s*(words?|mots?|characters?|caract\w*|chars?)\s*$", re.I)
WORD_LIMIT = re.compile(r"(\d+)\s*(?:words?|mots)\s*(?:or (?:less|fewer)|max(?:imum)?|maximum|au plus|ou moins)|(?:max(?:imum)?|up to|no more than|at most|au plus|maximum de)\s*(?:of\s*)?(\d+)\s*(?:words?|mots)|\((\d+)\s*(?:words?|mots)\)", re.I)
CHAR_LIMIT = re.compile(r"(\d[\d,. ]*)\s*(?:characters?|chars?|caract[eè]res?)", re.I)
PLACEHOLDER = re.compile(r"\[[^\]\n]{0,80}\]|<[^<>\n]{1,60}>|\b(?:TODO|TBD|XXX+|lorem ipsum)\b|\be\.g\.,? \[|\bfor example: \[|\b(?:Your|Votre) (?:name|nom|company|entreprise)\b", re.I)
# The user saying what they lack or never did: true only when a source says so.
NEGATIVE = re.compile(
    r"\b(?:i|we)\s+(?:do not|don't|did not|didn't|have not|haven't|has not|never|cannot|can't|am not|was not|wasn't)\s+(?:yet\s+|really\s+|personally\s+)?"
    r"(?:have|had|hold|held|own|owned|manage|managed|trade|traded|use|used|speak|know|invest|invested|work|worked|run|ran|been|got|gained|built|done|participate|participated|lead|led)\b"
    r"|\bi have (?:no|never had|not had)\b|\bi lack\b|\bi(?:'m| am) not (?:familiar|experienced)\b"
    r"|\bje n'?\s?ai (?:pas|jamais|aucun\w*)\b|\bje ne (?:poss[eè]de|g[eè]re|parle|connais|dispose|pratique|travaille)\w* (?:pas|aucun\w*|jamais)\b",
    re.I,
)
# Personal facts a CV rarely holds: said only when the master or the profile says it.
PERSONAL = re.compile(
    r"\b(?:personal|family|own|my)\s+(?:investment\s+)?(?:portfolio|brokerage|trading account|investments?|savings)\b|\bbrokerage account\b|"
    r"\b(?:trading|investing|invest)\s+(?:on|with|through)\s+(?:my|a)\b|\bi (?:trade|invest)\b|\bportefeuille (?:personnel|familial)\b|\bcompte[- ]titres\b|\bcompte de courtage\b|\bPEA\b",
    re.I,
)
PERSONAL_WORDS = ("portfolio", "brokerage", "trading account", "invest", "portefeuille", "courtage", "compte-titres", "compte titres", "pea")
GENERIC = [
    "passionate about", "i have always been", "fast-paced environment", "fast paced environment", "dynamic environment", "team player",
    "unique opportunity", "perfect fit", "great fit", "excellent communication skills", "strong work ethic", "i believe i would be",
    "leverage my skills", "hit the ground running", "eager to learn", "i am confident that", "make a difference", "world-class",
    "je suis passionne", "environnement dynamique", "esprit d'equipe", "je suis convaincu", "opportunite unique", "motive et rigoureux",
]
WHY = re.compile(r"\bwhy\b|\binterest(?:ed)?\b|\bmotivat\w*\b|\bwhat (?:would|will|can) you bring\b|\bwhat attracts\b|\bpourquoi\b|\bmotivation\b|\bint[eé]ress\w*\b", re.I)


def parse(text: str) -> list[dict]:
    """Sections of written-answers.md: {question, limit, answer}."""
    out = []
    for block in re.split(r"^##\s+", text, flags=re.M)[1:]:
        title, _, body = block.partition("\n")
        lines = body.strip("\n").split("\n")
        limit = None
        if lines and LIMIT_LINE.match(lines[0]):
            m = LIMIT_LINE.match(lines[0])
            limit = (int(m.group(2)), "chars" if fold(m.group(3)).startswith(("char", "caract")) else "words")
            lines = lines[1:]
        out.append({"question": title.strip(), "limit": limit, "answer": "\n".join(lines).strip()})
    return out


def limit_of(question: str) -> tuple[int, str] | None:
    m = WORD_LIMIT.search(question)
    if m:
        return int(next(g for g in m.groups() if g)), "words"
    m = CHAR_LIMIT.search(question)
    if m:
        return int(re.sub(r"\D", "", m.group(1))), "chars"
    return None


def sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", text) if s.strip()]


def personal_notes(profile: Path) -> str:
    """The profile's own facts for written answers (answers.personalTrading, answers.personalFacts), folded."""
    try:
        answers = json.loads(profile.read_text(encoding="utf-8")).get("answers") or {}
    except (OSError, ValueError, AttributeError):
        return ""
    parts = [answers.get(k) for k in ("personalTrading", "personalFacts")]
    return fold(" ".join(" ".join(p) if isinstance(p, list) else str(p) for p in parts if p))


NEGATION = re.compile(r"\b(no|not|never|none|don't|do not|pas|jamais|aucun\w*|sans)\b")


def negative_known(sentence: str, notes: str) -> bool:
    """A negative claim the profile's notes make too: a negation there and a long word in common."""
    if not notes or not NEGATION.search(notes):
        return False
    words = {w for w in re.findall(r"[a-z]{6,}", fold(sentence))}
    return any(w in notes for w in words)


def check_answer(item: dict, sources: str, master: Path, profile: Path, posting: Path | None, company: str, rules: dict, notes: str = "") -> dict:
    question, answer = item["question"], item["answer"]
    fix, review = [], []
    if not answer:
        return {"question": question, "words": 0, "fix": ["Empty answer."], "review": []}
    words = len(re.findall(r"\w+(?:['’-]\w+)*", answer))
    limit = item["limit"] or limit_of(question)
    if limit and limit[1] == "words" and words > limit[0]:
        fix.append(f"{words} words: the question allows {limit[0]}.")
    if limit and limit[1] == "chars" and len(answer) > limit[0]:
        fix.append(f"{len(answer)} characters: the question allows {limit[0]}.")
    if not limit and words > 150:
        review.append(f"{words} words with no limit asked: 150 at most is the default.")
    for p in sorted(set(m.group(0) for m in PLACEHOLDER.finditer(answer))):
        fix.append(f"Placeholder or text between brackets: {p!r}. An example or a slot from a prompt is never a fact: write the real answer or ask the user.")
    with tempfile.TemporaryDirectory(prefix="answer-") as tmp:
        f = Path(tmp) / "answer.txt"
        f.write_text(answer, encoding="utf-8")
        facts = fact_check(f, master, [profile], posting, {})
    for n in facts["new_numbers"]:
        fix.append(f"Number not in the master CV or the profile: {n}.")
    if facts["new_terms"]:
        review.append(f"Terms not in the master, profile or posting: {', '.join(facts['new_terms'])}. Remove any that claims a skill or fact the user doesn't have.")
    known = fold(sources)
    for s in sentences(answer):
        fs = fold(s)
        if NEGATIVE.search(s) and fs not in known and not negative_known(s, notes):
            fix.append(f"Claim about what the user lacks or never did: {s!r}. Only when profile.json or the master says it; otherwise ask the user once and save the answer in profile.json (answers.personalFacts).")
        elif PERSONAL.search(s) and not any(w in known for w in PERSONAL_WORDS if w in fs):
            fix.append(f"Personal fact no source holds: {s!r}. Ask the user once and save it in profile.json (answers.personalTrading or answers.personalFacts).")
    for phrase in GENERIC:
        if phrase in fold(answer):
            review.append(f"Generic phrase: {phrase!r}. Say something only this application could say.")
    if WHY.search(question):
        own = facts["terms_from_posting"] + [t for t in terms(answer) if posting and fold(t) in fold(posting.read_text(encoding="utf-8", errors="replace"))]
        if company and fold(company.split()[0]) not in fold(answer):
            review.append(f"The answer never names {company}.")
        if posting and not own:
            review.append("No element of the posting (team, desk, strategy, product, programme, office): name what is specific to this role.")
    for h in check_rules(None, answer, rules, "letter"):
        fix.append(f"House rule: {json.dumps(h, ensure_ascii=False)}")
    return {"question": question[:160], "words": words, "limit": f"{limit[0]} {limit[1]}" if limit else None, "fix": fix, "review": review}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("answers", type=Path)
    ap.add_argument("--master", type=Path, required=True)
    ap.add_argument("--profile", type=Path, required=True)
    ap.add_argument("--posting", type=Path)
    ap.add_argument("--company", default="")
    ap.add_argument("--rules", type=Path)
    a = ap.parse_args()
    if not a.answers.exists():
        emit({"error": f"no file {a.answers}"}, 2)
    items = parse(a.answers.read_text(encoding="utf-8"))
    if not items:
        emit({"error": "no '## <question>' section in the file"}, 2)
    sources = "\n".join(p.read_text(encoding="utf-8", errors="replace") for p in (a.master, a.profile) if p.exists())
    rules = load_rules(a.master, a.rules)
    notes = personal_notes(a.profile)
    results = [check_answer(i, sources, a.master, a.profile, a.posting, a.company, rules, notes) for i in items]
    fixes = sum(len(r["fix"]) for r in results)
    emit({"answers": results, "fix": fixes, "review": sum(len(r["review"]) for r in results)}, 1 if fixes else 0)


if __name__ == "__main__":
    main()
