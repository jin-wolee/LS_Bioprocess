"""The check of every pull request and of every push to main (.github/workflows/check.yml).

The workflow cannot be run from here; these tests read the file and hold it to its contract: when it runs, that it can only read and holds no secret, that it publishes nothing, that its actions
and tool versions are those of the Pages workflow, and which checks it runs. tests/test_pages_workflow.py holds the pins themselves.
"""
from __future__ import annotations

import re
import shlex
import subprocess
import sys

import pytest
import yaml

from helpers import REPO

CHECK = REPO / ".github" / "workflows" / "check.yml"
PAGES = REPO / ".github" / "workflows" / "pages.yml"
# The test of the review's item 01 (a request's representative row does not depend on the order of the result rows).
REGRESSION = "engine/tests/evaluate/request_items.test.ts"
# Every test of these two modules drives Chromium and they have no skip of their own, so they cannot be collected on a runner without a browser. The Pages workflow runs them.
BROWSER_ONLY = {"tests/test_lab_reflow.py", "tests/test_r7_scene_css.py"}
RESULTS = "qa_out/pytest-results.xml"
USES = r"uses:\s+[\w.-]+/[\w./-]+@[0-9a-f]{40}\s+#\s+v\d+\.\d+\.\d+"


@pytest.fixture(scope="module")
def text() -> str:
    return CHECK.read_text(encoding="utf-8")


@pytest.fixture(scope="module")
def wf(text) -> dict:
    return yaml.safe_load(text)


@pytest.fixture(scope="module")
def pages() -> dict:
    return yaml.safe_load(PAGES.read_text(encoding="utf-8"))


def triggers(wf: dict) -> dict:
    """YAML 1.1 reads the key `on` as the boolean True."""
    return wf["on"] if "on" in wf else wf[True]


def steps(wf: dict) -> list[dict]:
    return [s for job in wf["jobs"].values() for s in job["steps"]]


def commands(wf: dict) -> list[str]:
    return [s["run"] for s in steps(wf) if "run" in s]


def actions(wf: dict) -> dict[str, dict]:
    return {s["uses"].split("@")[0]: s for s in steps(wf) if "uses" in s}


def command_with(wf: dict, fragment: str) -> str:
    found = [c for c in commands(wf) if fragment in c]
    assert len(found) == 1, f"{fragment!r} must be run by exactly one step, found {len(found)}"
    return found[0]


# ---------- when it runs, and with what rights ----------
def test_it_runs_on_every_pull_request_and_on_a_push_to_main(wf):
    # `pull_request`, never `pull_request_target`: a change from a fork runs with the fork's rights. No path or branch filter on pull requests: every one is checked.
    assert set(triggers(wf)) == {"pull_request", "push"}
    assert not triggers(wf)["pull_request"]
    assert triggers(wf)["push"] == {"branches": ["main"]}


def test_it_can_only_read(wf):
    assert wf["permissions"] == {"contents": "read"}
    for name, job in wf["jobs"].items():
        assert "permissions" not in job and "environment" not in job, name


def test_it_holds_no_secret_and_no_token(wf):
    # a pull request from a fork gets no secret, so nothing here may need one; the comments of the file are not read, only what the runner reads
    read_by_the_runner = yaml.safe_dump(wf)
    for word in ("secrets", "GUARDRAIL_TERMS", "github.token", "GITHUB_TOKEN"):
        assert word not in read_by_the_runner, word
    assert "env" not in wf and not [s for s in steps(wf) if "env" in s] and not [j for j in wf["jobs"].values() if "env" in j]
    assert actions(wf)["actions/checkout"]["with"]["persist-credentials"] is False


def test_it_publishes_nothing(wf):
    assert set(actions(wf)) == {"actions/checkout", "actions/setup-node", "astral-sh/setup-uv"}
    assert not [c for c in commands(wf) if re.search(r"\bgit\s+push\b|\bgh\s|\bcurl\b|\bnpm\s+publish\b", c)]


# ---------- the same tools as the Pages workflow ----------
def test_the_actions_are_pinned_to_the_commits_of_the_pages_workflow(text):
    used = [m.group(0) for m in re.finditer(USES, text)]
    assert len(used) == len(re.findall(r"^\s*-?\s*uses:", text, re.M)) == 3, "every uses: line carries a full commit SHA and its release"
    assert set(used) <= set(re.findall(USES, PAGES.read_text(encoding="utf-8")))


