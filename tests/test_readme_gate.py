"""The tests of the README tests (review of 2026-12-15, item 15): style is advisory, accuracy blocks.

Each case writes a copy of the two READMEs into tmp_path, changes it, and runs every check of the three README test files on the copy. "The gate" here is what pytest does with those files: a check
that raises fails it; a style check only warns. The real READMEs are never written. What each case expects is typed by hand.
"""
from __future__ import annotations

import inspect
import re
import warnings
from pathlib import Path

import pytest

import test_readme
import test_readme_audit_r4
import test_readme_ko
from helpers import REPO, StyleAdvisory

EN = (REPO / "README.md").read_text(encoding="utf-8")
KO = (REPO / "README.ko.md").read_text(encoding="utf-8")


def checks(module):
    """(name, call) for every test of a module, one per parameter set."""
    for name, fn in vars(module).items():
        if not (name.startswith("test_") and inspect.isfunction(fn)):
            continue
        params = [mark for mark in getattr(fn, "pytestmark", []) if mark.name == "parametrize"]
        if params:
            for values in params[0].args[1]:
                yield f"{name}[{values[0]}: {values[1]}]", lambda fn=fn, values=values: fn(*values)
        else:
            yield name, fn


def gate(monkeypatch, tmp_path: Path, en: str, ko: str) -> tuple[list[str], list[str]]:
    """Run the README checks on a copy of the two files: (the checks that blocked, what the advisory checks reported)."""
    (tmp_path / "README.md").write_text(en, encoding="utf-8")
    (tmp_path / "README.ko.md").write_text(ko, encoding="utf-8")
    copy_en, copy_ko = (tmp_path / "README.md").read_text(encoding="utf-8"), (tmp_path / "README.ko.md").read_text(encoding="utf-8")
    monkeypatch.setattr(test_readme, "README", copy_en)
    monkeypatch.setattr(test_readme_ko, "README", copy_en)
    monkeypatch.setattr(test_readme_ko, "KO", copy_ko)
    copies = {"README.md": copy_en, "README.ko.md": copy_ko}
    monkeypatch.setattr(test_readme_audit_r4, "read", lambda path: copies[path] if path in copies else (REPO / path).read_text(encoding="utf-8"))
    blocked, reported = [], []
    for module in (test_readme, test_readme_ko, test_readme_audit_r4):
        for name, call in checks(module):
            with warnings.catch_warnings(record=True) as caught:
                warnings.simplefilter("always")
                try:
                    call()
                except Exception:  # pytest fails a test on any exception
                    blocked.append(name)
            reported += [str(w.message) for w in caught if w.category is StyleAdvisory]
    return blocked, reported


def repunctuate(text: str) -> str:
    """The same words with other punctuation; fenced blocks, inline code, link targets and headings stay (a changed heading changes its anchor)."""
    parts = re.split(r"(```.*?```|`[^`\n]*`|\]\([^)\n]*\)|(?<![^\n])#[^\n]*)", text, flags=re.S)
    for i in range(0, len(parts), 2):
        part = parts[i].replace(", ", " \u2014 ").replace("; ", ", ").replace(": ", " - ")
        part = re.sub(r"\. (?=[A-Z\uac00-\ud7a3])", "; ", part)
        parts[i] = re.sub(r"\.(?= \|\n)|\.(?=\n)", "", part)
    return "".join(parts)


def once(text: str, old: str, new: str) -> str:
    assert old in text, f"the case is stale: {old!r} is not in the README"
    return text.replace(old, new)


def test_an_unchanged_copy_passes_and_reports_nothing(monkeypatch, tmp_path):
    assert gate(monkeypatch, tmp_path, EN, KO) == ([], [])


def test_a_copy_with_only_its_punctuation_changed_passes_the_gate_and_is_reported(monkeypatch, tmp_path):
    en, ko = repunctuate(EN), repunctuate(KO)
    assert en != EN and ko != KO and "\u2014" in en and "\u2014" in ko
    blocked, reported = gate(monkeypatch, tmp_path, en, ko)
    assert blocked == []
    assert any("dash" in message for message in reported), reported


