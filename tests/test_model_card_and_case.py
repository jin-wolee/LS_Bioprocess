"""The model card and the SC3 case write-up (S5 batch 1): what each must say, what it must not, and that every figure on them traces to a ledger id or to a result block.

Four files, English first and Korean beside it with the same content (ADR-0006): docs/model_card.md and docs/model_card.ko.md, docs/case/sc03_feed_in_gap.md and docs/case/sc03_feed_in_gap.ko.md. The
rules are those of docs/prompts/50_S5_release.md ("Rules for public text"): a number is an input with its ledger id or a figure inside a result block that names its scenario, seed and engine version; an input resting
on a source below main-reread carries "(provisional)"; no ranking, no prediction of a real plant, no compliance claim; every AI contribution is named.

Expected values are typed by hand: the headings the author's brief asks for, and the stamps of the single sample, which are read off tests/fixtures/trace/single_sample_trace.json (the fixture the engine test
engine/tests/trace/single_sample_trace.test.ts compares with a fresh run), so the page fails here when the fixture is replaced by one the page does not describe.
"""
from __future__ import annotations

import json
import re
import sys
from collections import Counter

from helpers import REPO, advisory
from test_readme import RANKING, STOCK_WORDS
from test_readme_ko import RANKING_KO

sys.path.insert(0, str(REPO / "scripts"))
from ledger_rules import check_references, load_ledgers  # noqa: E402

MODEL = "docs/model_card.md"
MODEL_KO = "docs/model_card.ko.md"
CASE = "docs/case/sc03_feed_in_gap.md"
CASE_KO = "docs/case/sc03_feed_in_gap.ko.md"
PAIRS = [(MODEL, MODEL_KO), (CASE, CASE_KO)]
ALL = [MODEL, MODEL_KO, CASE, CASE_KO]

MODEL_HEADINGS = ["Model card: Sample Lineage Lab", "What it is", "What it is not", "Intended use and users", "What is modelled and what is not", "Inputs and their standing", "Evidence",
                  "Known limitations", "How to read a result", "Who built what"]
MODEL_HEADINGS_KO = ["모델 카드: Sample Lineage Lab", "무엇인가", "무엇이 아닌가", "용도와 사용자", "모형화한 것과 하지 않은 것", "입력과 그 근거 수준", "검증 근거", "알려진 한계", "결과를 읽는 방법", "누가 무엇을 만들었나"]
CASE_HEADINGS = ["Case: a feed in the gap (SC3)", "The question", "The sample", "Simulation result", "What was true at the draw", "What each record kept", "What the join does with it", "What the case leaves out",
                 "See it in the lab", "How this page was made"]
CASE_HEADINGS_KO = ["사례: 간격 안의 피드 (SC3)", "질문", "시료", "시뮬레이션 결과", "채취 시점에 실제로 일어난 일", "각 기록이 남긴 것", "조인에 생기는 일", "이 사례가 다루지 않는 것", "랩에서 보기", "이 문서를 만든 방식"]
RESULT_HEADING = {CASE: "Simulation result", CASE_KO: "시뮬레이션 결과"}

FIXTURE = json.loads((REPO / "tests" / "fixtures" / "trace" / "single_sample_trace.json").read_text(encoding="utf-8"))
ENGINE_VERSION = re.search(r'ENGINE_VERSION = "([^"]+)"', (REPO / "engine" / "src" / "trace.ts").read_text(encoding="utf-8")).group(1)
SOURCES, ASSUMPTIONS, _ = load_ledgers(REPO)


def read(rel: str) -> str:
    return (REPO / rel).read_text(encoding="utf-8")


def without_fences(text: str) -> str:
    return re.sub(r"```.*?```", "", text, flags=re.S)


def prose(text: str) -> str:
    """The text without fenced blocks, inline code, link targets and images."""
    text = re.sub(r"!\[[^\]]*\]\([^)\n]*\)", "", without_fences(text))
    return re.sub(r"\]\([^)\n]*\)", "]", re.sub(r"`[^`\n]*`", "", text))


def headings(text: str) -> list[tuple[int, str]]:
    return [(len(m.group(1)), m.group(2).strip()) for m in re.finditer(r"^(#{1,3}) (.+)$", without_fences(text), re.M)]