def test_node_and_uv_are_set_up_as_in_the_pages_workflow(wf, pages):
    there = actions({"jobs": {"build": pages["jobs"]["build"]}})
    for action, step in actions(wf).items():
        assert step["with"] == there[action]["with"], action  # Node from package.json, the uv version, no cache, no stored token


def test_the_packages_come_from_the_lock_files(wf):
    assert "npm ci" in commands(wf) and "uv sync --frozen" in commands(wf)
    assert not [c for c in commands(wf) if re.search(r"\bnpm\s+(install|i)\b", c)]
    assert not [c for c in commands(wf) if "uv run" in c and "uv run --frozen" not in c]


# ---------- what is checked ----------
def vitest_paths(wf: dict) -> list[str]:
    words = shlex.split(command_with(wf, "npm run test"))
    assert words[:4] == ["npm", "run", "test", "--"], words
    return words[4:]


def ignored_modules(wf: dict) -> set[str]:
    return set(re.findall(r"--ignore=(\S+)", command_with(wf, "pytest -q")))


def test_lint_types_and_the_regression_of_the_representative_row_run(wf):
    assert "npm run lint" in commands(wf) and "npm run typecheck" in commands(wf)
    assert REGRESSION in vitest_paths(wf)


def test_every_path_a_step_names_exists(wf):
    # Vitest drops a filter that matches no file without a word as long as another one matches: a renamed folder would leave the set quietly
    named = vitest_paths(wf) + sorted(ignored_modules(wf))
    assert named and not [p for p in named if not (REPO / p).exists()]


def test_the_python_step_leaves_out_only_the_two_browser_modules(wf):
    command = command_with(wf, "pytest -q")
    assert command.split()[:3] == ["uv", "run", "--frozen"]
    assert ignored_modules(wf) == BROWSER_ONLY
    assert not re.search(r"\s(-k|-m|--deselect)\b", command), "no other selection: a test added to tests/ runs here unless this file says why not"
    assert "-o addopts=" in command, "the default options deselect tests/user_track/, which needs nothing this job lacks"
    # qa_out/ is ignored by git: a result file left at the root would fail the README's map of the root on the next run from the same checkout
    assert "-rs" in command.split() and f"--junitxml={RESULTS}" in command.split()


def test_no_step_may_fail_without_failing_the_check(wf):
    for step in steps(wf):
        assert "continue-on-error" not in step and "if" not in step, step.get("name")
        assert not re.search(r"\|\|\s*(true|:|exit\s+0)|;\s*true\b|&\s*$", step.get("run", "")), step.get("name")
    assert not [name for name, job in wf["jobs"].items() if "continue-on-error" in job or "if" in job]


@pytest.mark.parametrize("message, passes", [
    (None, True),  # nothing skipped
    ("headless chromium not available: BrowserType.launch: Executable doesn't exist", True),
    ("headless chromium unavailable: BrowserType.launch: Executable doesn't exist", True),
    ("ffmpeg is not on the PATH (the script itself says so and stops)", True),
    ("uv is on the minimal PATH", False),
    ("reference/sql/schema.sql is absent", False),
])
def test_a_test_skipped_for_another_reason_than_browser_or_ffmpeg_fails_the_check(wf, tmp_path, message, passes):
    guard = command_with(wf, f"ET.parse('{RESULTS}')")
    assert commands(wf).index(command_with(wf, "pytest -q")) < commands(wf).index(guard)
    body = f'<skipped type="pytest.skip" message="{message}"/>' if message else ""
    (tmp_path / "qa_out").mkdir()
    (tmp_path / RESULTS).write_text(f'<testsuites><testsuite><testcase name="t">{body}</testcase></testsuite></testsuites>', encoding="utf-8")
    done = subprocess.run(guard.replace("uv run --frozen python", shlex.quote(sys.executable), 1), shell=True, cwd=tmp_path, capture_output=True, text=True)
    assert (done.returncode == 0) is passes, done.stdout + done.stderr
