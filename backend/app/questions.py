"""Question set validation and answer grading.

A question set is plain JSON so it can be designed in the browser, exported, imported and shipped as a built-in set.
Every question has a ``type``; each type knows how to validate itself, which answers it accepts from a phone, and how
to grade them. To add a question format, add an entry to ``TYPES`` (and the matching editor/phone UI in the frontend).
"""

from __future__ import annotations

import copy
import math
import random
import re
import unicodedata
from typing import Any

MAX_QUESTIONS = 300
MAX_PROMPT = 400
MAX_CHOICE = 120
MAX_CHOICES = 6
MAX_FREE_TEXT = 80

# Settings a question may override; anything else in a question's "settings" is ignored.
QUESTION_OVERRIDES = ("timeLimit", "points", "speedBonus", "allowAnswerChange", "shuffleChoices", "closestWins")

TRUE_FALSE = ["True", "False"]


class SetError(ValueError):
    pass


def _text(value: Any, field: str, limit: int, required: bool = True) -> str:
    if value is None:
        value = ""
    if not isinstance(value, (str, int, float)):
        raise SetError(f"{field} must be text")
    text = re.sub(r"\s+", " ", str(value)).strip()
    if required and not text:
        raise SetError(f"{field} is empty")
    return text[:limit]


def _number(value: Any, field: str) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise SetError(f"{field} must be a number") from None
    if not math.isfinite(number):
        raise SetError(f"{field} must be a finite number")
    return number


def normalize_question(raw: Any, index: int) -> dict:
    """Validate one question and return a clean copy with only known fields."""
    if not isinstance(raw, dict):
        raise SetError(f"Question {index + 1} is not an object")
    where = f"Question {index + 1}"
    qtype = raw.get("type", "multiple_choice")
    if qtype not in TYPES:
        raise SetError(f"{where}: unknown type {qtype!r}")
    q: dict[str, Any] = {
        "id": _text(raw.get("id") or f"q{index + 1}", f"{where} id", 64),
        "type": qtype,
        "prompt": _text(raw.get("prompt"), f"{where} prompt", MAX_PROMPT),
    }
    for field, limit in (("explanation", 600), ("category", 40), ("difficulty", 20), ("image", 1000), ("source", 200)):
        if raw.get(field):
            q[field] = _text(raw[field], f"{where} {field}", limit, required=False)
    if q.get("image") and not re.match(r"^https://", q["image"]):
        del q["image"]

    settings = {}
    src = dict(raw.get("settings") or {})
    for key in ("timeLimit", "points"):
        if raw.get(key) is not None:
            src[key] = raw[key]
    for key in QUESTION_OVERRIDES:
        if src.get(key) is None:
            continue
        if key == "timeLimit":
            settings[key] = int(min(600, max(5, _number(src[key], f"{where} time limit"))))
        elif key == "points":
            settings[key] = int(min(100000, max(0, _number(src[key], f"{where} points"))))
        else:
            settings[key] = bool(src[key])
    if settings:
        q["settings"] = settings

    TYPES[qtype]["normalize"](q, raw, where)
    return q


def _norm_choices(q: dict, raw: dict, where: str) -> None:
    choices = raw.get("choices")
    if not isinstance(choices, list) or not 2 <= len(choices) <= MAX_CHOICES:
        raise SetError(f"{where}: needs 2 to {MAX_CHOICES} choices")
    q["choices"] = [_text(c, f"{where} choice {i + 1}", MAX_CHOICE) for i, c in enumerate(choices)]


def _norm_correct(q: dict, raw: dict, where: str, count: int) -> None:
    correct = raw.get("correct")
    if isinstance(correct, int):
        correct = [correct]
    if not isinstance(correct, list) or not correct:
        raise SetError(f"{where}: mark at least one correct answer")
    out = sorted({int(c) for c in correct})
    if any(c < 0 or c >= count for c in out):
        raise SetError(f"{where}: correct answer is out of range")
    q["correct"] = out


def _normalize_mc(q: dict, raw: dict, where: str) -> None:
    _norm_choices(q, raw, where)
    _norm_correct(q, raw, where, len(q["choices"]))