def section(text: str, heading: str) -> str:
    """A `## ` section: from its heading to the next `## ` heading."""
    m = re.search(rf"^## {re.escape(heading)}\n(.*?)(?=^## |\Z)", text, re.S | re.M)
    assert m, f"no section {heading!r}"
    return m.group(1)


def outside_result_block(rel: str) -> str:
    text = read(rel)
    if rel in RESULT_HEADING:
        text = text.replace(section(text, RESULT_HEADING[rel]), "")
    return text


LEDGER_ID = r"(?<![A-Za-z0-9])[AS]\d{3}(?![A-Za-z0-9])"  # a Korean particle after an id is a boundary, as in scripts/ledger_rules.py


def ids(text: str) -> Counter:
    return Counter(re.findall(r"(?<![A-Za-z0-9])(?:[AS]\d{3}|ADR-\d{4}|VR-\d{3})(?![A-Za-z0-9])", text))


ALLOWED_DIGITS = re.compile(
    r"(?<![A-Za-z0-9])(?:(?:ADR|VR|SC|FX|RQ)-?\d+[a-z]*|[AS]\d{3}|\d{4}-\d{2}-\d{2}|v\d+\.\d+|\d{1,2}:\d{2}(?::\d{2})?|S[0-5][a-z]?|(?:Part|Annex) \d+)(?![A-Za-z0-9])"
    r"|(?<![A-Za-z0-9])[Ss]ections? \d+(?:\.\d+)*(?:(?:,| and|, and) \d+(?:\.\d+)*(?![\d-]))*(?![A-Za-z0-9])")  # an id, a date, a version, a time of day, a stage name (S4), a regulation name (Part 11), a section reference


def digits_left(sentence: str) -> bool:
    """True when a digit is left in the sentence after the ids, a date, a version, a time of day and a section reference are taken out."""
    return bool(re.search(r"\d", ALLOWED_DIGITS.sub("", sentence)))


def stamp(seconds: int) -> str:
    """The stamp format of docs/design/single_sample_trace.md: the day of the scenario (day 0 is a Monday) and the clock."""
    day, rest = divmod(seconds, 86400)
    return f"day {day} {rest // 3600:02d}:{rest % 3600 // 60:02d}:{rest % 60:02d}"


# ---- the files and their shape ------------------------------------------------------------------------------


def test_the_four_files_exist_and_each_english_file_has_its_korean_one_beside_it():
    for rel in ALL:
        assert (REPO / rel).is_file(), rel


@advisory
def test_the_model_card_and_the_case_write_up_have_the_headings_the_brief_asks_for_in_order():
    assert [h for _, h in headings(read(MODEL))] == MODEL_HEADINGS
    assert [h for _, h in headings(read(MODEL_KO))] == MODEL_HEADINGS_KO
    assert [h for _, h in headings(read(CASE))] == CASE_HEADINGS
    assert [h for _, h in headings(read(CASE_KO))] == CASE_HEADINGS_KO
    for rel in ALL:
        assert [lvl for lvl, _ in headings(read(rel))] == [1] + [2] * 9, rel


def test_each_korean_file_has_the_same_links_pictures_code_blocks_list_items_and_table_rows_as_its_english_file():
    for en, ko in PAIRS:
        a, b = read(en), read(ko)
        assert [t.split("#")[0].replace(".ko.", ".") for t in re.findall(r"(?<!!)\[[^\]]+\]\(([^)]+)\)", b)] == [t.split("#")[0] for t in re.findall(r"(?<!!)\[[^\]]+\]\(([^)]+)\)", a)], en  # the anchors are the headings of each language
        assert [t.replace("_ko.png", "_en.png") for t in re.findall(r"!\[[^\]]*\]\(([^)]+)\)", b)] == re.findall(r"!\[[^\]]*\]\(([^)]+)\)", a), en
        assert re.findall(r"^```(\w*)\n(.*?)^```", b, re.S | re.M) == re.findall(r"^```(\w*)\n(.*?)^```", a, re.S | re.M), en  # commands and paths to the byte
        assert len(re.findall(r"^- ", a, re.M)) == len(re.findall(r"^- ", b, re.M)), en
        assert len(re.findall(r"^\|", a, re.M)) == len(re.findall(r"^\|", b, re.M)), en


