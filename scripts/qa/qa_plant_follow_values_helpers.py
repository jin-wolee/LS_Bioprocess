"""Pure helpers of the check `plant_follow_values` of the headless QA of the plant (docs/design/plant_ui.md section 15): what the block of the reactor must read, computed here from the Worker's message and not by the
page's code; what the row of the hold must say of the limit; where a name may break; and whether a pixel has the colour of a pen. No browser here, so pytest runs them (tests/test_qa_plant_follow_values.py); the
check that drives the page is in qa_plant_follow_values.py.
"""
from __future__ import annotations

import json
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

EVALUATION = Path(__file__).resolve().parents[2] / "data" / "scenarios" / "evaluation" / "default.json"

# The feed-in-gap run (seed 1), typed from its plan. U02-D07-1 is drawn at 638,936 s and its run starts at 640,672 s with nothing in between; the reader stands at day 7 09:40 and adds a feed to its reactor.
FED, FED_UNIT, FED_AT, FED_RUN = "U02-D07-1", "U02", 639600, 640672
# U01-D06-1 waits in the lane and its run starts 34.5 min after its draw.
LATE = "U01-D06-1"
# How a unit is written for reading (section 15.2); any other is written as its UCUM code.
UNITS = {"10*6/mL": "×10⁶/mL", "[pH]": ""}
CHROMA = 60  # levels of 255 between the largest and the smallest channel: the inks and the grounds have at most 20, the pens 158 and more


def hold_limit() -> tuple[int, str]:
    """The hold-time limit of the evaluation settings in minutes, and its ledger id, read from the file (no id is typed in this folder)."""
    found = json.loads(EVALUATION.read_text(encoding="utf-8"))["params"]["hold_limit_min"]
    return found["value"], found["ref"]


def figure(value: float) -> str:
    """Three significant digits, whole numbers and figures of a thousand or more as whole numbers, as Results writes a figure."""
    if value == int(value):
        return str(int(value))
    d = Decimal(repr(value))
    if abs(d) >= 1000:
        return str(int(d.quantize(Decimal(1), ROUND_HALF_UP)))
    text = format(d.quantize(Decimal(1).scaleb(d.adjusted() - 2), ROUND_HALF_UP), "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def expected_cells(value: dict, ran: bool) -> list[str]:
    unit = UNITS.get(value["unit"], value["unit"])
    amount = lambda x: f"{figure(x)} {unit}".strip()  # noqa: E731
    if not ran:
        return [amount(value["at_draw"]), "not yet", ""]
    change = value["at_run"] - value["at_draw"]
    return [amount(value["at_draw"]), amount(value["at_run"]), ("+" if change > 0 else "−" if change < 0 else "") + figure(abs(change))]


def reactor_problems(rows: dict[str, list[str]], values: list[dict], ran: bool, where: str) -> list[str]:
    """`rows`: the cells of each row on the page by analyte; `values`: those of the Worker's message; `ran`: whether the first run of the sample has started at the instant."""
    want = {v["analyte"]: expected_cells(v, ran) for v in values}
    problems = [f"{where}: the row of {a} reads {rows.get(a)}, the message gives {cells}" for a, cells in want.items() if rows.get(a) != cells]
    return problems + [f"{where}: a row for {a}, which the message does not have" for a in rows if a not in want]


def over_problems(text: str, hold_s: int, limit: tuple[int, str], where: str) -> list[str]:
    """The English row of the hold: over the limit (its minutes and its ledger id) it names the limit with its entry and the difference in minutes, and within it neither."""
    limit_min, ref = limit
    minutes, over = f"{hold_s / 60:.1f} min", hold_s / 60 - limit_min
    if over <= 0:
        return [] if text == minutes else [f"{where}: the hold reads '{text}', expected '{minutes}'"]
    parts = [f"{minutes}, over the {limit_min} min", ref, f"limit by {over:.1f} min"]
    return [f"{where}: the hold reads '{text}', without '{part}'" for part in parts if part not in text]


def broken_words(names: list[dict]) -> list[str]:
    """`names`: the text of each name and its lines as drawn. A line may end after an underscore, or at the end of the name."""
    return ["|".join(n["lines"]) for n in names if any(not line.endswith("_") for line in n["lines"][:-1])]


def coloured(pixels: list) -> int:
    """How many pixels have the colour of a pen and not one of an ink or a ground."""
    return sum(1 for p in pixels if max(p) - min(p) > CHROMA)


def outside(box: dict, frame: dict) -> bool:
    return box["x"] < frame["x"] or box["y"] < frame["y"] or box["x"] + box["width"] > frame["x"] + frame["width"] or box["y"] + box["height"] > frame["y"] + frame["height"]
