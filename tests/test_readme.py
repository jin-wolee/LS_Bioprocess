"""The public README (S3h3, rewritten in R2): what it must say, what it must not, and that what it points at exists.

Expected values are typed by hand from the brief and the design: the Pages address after the repository rename, the eleven flags of ADR-0005, ADR-0017, ADR-0020 and ADR-0024, the three presets, the sections the
author asked for (the top block with the language row and the tour, a table of contents, what you can do with the screenshots, how it works, the quick start, the usage, what it compares, how to read it,
where things are, how it was made, the licence), the rule of invariant 3 (a number carries an id; the README states no
result figure) and ADR-0006 (English first; README.ko.md is the Korean one, tests/test_readme_ko.py). The commands and paths in the README are checked against the files they name; the pictures it names
are checked in tests/test_media.py.

Two strengths (review of 2026-12-15, item 15). Accuracy blocks: result figures, ids, links, commands, paths, the synthetic-data and authorship statements, the limits of the public build and every pinned
claim, which is looked for anywhere in the file and compared without punctuation, bold or capitals. Style is advisory (@advisory: it runs, warns and passes): dashes, bold, stock words, emoji, heading
case, the order of sections, rows and paragraphs, and the shape of the page. `uv run --frozen pytest -q -m advisory` shows what the style checks find. tests/test_readme_gate.py holds both on copies.
"""
from __future__ import annotations

import json
import re
import subprocess

from helpers import REPO, advisory, plain

README = (REPO / "README.md").read_text(encoding="utf-8")
SITE = "https://jin-wolee.github.io/LS_Bioprocess/"
REPOSITORY = "LS_Bioprocess"
OLD_REPOSITORY = "Lineage-Simulator-" + "Bioprocessing"  # the earlier name of the repository; in two parts so that this file is not a hit itself
FLAGS = [
    "system_issued_id", "two_clocks", "available_at", "instrument_state_snapshot", "append_only_versions",
    "write_time_keys", "ingest_idempotency", "audit_trail", "material_lot_links", "equipment_links", "derivation_links",
]
OLD_NAME = "Lineage-" + "simulatior"  # the misspelt repository name; written in two parts so that this file is not a hit itself
RANKING = r"\b(better|best|worse|worst|wins?|winner|ahead|superior|inferior|outperforms?|beats?)\b"
SECTIONS = ["What you can do", "How it works", "Quick start", "Usage", "What it compares", "How to read it", "Where things are", "How the work is done", "Licence"]
SUBSECTIONS = ["Break-out cases locally", "Checks and pictures", "The plant", "The other screens", "Numbers"]
# the ten folders of the root, one line each in "Where things are" (R1: .claude .github data docs engine reference scripts site src tests)
FOLDERS = [".claude", ".github", "data", "docs", "engine", "reference", "scripts", "site", "src", "tests"]
PICTURES = ["plant_en.png", "tour_table_en.png", "lineage_en.png", "results_en.png", "action.gif", "breakout_en.png"]  # one for each row of "What you can do", in order


def inventory() -> list[str]:
    """Every file git sees that is not ignored, tracked or not (CLAUDE.md: git ls-files -co --exclude-standard)."""
    out = subprocess.run(["git", "ls-files", "-co", "--exclude-standard"], cwd=REPO, capture_output=True, text=True, check=True).stdout
    return [line for line in out.splitlines() if line]


def prose(text: str) -> str:
    """The README without fenced code blocks, inline code and the targets of links (a file name is not a number of the domain, S5 batch 1: docs/case/sc03_feed_in_gap.md)."""
    return re.sub(r"\]\([^)\n]*\)", "]", re.sub(r"`[^`\n]*`", "", re.sub(r"```.*?```", "", text, flags=re.S)))


def section(text: str, heading: str) -> str:
    """A `## ` section, with its `### ` subsections."""
    m = re.search(rf"^## {re.escape(heading)}\n(.*?)(?=^## |\Z)", text, re.S | re.M)
    assert m, f"no section {heading!r}"
    return m.group(1)


def subsection(text: str, heading: str) -> str:
    m = re.search(rf"^### {re.escape(heading)}\n(.*?)(?=^##+ |\Z)", text, re.S | re.M)
    assert m, f"no subsection {heading!r}"
    return m.group(1)