def _normalize_poll(q: dict, raw: dict, where: str) -> None:
    _norm_choices(q, raw, where)


def _normalize_tf(q: dict, raw: dict, where: str) -> None:
    correct = raw.get("correct")
    if isinstance(raw.get("answer"), bool):
        correct = [0 if raw["answer"] else 1]
    q["choices"] = list(TRUE_FALSE)
    _norm_correct(q, {"correct": correct}, where, 2)
    if len(q["correct"]) != 1:
        raise SetError(f"{where}: true/false needs exactly one answer")


def _normalize_free(q: dict, raw: dict, where: str) -> None:
    accepted = raw.get("accepted")
    if isinstance(accepted, str):
        accepted = [accepted]
    if not isinstance(accepted, list):
        raise SetError(f"{where}: list the accepted answers")
    out = []
    for a in accepted:
        text = _text(a, f"{where} accepted answer", MAX_FREE_TEXT, required=False)
        if text and normalize_text(text) not in {normalize_text(x) for x in out}:
            out.append(text)
    if not out:
        raise SetError(f"{where}: list the accepted answers")
    q["accepted"] = out[:30]
    q["fuzzy"] = bool(raw.get("fuzzy", True))


def _normalize_numeric(q: dict, raw: dict, where: str) -> None:
    q["answer"] = _number(raw.get("answer"), f"{where} answer")
    q["tolerance"] = abs(_number(raw.get("tolerance", 0) or 0, f"{where} tolerance"))
    if raw.get("unit"):
        q["unit"] = _text(raw["unit"], f"{where} unit", 30, required=False)


def normalize_set(raw: Any) -> dict:
    if not isinstance(raw, dict):
        raise SetError("Question set must be an object")
    questions = raw.get("questions")
    if not isinstance(questions, list) or not questions:
        raise SetError("The set has no questions")
    if len(questions) > MAX_QUESTIONS:
        raise SetError(f"A set can have at most {MAX_QUESTIONS} questions")
    fmt = raw.get("format") or "sequence"
    if fmt not in FORMATS:
        raise SetError(f"Unknown format {fmt!r}")
    out = {
        "id": _text(raw.get("id") or "custom", "Set id", 64),
        "title": _text(raw.get("title") or "Trivia", "Set title", 80),
        "description": _text(raw.get("description"), "Set description", 300, required=False),
        "format": fmt,
        "questions": [normalize_question(q, i) for i, q in enumerate(questions)],
    }
    if isinstance(raw.get("settings"), dict):
        out["settings"] = raw["settings"]
    pool = raw.get("pool")
    if fmt == "board" and isinstance(pool, dict):
        try:
            out["pool"] = {"categories": max(1, min(10, int(pool.get("categories", 6))))}
        except (TypeError, ValueError):
            raise SetError("pool.categories must be a number") from None
    seen: set[str] = set()
    for i, q in enumerate(out["questions"]):
        if q["id"] in seen:
            q["id"] = f"{q['id']}~{i}"
        seen.add(q["id"])
    if fmt == "board":
        build_board(out["questions"])
        if "pool" not in out and len(out["questions"]) > MAX_BOARD:
            raise SetError(f"A board can have at most {MAX_BOARD} tiles")
    return out


FORMATS = ("sequence", "board")


def deal_board(qset: dict, rng: random.Random | None = None) -> dict:
    """A pool board holds several questions per category and point value. Deal a fresh board for one game: a random
    pick of categories, then one random question for each point value in each of them."""
    pool = qset.get("pool")
    if qset.get("format") != "board" or not pool:
        return qset
    rng = rng or random.Random()
    by_cat: dict[str, dict[int, list[dict]]] = {}
    for q in qset["questions"]:
        points = (q.get("settings") or {}).get("points", 100)
        by_cat.setdefault(q.get("category") or "Misc", {}).setdefault(points, []).append(q)
    names = list(by_cat)
    rng.shuffle(names)
    picked = []
    for name in names[: pool["categories"]]:
        for points in sorted(by_cat[name]):
            picked.append(copy.deepcopy(rng.choice(by_cat[name][points])))
    dealt = {k: v for k, v in qset.items() if k != "pool"}
    dealt["questions"] = picked
    build_board(picked)
    return dealt
