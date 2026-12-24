"""Pure helpers of the check `plant_follow` of the headless QA of the plant (docs/design/plant_ui.md section 14): what the rail must say of a followed sample at an instant and which pens its path must have,
computed here from the plan the page received by the rules of the design (not by the page's code), and the verdicts on the three findings of batch 1: the ground, the names in a small scene, the vessels. No
browser here, so pytest runs them (tests/test_qa_plant_follow.py); the check that drives the page is in qa_plant_follow.py.
"""
from __future__ import annotations

from qa_plant_helpers import clock_reading

# The run and the sample of the explainer's first door and of the guided scene, and its instants, typed from docs/design/single_sample_trace.md: drawn at 899,841 s, its reactor fed at 900,000 s, its run from
# 900,887 s to 901,157 s.
RUN = "scenario=sc03_feed_in_gap&arch=a_manual,b_lims_lite,c_context&seed=1&schema=1"
SAMPLE = "U03-D10-2"
DRAWN, FEED, RUN_START, MEASURED = 899841, 900000, 900887, 901157
# On its way: day 10 at 10:05, the tube on the carrier, so the list of the tubes has it (a whole minute, as the scrubber is). After: day 10 at 10:22, the tube off the floor and the whole path drawn.
ON_THE_WAY, AFTER = 900300, 901320
# The events that move the process context of a vessel (contextAsOf: the feeds counted and the phase), and the word the rail has for each.
EVENT_WORDS = {"feed": "feed", "temperature_shift": "temperature shift", "harvest": "harvest"}
# What an English sentence of a record must hold for each thing the record can do (section 14.3): the clock it joined by, and what it says of the state.
SENTENCES = {
    "before": ["sampled_at", "before", "came from"], "own": ["sampled_at", "came from"], "after": ["measured_at", "after", "never saw"], "same": ["measured_at", "nothing changed", "came from"],
    "no_row": ["no row"], "no_result": ["no result yet"], "no_offer": ["no result"], "pending": ["not arrived"],
}
# WCAG 2 asks 3 to 1 of a graphic that must be understood (success criterion 1.4.11). The head plate of a vessel is that graphic; with the camera brought to a vessel it fills more than a tenth of the box the check
# looks at (60 by 40 pixels in the middle of the view, where the plate stands), and a pale plate none of it.
VESSEL_CONTRAST = 3.0
VESSEL_SHARE = 0.10
# The colour of the floor in each theme (scene_colours.ts), which the light of the day leaves as it is (99%), and how far a pixel may be from it (levels of 255: the rounding of the light and of the clear colour).
FLOOR = {"light": (241, 244, 243), "dark": (26, 36, 38)}
GROUND_SLACK = 3
# Pixels between two names on one line: with less they read as one word ("AN-1AN-2").
APART = 4


def link(t: int | None = None, follow: str | None = SAMPLE) -> str:
    return f"#/plant?{RUN}" + (f"&t={t}" if t is not None else "") + (f"&follow={follow}" if follow is not None else "")


def reading(t: int) -> str:
    day, time = clock_reading(t)
    return f"day {day} {time}"


def instants(plan: dict, sample_id: str) -> dict:
    """The instants of a sample: its draw, the start of its first run, the end of the visit that passed, and the events of its own vessel after the draw and not after the measurement."""
    s = next(x for x in plan["samples"] if x["id"] == sample_id)
    visits = sorted(s["visits"], key=lambda v: (v["attempt"], v["started_s"]))
    passed = min((v["ended_s"] for v in visits if v["qc"] == "qc_passed"), default=None)
    between = sorted((m["t"], m["kind"]) for m in plan["marks"] if m["unit"] == s["unit"] and m["kind"] in EVENT_WORDS and passed is not None and s["drawn_s"] < m["t"] <= passed)
    return {"index": plan["samples"].index(s), "unit": plan["units"][s["unit"]]["id"], "drawn": s["drawn_s"], "run": visits[0]["run_started_s"] if visits else None, "measured": passed,
            "analyzer": plan["analyzers"][next(v["analyzer"] for v in visits if v["ended_s"] == passed)]["id"] if passed is not None else None, "between": between}


def says(plan: dict, sample_id: str, hall: str, t: int) -> str:
    """What a record has done with the sample at an instant, from the slots and the stamps of its card."""
    i = instants(plan, sample_id)
    record = next((r for r in plan["records"] if r["architecture"] == hall), None)
    if record is None:
        return "pending"
    card = next((c for c in record["cards"] if c["sample"] == i["index"]), None)
    if card is None or card["shown_s"] > t:
        return "no_row"
    written = next((v for v in card["version_s"] if i["measured"] is not None and v >= i["measured"]), card["version_s"][-1] if card["version_s"] else None)
    if written is None or written > t:
        return "no_result"
    context = next(x for x in card["slots"] if x["name"] == "context")
    if not context["stored"]:
        return "no_offer"
    if context["basis"] == "sampled_at":
        return "before" if i["between"] else "own"
    return "after" if i["between"] else "same"