def slug(heading: str) -> str:
    """The anchor GitHub makes of a heading: lower case, anything but letters, digits, spaces, hyphens and underscores dropped, spaces to hyphens."""
    return re.sub(r"\s", "-", re.sub(r"[^\w\s-]", "", heading.strip().lower()))


def top(text: str) -> list[str]:
    """The blocks of the top of the page, before the first section: the title, the tagline, the language row, the tour, the lead and the table of contents."""
    return text.split("\n## ", 1)[0].strip().split("\n\n")


def lead(text: str) -> str:
    """The paragraph that says what the project is: the one after the tour."""
    return top(text)[4]


def missing(text: str, *claims: str) -> list[str]:
    """The claims that the text does not hold; punctuation, bold and capitals do not count."""
    words = plain(text)
    return [claim for claim in claims if plain(claim) not in words]


def one_paragraph_says(text: str, *claims: str) -> bool:
    return any(not missing(paragraph, *claims) for paragraph in text.split("\n\n"))


def items(text: str) -> list[str]:
    """The words of each list item, the marker left off."""
    return [plain(item) for item in re.findall(r"^[-*+] (.+)$", text, re.M)]


def flag_rows(text: str) -> list[str]:
    """The first cell of each table row that is one snake_case name in code: the flag table (no key or folder has an underscore)."""
    return re.findall(r"^\| `([a-z]+(?:_[a-z]+)+)` \|", text, re.M)


def targets(text: str) -> list[str]:
    """What the links and pictures of the text point at, in order; code is not read."""
    return re.findall(r"\]\(([^)\s]+)\)", re.sub(r"`[^`\n]*`", "", re.sub(r"```.*?```", "", text, flags=re.S)))


def broken_targets(text: str) -> list[str]:
    """Relative links and pictures that name no file, and anchors that name no heading. Addresses of the web are not fetched."""
    anchors = {"#" + slug(h) for h in re.findall(r"^#{1,6} (.+)$", re.sub(r"```.*?```", "", text, flags=re.S), re.M)}
    return [t for t in targets(text) if not t.startswith(("http://", "https://")) and (t not in anchors if t.startswith("#") else not (REPO / t.split("#")[0]).exists())]


# ---- the shape the author asked for: style, advisory ---------------------------------------------


@advisory
def test_it_has_the_sections_the_author_asked_for_in_order_with_their_subsections():
    assert re.findall(r"^## (.+)$", README, re.M) == SECTIONS
    assert re.findall(r"^### (.+)$", README, re.M) == SUBSECTIONS


@advisory
def test_it_opens_with_the_title_a_tagline_the_language_row_the_tour_the_lead_and_a_table_of_contents():
    head = top(README)
    assert len(head) == 6
    assert head[0] == "# ![](docs/media/mark.svg) Sample Lineage Lab"  # B1: the mark beside the name; the alt text is empty because the name is right beside it
    assert re.fullmatch(r"[^.\n]+\.", head[1]) and "data architectures" in head[1]  # one sentence
    assert head[2] == "**English** | [한국어](README.ko.md)"  # the current language bold and not linked, the other one linked
    assert re.fullmatch(r"!\[[^\]]+\]\(docs/media/tour\.gif\)", head[3])
    assert "badge" not in README.lower() and "img.shields.io" not in README  # no service behind the page


@advisory
def test_the_table_of_contents_lists_every_section_in_order():
    toc = re.findall(r"^- \[([^\]]+)\]\((#[^)]+)\)$", top(README)[5], re.M)
    assert [name for name, _ in toc] == SECTIONS
    assert [anchor for _, anchor in toc] == ["#what-you-can-do", "#how-it-works", "#quick-start", "#usage", "#what-it-compares", "#how-to-read-it", "#where-things-are", "#how-the-work-is-done", "#licence"]
    assert [anchor for _, anchor in toc] == ["#" + slug(h) for h in SECTIONS]


@advisory
def test_the_lead_is_three_sentences_in_order_with_the_synthetic_data_last():
    sentences = re.split(r"(?<=[.])\s+(?=[A-Z])", lead(README))
    assert len(sentences) == 3, sentences  # the situation, what is compared, the synthetic data and no prediction
    assert "synthetic" in lead(README) and "predicts a real plant" in lead(README) and "data architectures" in lead(README) and "(ADR-0001)" in lead(README)