def test_the_korean_file_adds_no_digit_no_id_and_no_code_span_that_the_english_file_lacks_and_drops_no_id():
    for en, ko in PAIRS:
        a, b = read(en), read(ko)
        assert not Counter(re.findall(r"\d+", b)) - Counter(re.findall(r"\d+", a)), en  # ADR-0006: no number the English text lacks
        assert not ids(b) - ids(a), en
        assert set(ids(b)) == set(ids(a)), en
        assert not set(re.findall(r"`([^`\n]+)`", without_fences(b))) - set(re.findall(r"`([^`\n]+)`", without_fences(a))), en


# ---- the wording rules -----------------------------------------------------------------------------------------


def test_no_file_ranks_the_architectures_or_uses_a_percentage():
    for rel in ALL:
        text = read(rel)
        assert re.findall(RANKING, text, re.I) == [], rel
        for word in RANKING_KO:
            assert word not in text, (rel, word)
        assert "%" not in text, rel


@advisory
def test_the_prose_has_no_dash_no_bold_no_stock_word_and_no_emoji():
    for rel in ALL:
        text = prose(read(rel))
        assert not re.search(r"[—–]| -- ", text), rel
        assert not re.search(r"\*\*[^*]+\*\*", text), rel
        for word in STOCK_WORDS:
            assert not re.search(rf"\b{re.escape(word)}\b", text, re.I), (rel, word)
        assert not re.search(r"[\U0001F300-\U0001FAFF☀-➿←-⇿]", read(rel)), rel
    for rel in (MODEL, CASE):  # the English files; the Korean headings have no case
        for lvl, heading in headings(read(rel)):
            if lvl >= 2:
                assert all(word[0].islower() or word == "SC3" for word in heading.split()[1:]), (rel, heading)  # sentence case


def test_a_prediction_or_a_compliance_word_appears_only_where_the_text_says_it_does_not():
    # spec section 10: no prediction of a real plant and no compliance claim. Every sentence that holds one of the words must hold a word of denial.
    denial = re.compile(r"\b(not|no|never|nothing|none|neither|nor|without|cannot|does not|do not)\b|않|아닙|없|못|금지|아니", re.I)
    word = re.compile(r"predict|forecast|compliance|compliant|certif|validated|validation of", re.I)
    for rel in ALL:
        for sentence in re.split(r"(?<=[.!?])\s+|\n", prose(read(rel))):
            if word.search(sentence):
                assert denial.search(sentence), (rel, sentence)


def test_no_digit_stands_outside_an_id_a_time_a_code_span_a_section_reference_or_a_result_block_unless_its_sentence_cites_a_ledger_id():
    for rel in ALL:
        for sentence in re.split(r"(?<=[.!?;])\s+|\n", prose(outside_result_block(rel))):
            if digits_left(sentence):
                assert re.search(LEDGER_ID, sentence), (rel, sentence)


def test_every_id_cited_exists_and_every_citation_of_a_source_below_main_reread_carries_provisional():
    for rel in ALL:
        text = read(rel)
        for ref in set(re.findall(LEDGER_ID, text)):
            assert ref in (SOURCES if ref[0] == "S" else ASSUMPTIONS), (rel, ref)
        assert check_references(rel, text, SOURCES, ASSUMPTIONS) == [], rel  # the public-number gate of scripts/ledger_rules.py reads these files


def test_every_repository_path_a_file_names_exists():
    for rel in ALL:
        for span in re.findall(r"`([^`\n]+)`", read(rel)):
            for path in re.findall(r"\b(?:docs|engine|tests|scripts|data|reference|src|site)/[\w./-]+", span):
                if "*" in span or "<" in span:
                    continue
                assert (REPO / path.rstrip(".")).exists(), (rel, path)
        for target in re.findall(r"\]\(([^)#]+)(?:#[^)]*)?\)", read(rel)):
            if target.startswith("http"):
                continue
            assert ((REPO / rel).parent / target).resolve().exists(), (rel, target)


