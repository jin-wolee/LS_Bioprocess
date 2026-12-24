"""Pure helpers of the check `plant_layout` of the headless QA of the plant (docs/design/plant_ui.md section 13): how much of the window the interface takes, how many rows the header has, what the keyboard
reaches. No browser here, so pytest runs them (tests/test_qa_plant_layout.py); the check that drives the page is in qa_plant_layout.py.
"""
from __future__ import annotations

# The most of what is under the header that the interface may take at 1440 by 900 at the first paint: the rail is 19 rem of 90 (21%) and a bar of one row about 6%, 26% together. A second row of the bar or a card
# over the scene is over the limit.
COVER_LIMIT = 0.30
# The same with the rail closed to its strip (3 rem of 90) and the bar as it was: 10%, with the same room for one more line.
STRIP_LIMIT = 0.13
# Two controls are in one row when the middles of their boxes are within this many pixels.
ROW_SLACK = 10.0
# What the keyboard must reach, in this order: the header, the rail, the bar. (The scene is a picture; its objects are the list under it.)
HEADER = ["#nav-home", "#nav-plant", "#nav-notes", "#site-link", "#lang-toggle", "#theme-select"]
RAIL = ["[data-sheet-toggle]", "[data-plant-hud=lens] > summary", "[data-lens-option]", *(f"[data-plant-hud={name}] > summary" for name in ("place", "actions", "truth", "legend", "keys", "check")), "[data-tour-start]"]
BAR = ["[data-time=play]", "[data-time=scrub]", "[data-action=add_feed]", "[data-action=more]"]


def rows_of(centres: list[float], slack: float = ROW_SLACK) -> int:
    """How many rows controls stand in, from the vertical middles of their boxes: a middle more than `slack` below the first of its row begins another."""
    rows, first = 0, None
    for y in sorted(centres):
        if first is None or y - first > slack:
            rows, first = rows + 1, y
    return rows


def share(covered: list[bool]) -> float:
    """The share of the sample points where something other than the scene is on top."""
    if not covered:
        raise ValueError("no point was sampled")
    return covered.count(True) / len(covered)


def first_paint_problems(scroll_y: float, centres: list[float], covered: list[bool], centre: list[bool], limit: float = COVER_LIMIT) -> list[str]:
    """At the first paint: the page is at its top, the header is one row, the interface takes at most `limit` of what is under it and nothing of its middle third."""
    problems = []
    if scroll_y != 0:
        problems.append(f"the page is scrolled {scroll_y:.0f} px down at the first paint")
    if rows_of(centres) != 1:
        problems.append(f"the header has {rows_of(centres)} rows")
    if share(covered) > limit:
        problems.append(f"the interface takes {share(covered):.0%} of what is under the header, over {limit:.0%}")
    if any(centre):
        problems.append(f"{share(centre):.0%} of the middle of the scene is covered")
    return problems


def bar_problems(boxes: list[dict], where: str) -> list[str]:
    """The parts of the bar (play and the steps, the speeds, the slider, the actions) stand in one row and none runs into the next."""
    problems = [f"{where}: the bar has {rows_of([b['y'] + b['h'] / 2 for b in boxes])} rows"] if rows_of([b["y"] + b["h"] / 2 for b in boxes]) != 1 else []
    ordered = sorted(boxes, key=lambda b: b["x"])
    return problems + [f"{where}: {a['name']} runs {a['x'] + a['w'] - b['x']:.0f} px into {b['name']}" for a, b in zip(ordered, ordered[1:]) if a["x"] + a["w"] > b["x"] + 0.5]


def phone_problems(scroll_y: float, centres: list[float], scene: dict | None, width: int) -> list[str]:
    """On a phone: the page is at its top, the header is one row, and the scene that is in view is at least as tall as the screen is wide."""
    problems = first_paint_problems(scroll_y, centres, [False], [False])
    if scene is None:
        return problems + ["there is no scene"]
    if scene["h"] < width:
        problems.append(f"the scene is {scene['h']:.0f} px tall, under the width of the screen ({width} px)")
    return problems


def archivo_problems(home: list[str], entered: list[str], faces: list[dict]) -> list[str]:
    """Home asks for one file of Archivo, the latin one, once; entering the plant does not ask for it again; and the page has set text in it. `home` and `entered` are the font files asked for in each part."""
    asked, again = ([f for f in files if f.startswith("archivo")] for files in (home, entered))
    problems = [] if len(asked) == 1 and asked[0].startswith("archivo-latin-") and not asked[0].startswith("archivo-latin-ext") else [f"Home asked for the Archivo files {asked}, expected the latin one, once"]
    if again:
        problems.append(f"entering the plant asked for {again} again")
    if not any(f["family"] == "Archivo" and f["status"] == "loaded" for f in faces):
        problems.append("no text of the plant is set in the page's own Archivo")
    return problems


def reach_problems(reached: list[str], wanted: list[str]) -> list[str]:
    """Every selector of `wanted` was met by Tab, and for the first time in the order given."""
    missing = [w for w in wanted if w not in reached]
    problems = [f"Tab does not reach {w}" for w in missing]
    order = [reached.index(w) for w in wanted if w in reached]
    return problems + (["Tab meets the controls out of order: " + ", ".join(sorted((w for w in wanted if w in reached), key=reached.index))] if order != sorted(order) else [])