@advisory
def test_what_you_can_do_has_a_picture_for_each_row_in_order_and_says_nothing_about_the_pictures_themselves():
    section_text = section(README, "What you can do")
    rows = re.findall(r"^\| ([^|]+) \| !\[[^\]]+\]\(docs/media/([^)]+)\) \|$", section_text, re.M)
    assert [name for _, name in rows] == PICTURES
    assert 4 <= len(rows) <= 6 and all(text.strip().endswith(".") for text, _ in rows)  # four to six items, a sentence each
    assert section_text.rstrip().endswith("|")  # the table is the section: no sentence that describes the pictures (humanizer, pattern 25); each row says what its picture shows
    assert "README.ko.md" not in section_text and "screenshots are" not in section_text


@advisory
def test_how_it_works_has_a_small_diagram_of_the_truth_the_three_records_the_evaluator_and_the_worker():
    diagram = re.search(r"```mermaid\n(.*?)```", section(README, "How it works"), re.S).group(1)
    assert diagram.startswith("flowchart LR") and len(diagram.splitlines()) <= 20  # small
    for node in ("Truth", "RA", "RB", "RC", "Eval", "Page", "subgraph Worker"):
        assert node in diagram, node
    assert "-.->" in diagram  # the truth reaches the evaluator on its own line


@advisory
def test_the_other_screens_have_a_line_each_and_the_key_table_has_nine_rows():
    keys = re.findall(r"^\| ([^|]+) \| ([^|]+) \|$", subsection(README, "The plant"), re.M)[1:]  # past the header (the rule under it has no cells to match)
    assert len(keys) == 9, keys
    screens = subsection(README, "The other screens")
    for screen in ("Home", "Setup", "Results", "Lineage", "Challenge", "Break-out", "Notes"):
        assert re.search(rf"^\| {screen} \| ", screens, re.M), screen


@advisory
def test_quick_start_gives_the_address_first_then_one_block_to_paste():
    run = section(README, "Quick start")
    assert run.index("jin-wolee.github.io") < run.index("```bash")  # the live address first
    first = re.search(r"```bash\n(.*?)```", run, re.S).group(1)
    assert [line.split()[0:2] for line in first.splitlines()] == [["npm", "ci"], ["uv", "sync"], ["npm", "run"]]


@advisory
def test_the_plant_is_described_part_by_part():
    # P9 (2026-11-03): the README says what exists. The plant, as built in P3 to P8 (docs/design/plant_ui.md)
    plant = " ".join(subsection(README, "The plant").split())
    for part in ("walk", "clock", "record hall", "lens", "truth overlay", "Operator actions", "rerun the plant", "Lineage", "Results", "Notes", "same instant", "guided scene"):
        assert part.lower() in plant.lower(), part


@advisory
def test_the_flag_table_lists_the_flags_in_the_order_of_the_specification():
    assert flag_rows(README) == FLAGS


@advisory
def test_the_map_lists_the_folders_in_order():
    assert list(where_things_are()) == FOLDERS


@advisory
def test_the_closing_paragraph_links_the_model_card_and_the_case_write_up_in_one_line_before_the_design_notes():
    # S5 batch 1: one link line, in the place where the README lists its documents, and the design notes on the last line
    assert README.rstrip().split("\n\n")[-1].splitlines() == [
        "Read the [model card](docs/model_card.md) for what the simulator is and is not, and the [case write-up](docs/case/sc03_feed_in_gap.md) for one sample that loses its process context.",
        "For more depth, read the [design notes](docs/design/) and the [decisions](docs/adr/).",
    ]


# ---- what it says: accuracy, blocking --------------------------------------------------------------


def test_it_says_the_data_are_synthetic_and_nothing_predicts_a_real_plant():
    assert missing(README, "All data are synthetic, and nothing here predicts a real plant (ADR-0001)") == []


def test_it_says_the_break_out_picture_is_of_the_local_build_only():
    row = next(line for line in README.splitlines() if "(docs/media/breakout_en.png)" in line)
    assert missing(row, "Local build only", "public build does not offer it") == []


def test_it_says_how_it_works_and_that_the_records_see_observable_events_only():
    diagram = re.search(r"```mermaid\n(.*?)```", README, re.S).group(1)
    assert diagram.count("observable events only") == 3  # one for each record
    assert missing(README, "records only the observable events of the run", "nothing from the truth", "imports no engine code and computes no result itself", "the same seed gives the same run every time") == []