def test_bold_a_capitalised_heading_and_two_swapped_sections_pass_the_gate_and_are_reported(monkeypatch, tmp_path):
    en = once(once(EN, "## How it works\n", "## How It Works\n"), "Each data architecture has a record hall.", "Each data architecture has a **record hall**.")
    head, usage, compared, rest = re.split(r"(?m)^(?=## (?:Usage|What it compares|How to read it)$)", en)
    blocked, reported = gate(monkeypatch, tmp_path, head + compared + usage + rest, KO)
    assert blocked == []
    for word in ("bold", "sentence_case", "order"):
        assert any(word in message for message in reported), (word, reported)


def test_harmless_digits_pass(monkeypatch, tmp_path):
    line = "It has 11 flags, 3 presets, 2 analyzers and 20 seeds as inputs; since 2026-11-04 it is version 1.0.0 (v1.0), needs Node 22 and Python 3.12, and cites ADR-0001 and VR-010."
    blocked, _ = gate(monkeypatch, tmp_path, once(EN, "The pages ship no result.", "The pages ship no result. " + line), KO)
    assert blocked == []


@pytest.mark.parametrize("figure", [
    "C was exact for 98 samples.",
    "The median wait fell by 12 min.",
    "The two records agreed in 19 of 20 seeds.",
    "C was 3.5 times as complete.",
    "The share was 0.93.",
    "C was exact for 41 percent.",
    "C joined 7 records to the wrong feed.",
])
def test_a_result_figure_blocks(monkeypatch, tmp_path, figure):
    blocked, _ = gate(monkeypatch, tmp_path, once(EN, "The pages ship no result.", "The pages ship no result. " + figure), KO)
    assert "test_it_states_no_result_figure_and_every_remaining_number_is_an_id_a_time_or_a_name" in blocked, blocked


NOTICE_EN = "All data are synthetic, and nothing here predicts a real plant (ADR-0001)."
NOTICE_KO = "모든 데이터는 합성이며, 여기 있는 어떤 것도 실제 공장을 예측하지 않습니다(ADR-0001)."
# (label, the change of the English file, the change of the Korean file, a check that must block)
ACCURACY = [
    ("a script that does not exist", ("scripts/qa/qa_site.py", "scripts/qa/qa_sight.py"), ("scripts/qa/qa_site.py", "scripts/qa/qa_sight.py"), "test_the_commands_name_scripts_and_npm_scripts_that_exist"),
    ("an npm script that does not exist, in prose", ("The pages ship no result.", "The pages ship no result. Run `npm run nonesuch`."), None, "test_the_commands_name_scripts_and_npm_scripts_that_exist"),
    ("a source id that no ledger has", ("(A103)", "(A999)"), ("(A103)", "(A999)"), "test_every_ledger_id_and_adr_number_it_cites_exists"),
    ("another source id than the Korean cites", ("(A103)", "(A102)"), None, "test_the_korean_readme_adds_no_digit_id_or_code_span_that_the_english_lacks"),
    ("no synthetic-data notice", (NOTICE_EN, ""), None, "test_it_says_the_data_are_synthetic_and_nothing_predicts_a_real_plant"),
    ("no synthetic-data notice in Korean", None, (NOTICE_KO, ""), "test_it_says_the_data_are_synthetic_and_predicts_no_real_plant_in_korean"),
    ("no authorship statement", ("The author did not write them.", ""), None, "test_it_says_the_sql_and_simpy_track_was_written_by_ai_and_where_its_agreement_is_measured"),
    ("a broken link", ("](docs/model_card.md)", "](docs/model_cards.md)"), None, "test_every_link_picture_and_anchor_resolves"),
    ("an anchor without a heading", ("](#licence)", "](#license)"), None, "test_every_link_picture_and_anchor_resolves"),
    ("a link the Korean lacks", None, ("](docs/adr/)", "](docs/design/)"), "test_the_two_readmes_link_the_same_places_and_show_the_same_pictures"),
    ("no limit of the public build", ("Local build only: the public build does not offer it.", ""), None, "test_it_says_the_break_out_picture_is_of_the_local_build_only"),
]


@pytest.mark.parametrize(("label", "en", "ko", "check"), ACCURACY, ids=[row[0] for row in ACCURACY])
def test_an_inaccurate_copy_fails_the_gate(monkeypatch, tmp_path, label, en, ko, check):
    blocked, _ = gate(monkeypatch, tmp_path, once(EN, *en) if en else EN, once(KO, *ko) if ko else KO)
    assert check in blocked, (label, blocked)