def test_ai_work_is_named_where_the_readmes_name_it():
    for rel in ALL:
        assert "Claude Code" in read(rel), rel
    built = section(read(MODEL), "Who built what")
    flat = " ".join(built.split())
    assert "ADR-0022" in built and "clean-room" in flat and "did not write" in flat
    assert "ADR-0002" in built and "ADR-0006" in read(MODEL) + read(CASE)
    built_ko = section(read(MODEL_KO), "누가 무엇을 만들었나")
    assert "ADR-0022" in built_ko and "clean-room" in built_ko and "쓰지 않았습니다" in built_ko and "ADR-0002" in built_ko


def test_the_model_card_says_in_one_line_that_some_ai_commits_carry_no_trailer():
    # CL-01 (the author's ruling of 2026-11-14): the fixes after the 2026-11-05 audit, committed on 2026-11-07, were written by AI and have no AI trailer; they are public, so the history is not rewritten.
    # The date is named and no count, because the set of commits is not certain (the first copies, their revert and the second copies are seven commits).
    flat = " ".join(section(read(MODEL), "Who built what").split())
    line = next(s for s in re.split(r"(?<=\.)\s+", flat) if "no AI trailer" in s)
    assert "written by AI" in line and "2026-11-05 audit" in line and "2026-11-07" in line
    assert "already public" in flat and "history is not rewritten" in flat
    flat_ko = " ".join(section(read(MODEL_KO), "누가 무엇을 만들었나").split())
    line_ko = next(s for s in re.split(r"(?<=\.)\s+", flat_ko) if "AI 트레일러가 없습니다" in s)
    assert "AI가 썼지만" in line_ko and "2026-11-05" in line_ko and "2026-11-07" in line_ko
    assert "이미 공개된" in flat_ko and "고쳐 쓰지 않았습니다" in flat_ko
    for text in (flat, flat_ko):
        assert not re.search(r"\b(one|two|three|four|five|six|seven|eight|nine|ten)\b commits|커밋 [0-9]+개|[0-9]+ commits", text), "no count of commits: the set is not certain"


# ---- the model card ---------------------------------------------------------------------------------------------


def test_the_model_card_says_what_the_simulator_is_and_is_not():
    flat = " ".join(read(MODEL).split())
    assert "synthetic" in flat and "ADR-0001" in flat and "ADR-0004" in flat and "ADR-0005" in flat
    not_it = " ".join(section(read(MODEL), "What it is not").split())
    assert "Not a prediction of a real plant" in not_it and "Not a compliance claim" in not_it and "spec section 10" in not_it
    assert "no composite score" in flat.lower() and "no ranking" in flat.lower()


def test_the_model_card_lists_what_is_deliberately_not_modelled_with_its_decisions():
    flat = " ".join(section(read(MODEL), "What is modelled and what is not").split()).lower()
    for part in ("one batch per unit", "perfusion", "adr-0023", "pool", "assay", "confirming test reports the truth", "adr-0024", "spec section 10"):
        assert part in flat, part
    assert "profiles" in flat and "after v1.0" in flat


def test_the_model_card_states_the_standing_of_the_inputs_and_that_the_public_build_refuses_what_rests_on_unread_sources():
    flat = " ".join(section(read(MODEL), "Inputs and their standing").split())
    for part in ("main-reread", "agent-read", "snippet", "(provisional)", "docs/research/sources.yaml", "docs/research/assumptions.yaml", "scripts/check_docs.py", "the public build refuses"):
        assert part in flat, part
    assert "A public page may use only values" not in flat and "a value with no mark rests on main-reread sources or is an unsourced assumption" in flat  # invariant 3 of .claude/CLAUDE.md: weaker sources are allowed with the chip
    assert "공개 페이지는 main-reread 출처에 기대거나 출처 없는 가정인 값만" not in read(MODEL_KO) and "표시가 없는 값은 main-reread 출처에 기대거나 출처 없는 가정" in read(MODEL_KO)
    for ref in ("A028", "A029", "A229", "A231", "A235"):  # the S4 pool chain: the inputs below main-reread that the public build refuses (docs/design/lab_ui.md section 27, item 8)
        assert re.search(rf"\b{ref} \(provisional\)", flat), ref
    assert "SC10" in flat and "SC15" in flat