def test_the_keys_it_names_are_keys_that_the_code_binds():
    clock = (REPO / "src" / "plant" / "keys.ts").read_text(encoding="utf-8")
    for key in ('" "', '","', '"."', '"["', '"]"', '"{"', '"}"', '"f"'):
        assert key in clock, key  # Space, the commas and brackets, F: the keys of the clock
    controls = (REPO / "src" / "plant" / "controls.ts").read_text(encoding="utf-8")
    for key in ('"q"', '"e"', '"r"', '"t"', '"+"', '"-"', '"w"', '"a"', '"s"', '"d"', '"ArrowUp"'):
        assert key in controls, key  # turn, tilt, zoom, walk
    assert "SPEEDS = [30, 120, 600, 3600]" in (REPO / "src" / "plant" / "clock.ts").read_text(encoding="utf-8")  # `1` to `4` pick one of four speeds
    row = {k.strip(): plain(v) for k, v in re.findall(r"^\| ([^|]+) \| ([^|]+) \|$", README, re.M)}
    assert row["`Space`"] == plain("Play or pause the clock") and row["`F`"] == plain("Follow the tube of the picked sample") and "`1` to `4`" in row


def test_quick_start_gives_commands_that_work_and_names_where_the_versions_are():
    assert "`engines`" in README and "`requires-python`" in README and "`.nvmrc`" not in README and "`.python-version`" not in README  # R3: the versions live in package.json and pyproject.toml
    assert not (REPO / ".nvmrc").exists() and not (REPO / ".python-version").exists()
    blocks = [[line.split()[0:2] for line in code.splitlines()] for code in re.findall(r"```bash\n(.*?)```", README, re.S)]
    assert [["npm", "ci"], ["uv", "sync"], ["npm", "run"]] in blocks
    scripts = json.loads((REPO / "package.json").read_text(encoding="utf-8"))["scripts"]
    assert "npm run preview" in README and "preview" in scripts
    # one command: it assembles dist/site/ (the explainer at the root, the lab under lab/) and serves that folder on the loopback address
    assert "scripts/assemble_site.py" in scripts["preview"] and "--directory dist/site" in scripts["preview"] and "--bind 127.0.0.1" in scripts["preview"]
    assert "http://127.0.0.1:8000/lab/" in README and "VITE_LAB_LOCAL=1 npm run build:lab" in README


def test_it_names_the_two_pages_at_their_address_and_says_the_site_is_online():
    assert f"]({SITE})" in README
    assert f"]({SITE}lab/)" in README
    assert missing(README, "The two pages are online at these addresses") == []  # since the first deploy (2026-11-04)
    assert missing(README, "goes live when the author publishes it") != []


def test_it_says_the_language_choice_is_kept_between_the_pages_and_english_is_the_default():
    assert missing(README, "open in English", "Korean toggle", "kept when you follow the link") == []


def test_it_names_the_eleven_flags_and_the_three_presets():
    assert sorted(flag_rows(README)) == sorted(FLAGS)
    for preset in ("A, manual or Excel", "B, LIMS-lite: `system_issued_id`, `ingest_idempotency`, `audit_trail` and `equipment_links`", "C, context-preserving: all eleven"):
        assert any(item.startswith(plain(preset)) for item in items(README)), preset
    for adr in ("ADR-0005", "ADR-0017", "ADR-0020"):
        assert adr in README


def test_its_flag_list_is_the_one_of_the_specification():
    spec = (REPO / "docs" / "design" / "simulation_spec.md").read_text(encoding="utf-8")
    table = spec.split("## 5. Data architecture = feature flags", 1)[1].split("Planned time is separate", 1)[0]
    assert re.findall(r"^\| `(\w+)` \|", table, re.M) == FLAGS


def test_it_points_at_the_design_notes_instead_of_repeating_them():
    for note in ("docs/design/simulation_spec.md", "docs/design/data_model.md"):
        assert f"`{note}`" in README and (REPO / note).is_file()
    assert (REPO / "docs" / "design").is_dir() and (REPO / "docs" / "adr").is_dir()


def test_every_link_picture_and_anchor_resolves():
    assert broken_targets(README) == []


def test_it_links_the_other_language_the_two_pages_the_model_card_the_case_and_the_documents():
    wanted = {"README.ko.md", SITE, SITE + "lab/", "docs/model_card.md", "docs/case/sc03_feed_in_gap.md", "docs/design/", "docs/adr/"}
    assert wanted - set(targets(README)) == set()
    assert {t for t in targets(README) if "github.io" in t} <= {SITE, SITE + "lab/"}