def expected_rail(plan: dict, sample_id: str, t: int) -> dict:
    """The rows of the section at an instant, in English: the two clocks, the hold in minutes, the events in between, and what each record has done."""
    i = instants(plan, sample_id)
    drawn = i["drawn"] <= t
    return {
        "sampled_at": reading(i["drawn"]) if drawn else f"Not drawn yet. It will be drawn at {reading(i['drawn'])}.",
        "measured_at": reading(i["measured"]) if i["measured"] is not None and i["measured"] <= t else "not yet",
        "hold": f"{(i['run'] - i['drawn']) / 60:.1f} min" if i["run"] is not None and i["run"] <= t else "not yet",
        "between": [f"{EVENT_WORDS[kind]}, {reading(at)}" for at, kind in i["between"] if at <= t],
        "records": {hall: says(plan, sample_id, hall, t) for hall in plan["layout"]["architectures"]},
    }


def rail_problems(got: dict, want: dict, where: str) -> list[str]:
    """`got`: the texts of the rows, and for each hall what its row is marked with and its sentence."""
    problems = [f"{where}: {name} reads '{got.get(name)}', the plan gives '{want[name]}'" for name in ("sampled_at", "measured_at", "hold") if got.get(name) != want[name]]
    text = got.get("between") or ""
    problems += [f"{where}: the events in between read '{text}', the plan has '{event}'" for event in want["between"] if event not in text]
    if not want["between"] and any(ch.isdigit() for ch in text):
        problems.append(f"{where}: the rail names an event in between ('{text}'), the plan has none")
    records = got.get("records") or {}
    for hall, state in want["records"].items():
        row = records.get(hall)
        if row is None:
            problems.append(f"{where}: no row for {hall}")
        elif row["says"] != state:
            problems.append(f"{where}: {hall} is said to be '{row['says']}', its card gives '{state}'")
        else:
            problems += [f"{where}: the sentence of {hall} ('{row['text']}') does not say '{part}'" for part in SENTENCES[state] if part.lower() not in row["text"].lower()]
    return problems


def path_problems(got: dict | None, plan: dict, sample_id: str, t: int, where: str) -> list[str]:
    """What the scene says it drew: metres of each pen, the vessel, the analyzer and the events. Before the draw nothing; from the draw on the first pen; both pens once the tube has left for the rack."""
    if got is None:
        return [f"{where}: the scene says nothing of a path"]
    i = instants(plan, sample_id)
    problems = []
    for pen, begins in (("pen1", i["drawn"]), ("pen2", i["measured"])):
        has = got.get(pen, 0) > 0
        if t < i["drawn"] and has:
            problems.append(f"{where}: {got[pen]} m in {pen} before the draw")
        if begins is not None and t > begins + 60 and not has:
            problems.append(f"{where}: nothing in {pen}")
    if i["run"] is not None and t < i["run"] and got.get("pen2", 0) > 0:
        problems.append(f"{where}: the second pen is on the floor before the run starts")
    vessel = i["unit"] if t >= i["drawn"] else None
    if got.get("vessel") != vessel:
        problems.append(f"{where}: the vessel marked is {got.get('vessel')}, expected {vessel}")
    if i["measured"] is not None and t >= i["measured"] and got.get("analyzer") != i["analyzer"]:
        problems.append(f"{where}: the analyzer marked is {got.get('analyzer')}, expected {i['analyzer']}")
    events = [[kind, at] for at, kind in i["between"] if at <= t]
    if got.get("events") != events:
        problems.append(f"{where}: the events marked at the vessel are {got.get('events')}, expected {events}")
    return problems


def first_quiet(plan: dict) -> str:
    """The lowest id of a sample whose first run passed and whose vessel saw nothing between its draw and its measurement."""
    return min(s["id"] for s in plan["samples"] if s["kind"] == "routine" and not s["skipped"] and s["drawn_s"] is not None and s["visits"] and s["visits"][0]["qc"] == "qc_passed" and not instants(plan, s["id"])["between"])


def luminance(rgb) -> float:
    """The relative luminance of WCAG 2 of a colour given by three levels of 255."""
    r, g, b = ((c / 255) / 12.92 if c / 255 <= 0.04045 else ((c / 255 + 0.055) / 1.055) ** 2.4 for c in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a, b) -> float:
    hi, lo = sorted((luminance(a), luminance(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


def ground_problems(pixels: list, floor, where: str) -> list[str]:
    """Every sampled pixel of the edge of the canvas has the colour of the floor."""
    off = [p for p in pixels if max(abs(a - b) for a, b in zip(p, floor)) > GROUND_SLACK]
    return [f"{where}: {len(off)} of {len(pixels)} points at the edge of the canvas are not floor: {tuple(off[0])} against {tuple(floor)}"] if off else []


def vessel_problems(pixels: list, floor, where: str) -> list[str]:
    """The share of the pixels about the head plate of a vessel that stand at 3 to 1 or more against the floor."""
    share = sum(1 for p in pixels if contrast(p, floor) >= VESSEL_CONTRAST) / len(pixels)
    return [] if share >= VESSEL_SHARE else [f"{where}: {share:.0%} of the view about a vessel stands at 3 to 1 against the floor, under {VESSEL_SHARE:.0%}"]


def label_problems(boxes: list[dict], names: list[str], where: str) -> list[str]:
    """Every name is on the screen, no two of them touch, and two on one line stand at least `APART` pixels apart."""
    problems = [f"{where}: the name {n} is not in the scene" for n in names if n not in [b["name"] for b in boxes]]
    for k, a in enumerate(boxes):
        for b in boxes[k + 1:]:
            if a["x"] < b["x"] + b["w"] + APART and b["x"] < a["x"] + a["w"] + APART and a["y"] < b["y"] + b["h"] and b["y"] < a["y"] + a["h"]:
                problems.append(f"{where}: the names {a['name']} and {b['name']} run together")
    return problems