def test_the_model_card_names_the_evidence_that_exists_and_states_no_count_without_a_date_and_a_commit():
    text = section(read(MODEL), "Evidence")
    flat = " ".join(text.split()).lower()
    for part in ("golden", "hand fixture", "forced-error", "adr-0022", "tests/user_track/", "sim-adversary", "mutation", "m/m/c", "docs/progress.md"):
        assert part in flat, part
    assert not digits_left(prose(text)), "a count in the evidence section goes stale; write what exists, or give the count with its date and commit"


def test_the_model_card_says_how_a_result_must_be_read():
    flat = " ".join(section(read(MODEL), "How to read a result").split())
    for part in ("No composite score", "seed", "spread", "denominator", "A103", "zero by construction", "never gated", "not applicable", "Simulation result"):
        assert part in flat, part


def test_the_model_card_lists_its_known_limitations():
    flat = " ".join(section(read(MODEL), "Known limitations").split())
    for part in ("A046 (provisional)", "proxy", "not independent of the model family", "not the uncertainty of the model", "B is built from what simple"):
        assert part in flat, part


def test_the_model_card_names_the_pool_comparison_a_structural_demonstration_beside_the_zero_by_construction_limitation():
    # S5 batch 2, review finding 7: the pool comparison (SC10) is a structural demonstration of kept derivation links, not a finding, and the general statement that no order is fixed by construction is too broad
    limits = " ".join(section(read(MODEL), "Known limitations").split())
    assert "zero exact reconstruction by construction" in limits  # the existing limitation stays
    pool = next(item for item in limits.split("- ") if item.startswith("The pool comparison"))
    for part in ("SC10", "structural demonstration", "`derivation_links`", "A, B and C", "cannot reconstruct the origin of a pool sample", "by what they store", "no more an experimental finding"):
        assert part in pool, part
    assert pool.index("by what they store") < pool.index("no more an experimental finding")
    not_it = " ".join(section(read(MODEL), "What it is not").split())
    assert "by construction" not in not_it, "the general statement was too broad for the pool comparison"
    assert "structural demonstration" in not_it and "known limitations" in not_it
    assert "SC10" in " ".join(section(read(MODEL), "How to read a result").split())
    # the Korean file says the same, with the same code span and the same ids
    limits_ko = " ".join(section(read(MODEL_KO), "알려진 한계").split())
    pool_ko = next(item for item in limits_ko.split("- ") if item.startswith("풀 비교"))
    for part in ("SC10", "구조적 시연", "`derivation_links`", "A, B, C", "ADR-0024"):
        assert part in pool_ko, part
    assert "구조적 시연" in section(read(MODEL_KO), "무엇이 아닌가") and "SC10" in section(read(MODEL_KO), "결과를 읽는 방법")


# ---- the case write-up ------------------------------------------------------------------------------------------


def block(rel: str) -> str:
    return section(read(rel), RESULT_HEADING[rel])


def test_the_result_block_states_the_scenario_the_seed_the_engine_version_and_the_command_that_produced_it():
    for rel in (CASE, CASE_KO):
        text = block(rel)
        assert f"`{FIXTURE['scenario']['id']}`" in text and "`sc03_feed_in_gap`" in text, rel
        assert re.search(rf"(?:seed|시드)[^\n]*\b{FIXTURE['scenario']['seed']}\b", text, re.I), rel
        assert f"`{ENGINE_VERSION}`" in text and FIXTURE["engine_version"] == ENGINE_VERSION, rel  # the fixture and the tree carry one engine version
        for command in ("node --no-maglev-escape-analysis engine/tests/support/trace_table_cli.ts", "tests/fixtures/trace/single_sample_trace.json", "engine/tests/trace/single_sample_trace.test.ts"):
            assert command in text, (rel, command)
        assert "A189" in text  # the horizon is an input with its id