def test_it_names_neither_the_earlier_repository_nor_a_pages_address_of_another_repository():
    # A2 (2026-11-02): the repository is jin-wolee/LS_Bioprocess; the two addresses are the ones of the README and nothing else
    assert OLD_REPOSITORY not in README
    assert sorted(set(re.findall(r"https://jin-wolee\.github\.io/[^/\s)]+/(?:lab/)?", README))) == [SITE, SITE + "lab/"]


def test_it_does_not_claim_the_wrong_tube_or_who_changed_a_result():
    # audit F8 and F13, the author's decisions of 2026-11-02: a correct barcode on the wrong tube is not modelled, and the audit trail keeps what changed and when, not who changed it or why
    assert missing(README, "stuck on the wrong tube is not modelled") == []
    assert missing(README, "Some errors remain even here") != []
    row = re.search(r"^\| `audit_trail` \| (.+) \|$", README, re.M)
    assert row and missing(row.group(1), "who changed what") != []
    assert missing(row.group(1), "not who changed a result or why", "the old and the new value") == []


def test_it_reads_the_comparison_as_a_constructive_example_and_the_spread_as_variation_of_the_inputs():
    assert missing(README, "zero by construction", "constructive example",
                   "not a measure of the quality, the efficiency or the return of real spreadsheets or laboratory systems",
                   "not the uncertainty of the model", "do not change with the seed", "(A103) is a threshold of the design, not a proof of statistical sufficiency") == []


def test_it_says_what_the_hold_time_rule_is_and_what_the_break_out_figures_are():
    assert missing(README, "a proxy taken from blood-gas handling and applied, as an assumption, to every analyte", "not the accuracy of a real laboratory",
                   "a hold is a state of the record and stops no culture", "judged by coverage, not by a sensitivity") == []


def test_it_keeps_the_break_out_screen_back_and_says_why():
    assert one_paragraph_says(README, "Break-out screen", "held back", "re-read")
    assert one_paragraph_says(README, "provisional", "main-reread")


def test_it_states_the_two_licences_and_the_files_that_hold_them():
    assert "MIT" in README and "`LICENSE`" in README and "CC BY 4.0" in README and "`docs/LICENSE-docs.md`" in README
    assert "`docs/media/`" in README  # the pictures are figures of docs/
    assert (REPO / "LICENSE").is_file() and (REPO / "docs" / "LICENSE-docs.md").is_file()


def test_it_says_the_sql_and_simpy_track_was_written_by_ai_and_where_its_agreement_is_measured():
    assert "ADR-0002" in README
    # ADR-0022 (accepted 2026-11-03) supersedes ADR-0010's assignment of the five files to the author: the README names it, says who wrote them and what measures parity
    assert "ADR-0022" in README and "ADR-0010" in README
    assert missing(README, "were written by AI", "clean-room from the specification", "The author did not write them") == []
    assert "tests/user_track/" in README and missing(README, "measured") == []
    assert missing(README, "The author writes the database schema") != [] and missing(README, "personally") != []  # the claim of ADR-0010 for these files is gone


def test_it_says_what_the_plant_is_and_what_it_leaves_to_the_local_build():
    # P9 (2026-11-03): what the plant leaves to the local build, what the truth overlay is, and the guided scene (plant_ui.md section 3.5: five steps, skippable)
    assert missing(README, "truth overlay is off until you ask", "simulation's own view", "in five steps", "skipped at any step", "text version") == []
    assert one_paragraph_says(README, "plant of a Break-out case", "local build only", "public build refuses")


def test_it_names_the_plant_where_it_describes_the_lab_and_what_is_held_back_in_the_public_build():
    assert one_paragraph_says(README, "walk", "plant", "lab")
    assert one_paragraph_says(README, "Break-out screen", "Break-out cases", "plant", "held back")


def test_it_says_the_gate_has_a_plant_part_and_the_workflow_runs_the_browser_qa_before_a_deploy():
    assert "--lab" in README and "--plant" in README
    assert missing(README, "browser checks", "before it can deploy") == []


# ---- what it must not say -------------------------------------------------------------------------


def test_it_does_not_rank_the_architectures():
    assert re.findall(RANKING, README, re.I) == []