MAX_BOARD = 64


def build_board(questions: list[dict]) -> list[dict]:
    """Group questions into category columns, cheapest tile first.

    Questions without points get 100, 200, ... by their position in the column (stored on the question).
    """
    columns: dict[str, list[int]] = {}
    for i, q in enumerate(questions):
        columns.setdefault(q.get("category") or "Misc", []).append(i)
    board = []
    for name, indexes in columns.items():
        for row, i in enumerate(indexes):
            settings = questions[i].setdefault("settings", {})
            settings.setdefault("points", 100 * (row + 1))
        indexes.sort(key=lambda i: questions[i]["settings"]["points"])
        board.append({"name": name, "tiles": indexes})
    return board


# ---------------------------------------------------------------- answers

def parse_answer(q: dict, value: Any) -> Any:
    """Turn a phone's submitted value into the stored answer, or raise ValueError."""
    qtype = q["type"]
    if qtype in ("multiple_choice", "true_false", "poll"):
        if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value < len(q["choices"]):
            raise ValueError("Pick one of the choices")
        return value
    if qtype == "free_text":
        text = re.sub(r"\s+", " ", str(value or "")).strip()[:MAX_FREE_TEXT]
        if not text:
            raise ValueError("Type an answer")
        return text
    if qtype == "numeric":
        if isinstance(value, str):
            value = value.replace(",", "").strip()
        try:
            number = float(value)
        except (TypeError, ValueError):
            raise ValueError("Enter a number") from None
        if not math.isfinite(number) or abs(number) > 1e15:
            raise ValueError("Enter a number")
        return number
    raise ValueError("Unknown question type")


_ARTICLES = re.compile(r"^(the|a|an)\s+")


def normalize_text(text: str) -> str:
    text = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode().lower()
    text = text.replace("&", " and ")
    text = re.sub(r"[^a-z0-9.\s]", " ", text)
    text = re.sub(r"(?<!\d)\.|\.(?!\d)", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return _ARTICLES.sub("", text)


def _distance(a: str, b: str, limit: int) -> int:
    if abs(len(a) - len(b)) > limit:
        return limit + 1
    # Optimal string alignment: insert, delete, substitute, or swap two neighbours each cost 1.
    rows = [list(range(len(b) + 1))]
    for i in range(1, len(a) + 1):
        row = [i] + [0] * len(b)
        for j in range(1, len(b) + 1):
            cost = a[i - 1] != b[j - 1]
            row[j] = min(rows[-1][j] + 1, row[j - 1] + 1, rows[-1][j - 1] + cost)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                row[j] = min(row[j], rows[-2][j - 2] + 1)
        rows.append(row)
    return rows[-1][-1]


def free_text_matches(q: dict, answer: str) -> bool:
    given = normalize_text(answer)
    if not given:
        return False
    for accepted in q["accepted"]:
        target = normalize_text(accepted)
        if given == target or given.replace(" ", "") == target.replace(" ", ""):
            return True
        if q.get("fuzzy", True) and not re.search(r"\d", target):
            limit = 0 if len(target) < 4 else 1 if len(target) < 9 else 2
            if limit and _distance(given, target, limit) <= limit:
                return True
    return False


def format_number(value: float) -> str:
    if value == int(value) and abs(value) < 1e15:
        if 1000 <= abs(value) < 10000:  # years and other 4-digit numbers read better without a comma
            return str(int(value))
        return f"{int(value):,}"
    return f"{value:,.6g}"


TYPES: dict[str, dict[str, Any]] = {
    "multiple_choice": {"normalize": _normalize_mc, "scored": True},
    "true_false": {"normalize": _normalize_tf, "scored": True},
    "free_text": {"normalize": _normalize_free, "scored": True},
    "numeric": {"normalize": _normalize_numeric, "scored": True},
    "poll": {"normalize": _normalize_poll, "scored": False},
}