def test_every_stamp_in_the_result_block_is_one_of_the_fixtures_and_every_stamp_of_the_sample_is_in_it():
    pick = FIXTURE["pick"]
    feed = FIXTURE["architectures"]["a_manual"]["realised_errors"][0]["detail"]["feed_at"]
    expected = {pick["sampled_at"], pick["run_started_at"], pick["measured_at"], feed, FIXTURE["architectures"]["b_lims_lite"]["realised_errors"][1]["detail"]["planned_at"]}
    assert pick["sample_id"] == "U03-D10-2" and pick["unit_id"] == "U03" and pick["batch_id"] == "B-U03"  # typed by hand from the trace table
    assert (pick["sampled_at"], pick["run_started_at"], pick["measured_at"], feed) == (899841, 900887, 901157, 900000)
    for rel in (CASE, CASE_KO):
        text = block(rel)
        found = set(re.findall(r"day \d+ \d{2}:\d{2}:\d{2}", text))
        assert found == {stamp(s) for s in expected}, rel
        assert f"`{pick['sample_id']}`" in text and pick["batch_id"] in text and pick["unit_id"] in text


def test_the_result_block_gives_each_records_verdicts_and_feed_epochs_as_the_fixture_holds_them():
    ctx = {a: FIXTURE["architectures"][a]["answers"] for a in ("a_manual", "b_lims_lite", "c_context")}
    epoch = {a: FIXTURE["architectures"][a]["tables"]["process_context"]["feed_epoch"] for a in ctx}
    assert [ctx[a]["unit"]["verdict"] for a in ctx] == ["correct", "correct", "correct"]
    assert [ctx[a]["sampled_at"]["verdict"] for a in ctx] == ["unanswerable", "unanswerable", "correct"]
    assert [ctx[a]["process_context"]["verdict"] for a in ctx] == ["wrong", "wrong", "correct"]
    assert [epoch[a] for a in ctx] == [4, 4, 3] and FIXTURE["pick"]["context_at_draw"]["feed_epoch"] == 3
    rows = {
        CASE: ["| unit | correct | correct | correct |", "| draw time | unanswerable | unanswerable | correct |", "| process context | wrong | wrong | correct |", "| feed epoch the record gives | 4 | 4 | 3 |"],
        CASE_KO: ["| 유닛 | 맞음 | 맞음 | 맞음 |", "| 채취 시각 | 저장 안 됨 | 저장 안 됨 | 맞음 |", "| 공정 맥락 | 틀림 | 틀림 | 맞음 |", "| 기록이 주는 피드 횟수 | 4 | 4 | 3 |"],
    }
    for rel, lines in rows.items():
        for line in lines:
            assert line in block(rel), (rel, line)


def test_the_case_says_which_feed_falls_in_the_gap_and_that_the_scripted_feed_is_another_event():
    flat = " ".join(read(CASE).split())
    assert "routine decision" in flat and "10:00" in flat and "A050" in flat and "A194" in flat
    assert "A102" in flat and "scripted" in flat and "08:40" in flat and "09:00" in flat and "09:25" in flat  # the illustrative times of the design
    assert "two events" in flat.lower() or "two different events" in flat.lower()
    assert "picks" in flat or "pick rule" in flat
    assert "sc03_feed_in_gap.json" in read(CASE)


def test_the_case_states_what_each_record_keeps_and_the_two_ablations_in_words_without_a_figure():
    flat = " ".join(section(read(CASE), "What each record kept").split())
    for part in ("`two_clocks`", "`write_time_keys`", "measured time", "draw time", "planned time"):
        assert part in flat, part
    assert not digits_left(prose(section(read(CASE), "What each record kept"))), "figures belong in the result block"


def test_the_case_gives_the_consequence_for_the_join_and_claims_no_rate_and_no_order():
    flat = " ".join(section(read(CASE), "What the join does with it").split())
    assert "alignment error" in flat and "context mismatch" in flat
    left_out = " ".join(section(read(CASE), "What the case leaves out").split())
    assert "one sample" in left_out and "no rate" in left_out and "reader judges" in left_out
    assert "not a statement about a real" in left_out.lower() or "does not describe a real" in left_out.lower()


def test_the_case_reuses_the_lineage_screenshot_of_docs_media_for_the_same_sample():
    assert "../media/lineage_en.png" in read(CASE) and "../media/lineage_ko.png" in read(CASE_KO)
    for name in ("lineage_en.png", "lineage_ko.png"):
        assert (REPO / "docs" / "media" / name).is_file()