# The wording the author asked for (2026-11-03, the humanizer rules): plain prose, no dashes, no decorative bold, sentence-case headings without emoji, none of the stock words of AI text.
STOCK_WORDS = ["crucial", "delve", "showcase", "showcasing", "seamless", "seamlessly", "pivotal", "tapestry", "vibrant", "intricate", "meticulous", "underscore", "testament", "landscape", "serves as",
               "stands as", "boasts", "robust", "comprehensive", "leverage", "furthermore", "additionally", "game-changing", "cutting-edge", "powerful"]


@advisory
def test_the_prose_has_no_dash():
    found = [line for line in prose(README).splitlines() if re.search(r"[\u2014\u2013]| -- ", line)]
    assert not found, f"{len(found)} lines with a dash: {found}"


@advisory
def test_the_prose_has_no_decorative_bold():
    assert re.findall(r"\*\*[^*]+\*\*", prose(README)) == ["**English**"]  # the current language in the language row, nothing else


@advisory
def test_the_prose_has_no_stock_word():
    found = [word for word in STOCK_WORDS if re.search(rf"\b{re.escape(word)}\b", prose(README), re.I)]
    assert not found, found


@advisory
def test_there_is_no_emoji_and_no_arrow():
    found = re.findall(r"[\U0001F300-\U0001FAFF\u2600-\u27BF\u2190-\u21FF]", README)
    assert not found, found


@advisory
def test_the_headings_are_sentence_case():
    found = [h for h in re.findall(r"^#{2,3} (.+)$", README, re.M) if not all(word[0].islower() or word == "Break-out" for word in h.split()[1:])]
    assert not found, found


def test_it_no_longer_calls_the_project_a_design_phase_without_an_engine():
    for old in ("design phase", "No engine code exists yet", "there are no simulation results"):
        assert missing(README, old) != [], old


# what a number can be without being a result: an id, a date, a version, a time of day, a section number, the licence, or how many there are of an input of a run
HARMLESS_DIGITS = re.compile(
    r"\b(?:ADR-\d{4}|VR-\d{3}|SC\d+|[AS]\d{3})\b"
    r"|\b\d{4}-\d{2}-\d{2}\b"
    r"|\bv\d+(?:\.\d+)*\b|\b\d+\.\d+\.\d+\b|\b(?:[Vv]ersion|Python|Node(?:\.js)?) \d+(?:\.\d+)*\b"
    r"|\b\d{2}:\d{2}\b|\b[Ss]ections? \d+\b|\bCC BY 4\.0\b"
    r"|(?<![\d.,])\b\d+ (?:flags|presets|architectures|reactors|bioreactors|analy[sz]ers|seeds|scenarios|profiles|screens|pages|folders|steps|licences)\b")


def test_it_states_no_result_figure_and_every_remaining_number_is_an_id_a_time_or_a_name():
    """A digit in the prose is a result figure and blocks, unless it is part of an id, a date, a version, a time of day, a section number or the licence name, or directly counts an input of a run (flags, reactors, analyzers, seeds and the like); a percentage always blocks."""
    # invariant 3 and 9: the README states no result figure. A command, a port, a key or a file name is code (a fenced block or an inline span) and so is not a number of the domain
    text = prose(README)
    assert "%" not in text
    assert re.findall(r"\d+", HARMLESS_DIGITS.sub("", text)) == []


def test_every_ledger_id_and_adr_number_it_cites_exists():
    sources = (REPO / "docs" / "research" / "sources.yaml").read_text(encoding="utf-8")
    assumptions = (REPO / "docs" / "research" / "assumptions.yaml").read_text(encoding="utf-8")
    for ref in set(re.findall(r"\b[AS]\d{3}\b", README)):
        assert re.search(rf"\bid: {ref}\b", sources if ref[0] == "S" else assumptions), ref
    for number in set(re.findall(r"\bADR-(\d{4})\b", README)):
        assert list((REPO / "docs" / "adr").glob(f"{number}-*.md")), f"ADR-{number}"


# ---- what it points at ----------------------------------------------------------------------------


def where_things_are() -> dict[str, str]:
    """The rows of the table of "Where things are": the folder (without the slash) to what its row says."""
    return {m.group(1).rstrip("/"): m.group(2) for m in re.finditer(r"^\| `([^`]+/)` \| (.+) \|$", README, re.M)}


