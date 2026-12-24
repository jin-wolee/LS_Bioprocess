"""Pure helpers of the check `lab_look` of the headless QA of the lab (docs/design/lab_ui.md section 31): one look with the explainer and the plant. What the page says about itself is read by LOOK_JS and
HEADER_JS (qa_lab_look.py); here are the rules it is held to. No browser, so pytest runs them (tests/test_qa_lab_look.py), each with a planted defect.
"""
from __future__ import annotations

from qa_plant_layout_helpers import rows_of

TEXT_FACE = "Archivo"
MONO_FACE = "IBM Plex Mono"
NEUTRALS = ("bg", "surface-2", "fg", "fg-2", "line", "line-2")
STATES = ("pen1", "pen2", "ok", "warn", "dev")
TOKENS = NEUTRALS + STATES
# What is a literal wherever it stands (an id, the name of a field, a flag or a record, a stamp, a seed) and so must be in the mono face.
LITERALS = ("main code", "main .ref-id", "main .input-name", "main .flag-name", "main .lg-svg text:not([data-i18n])", "main #scenario", "main #seeds", "main #share-link", "main .result > .facts dd > [data-label]", "main .cmp-table thead [data-label]",
            "main .lg-column h3 [data-label]", "main [data-table=samples] tbody td:first-child", "main .bo-list [data-label]:first-child")
MAX_SIDES = 2  # a border on three or four sides is a frame
HEADER_SLACK = 1  # px between the place or the height of a part of the header here and on the plant: the rounding of a line of text


def first_family(stack: str) -> str:
    return stack.split(",")[0].strip().strip("\"'")


def family_problems(texts: list[dict]) -> list[str]:
    """Every text is in one of the two faces; a literal is in the mono face; what is no literal and stands in a sentence, a heading, a label or a button (`words`) is in the text face."""
    problems = []
    for t in texts:
        face = first_family(t["family"])
        if face not in (TEXT_FACE, MONO_FACE):
            problems.append(f"{t['sel']} '{t['text']}' is in {face}")
        elif t["literal"] and face != MONO_FACE:
            problems.append(f"the literal {t['sel']} '{t['text']}' is in {face}")
        elif t["words"] and not t["literal"] and face != TEXT_FACE:
            problems.append(f"{t['sel']} '{t['text']}' is text and is in {face}")
        if t["caps"]:
            problems.append(f"{t['sel']} '{t['text']}' is set in capitals or spaced out")
    if not any(t["literal"] for t in texts):
        problems.append("no literal was found on the screen: the check looked at nothing")
    return problems


def box_problems(boxes: list[dict], page_ground: list[int]) -> list[str]:
    """The four rules of section 31.4 for each container: no shadow, no round corner, no frame, no ground of its own. A control may have a border and corners of 3 px at most, and no shadow either."""
    problems = []
    for b in boxes:
        if b["shadow"]:
            problems.append(f"{b['sel']} has a shadow")
        if b["control"]:
            if b["radius"] > 3:
                problems.append(f"the control {b['sel']} has corners of {b['radius']:g} px")
            continue
        if b["radius"] > 0:
            problems.append(f"{b['sel']} has corners of {b['radius']:g} px and is no control")
        if b["sides"] > MAX_SIDES:
            problems.append(f"{b['sel']} has a frame ({b['sides']} sides)")
        if b["ground"] is not None and list(b["ground"]) != list(page_ground):
            problems.append(f"{b['sel']} has a ground of its own (rgb {tuple(b['ground'])})")
    return problems


def colour_problems(colours: list[dict], tokens: dict[str, list[int]]) -> list[str]:
    """Every colour the page draws with is the value of a token in the theme on view, so what is not neutral is a state."""
    missing = [name for name in TOKENS if not tokens.get(name)]
    if missing:
        return [f"the page has no token --{name}" for name in missing]
    known = {tuple(rgb) for rgb in tokens.values()}
    return [f"{c['sel']} {c['what']} is rgb {tuple(c['rgb'])}, the value of no token" for c in colours if tuple(c["rgb"]) not in known]


def state_names(colours: list[dict], tokens: dict[str, list[int]]) -> set[str]:
    """The states a screen shows, by the names of their tokens."""
    seen = {tuple(c["rgb"]) for c in colours}
    return {name for name in STATES if tokens.get(name) and tuple(tokens[name]) in seen}


def heading_problems(headings: list[str]) -> list[str]:
    """One h1, and it is the first heading of the screen."""
    problems = [] if headings.count("H1") == 1 else [f"the screen has {headings.count('H1')} headings of the first level"]
    return problems + ([] if headings[:1] == ["H1"] else [f"the first heading of the screen is {headings[0] if headings else 'missing'}"])


def part_look(p: dict) -> str:
    return f"{p['top']} px down, {p['height']} px high, {p['size']} {p['face']}" if p["shown"] else "not shown"


def same_part(a: dict, b: dict) -> bool:
    """A part of the header looks as it does on the plant: shown or not, in its place and height to the rounding of a line, in the same size and face. (Its width is its text's: the link of the screen on view is bolder.)"""
    if not a["shown"] or not b["shown"]:
        return a["shown"] == b["shown"]
    return (a["size"], a["face"]) == (b["size"], b["face"]) and all(abs(a[k] - b[k]) <= HEADER_SLACK for k in ("top", "height"))


def header_problems(here: dict, plant: dict) -> list[str]:
    """One row; the parts of the plant's header with their state, place, height and size of text; the screen on view is in the part of the row that shows."""
    problems = []
    if rows_of(here["centres"]) != 1:
        problems.append(f"the header has {rows_of(here['centres'])} rows")
    if here["height"] != plant["height"]:
        problems.append(f"the header is {here['height']} px high, the plant's {plant['height']} px")
    if [p["part"] for p in here["parts"]] != [p["part"] for p in plant["parts"]]:
        problems.append(f"the header has the parts {[p['part'] for p in here['parts']]}, the plant's {[p['part'] for p in plant['parts']]}")
    else:
        problems += [f"{a['part']} in the header is {part_look(a)}, on the plant {part_look(b)}" for a, b in zip(here["parts"], plant["parts"]) if not same_part(a, b)]
    if not here["current_shown"]:
        problems.append("the screen on view is not in the part of the navigation that shows")
    return problems


def look_problems(facts: dict) -> list[str]:
    """What is wrong with the look of one screen (without its header and its contrast, which need the plant's header and the contrast sweep)."""
    problems = family_problems(facts["texts"]) + box_problems(facts["boxes"], facts["tokens"].get("bg") or []) + colour_problems(facts["colours"], facts["tokens"]) + heading_problems(facts["headings"])
    return problems + ([f"the page is {facts['overflow']} px wider than the window"] if facts["overflow"] > 0 else [])