def test_the_map_has_one_row_for_each_of_the_ten_folders_and_names_every_folder_and_file_of_the_root():
    mapped = where_things_are()
    assert sorted(mapped) == sorted(FOLDERS)
    for name in mapped:
        assert (REPO / name).is_dir(), name
    project_files = set(re.findall(r"`([^`]+)`", re.split(r"(?i)the root also holds", README, maxsplit=1)[1].split("\n\n")[0]))
    top_level = {p.split("/")[0] for p in inventory()} - {"README.md", "README.ko.md", ".gitignore"}
    assert top_level - set(mapped) - project_files == set(), f"the map lacks: {sorted(top_level - set(mapped) - project_files)}"
    for name in project_files:
        assert (REPO / name).exists(), name


def test_sql_and_reference_exist_and_the_map_says_ai_wrote_them_under_adr_0022():
    # ADR-0022: the five files exist and are written by AI from the specification; the map lists the folder and says so
    assert (REPO / "reference" / "sql" / "schema.sql").is_file() and (REPO / "reference" / "simpy" / "sim_core.py").is_file()
    line = where_things_are()["reference"]
    assert missing(line, "written by AI") == [] and "ADR-0022" in line and "sql/" in line and "simpy/" in line, line
    assert missing(README, "reserved for the author") != [] and missing(README, "are not in the repository yet") != []


def test_the_commands_name_scripts_and_npm_scripts_that_exist():
    code = "\n".join(re.findall(r"```bash\n(.*?)```", README, re.S))
    inline = "\n".join(re.findall(r"`([^`\n]+)`", re.sub(r"```.*?```", "", README, flags=re.S)))
    scripts = json.loads((REPO / "package.json").read_text(encoding="utf-8"))["scripts"]
    for path in re.findall(r"\b(scripts/[\w./-]+|site/infographic/build\.py)", code):
        if path.endswith("git-hooks"):
            assert (REPO / path).is_dir(), path
        else:
            assert (REPO / path).is_file(), path
    for name in re.findall(r"npm run ([\w:.-]+)", code + "\n" + inline):
        assert name in scripts, name
    assert "npm ci" in code and "uv sync --frozen" in code and "scripts/media/make_media.py" in code


def test_the_files_it_names_in_prose_exist():
    for span in re.findall(r"`([^`\n]+)`", re.sub(r"```.*?```", "", README, flags=re.S)):
        if "*" in span or "<" in span:
            continue
        for path in re.findall(r"(?<![\w/.])(?:docs|prompts|scripts|tests)/[\w./-]+", span):
            assert (REPO / path).exists(), path


# ---- the old repository name ----------------------------------------------------------------------


def test_the_misspelt_repository_name_occurs_in_no_file_except_the_history_log():
    hits = [p for p in inventory() if p != "docs/progress.md" and (REPO / p).is_file() and OLD_NAME.lower() in (REPO / p).read_text(encoding="utf-8", errors="ignore").lower()]
    assert hits == []


def test_every_pages_address_in_the_repository_uses_the_new_repository_name():
    bad = []
    for p in inventory():
        f = REPO / p
        if p == "docs/progress.md" or not f.is_file() or f.suffix in {".png", ".jpg", ".gif", ".woff", ".woff2", ".lock"} or p == "package-lock.json":
            continue
        for m in re.finditer(r"https://jin-wolee\.github\.io/([^/\s\"')]+)", f.read_text(encoding="utf-8", errors="ignore")):
            if m.group(1) != REPOSITORY:
                bad.append((p, m.group(0)))
    assert bad == []


def test_the_english_readme_is_english_with_no_korean_but_the_name_of_the_other_language():
    # ADR-0006: the Korean README is the author's later decision of 2026-11-03 and a file of its own; this one is English first and holds no Korean text but the switch
    rest = README.replace("[한국어](README.ko.md)", "")
    assert not re.findall(r"[\u1100-\u11ff\u3040-\u30ff\u3130-\u318f\u4e00-\u9fff\uac00-\ud7a3]+", rest)  # no Korean (the old Korean summary is README.ko.md now), no Chinese or Japanese


@advisory
def test_the_english_readme_holds_no_character_outside_ascii():
    found = sorted(set(re.findall(r"[^\x00-\x7f]", README.replace("[한국어](README.ko.md)", ""))))
    assert not found, found
