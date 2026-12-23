"""Helpers shared by the guard, check_docs and git-hook tests."""
from __future__ import annotations

import functools
import json
import os
import re
import shutil
import subprocess
import sys
import warnings
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
BANNED = "zzbanned"
DROP_ENV = {"GUARDRAIL_TERMS", "ALLOW_PUSH", "CLAUDE_PROJECT_DIR"}


class StyleAdvisory(UserWarning):
    """What a style check of the documents found. It is printed in pytest's warnings summary and fails nothing."""


def advisory(check):
    """Make a style check advisory: it runs, reports its failed assertion as a warning and passes. `pytest -m advisory` runs these alone. Accuracy checks never carry this."""
    @functools.wraps(check)
    def run_and_report(*args, **kwargs):
        try:
            check(*args, **kwargs)
        except AssertionError as found:  # any other error is a broken check and still fails
            warnings.warn(f"style, not blocking: {check.__name__}: {found}", StyleAdvisory, stacklevel=1)
    return pytest.mark.advisory(run_and_report)


def plain(text: str) -> str:
    """The words of a text, lower case, one space between them: punctuation, bold and capitals are style, so a pinned claim is compared without them."""
    return " ".join(re.findall(r"\w+", text.casefold()))


def run(cmd, *, cwd, stdin=None, env=None) -> subprocess.CompletedProcess:
    full = {k: v for k, v in os.environ.items() if k not in DROP_ENV}
    full.update(env or {})
    return subprocess.run([str(c) for c in cmd], cwd=cwd, input=stdin, capture_output=True, text=True, env=full)


def hook_json(tool: str, **tool_input) -> str:
    return json.dumps({"tool_name": tool, "tool_input": tool_input})


class Repo:
    """Throwaway git repo with its own copy of scripts/ and its own banned-token list."""

    def __init__(self, root: Path):
        self.root = root
        root.mkdir()
        self.git("init", "-q")
        self.git("config", "user.name", "tester")
        self.git("config", "user.email", "tester@example.com")
        self.git("config", "commit.gpgsign", "false")
        shutil.copytree(REPO / "scripts", root / "scripts", ignore=shutil.ignore_patterns("__pycache__"))
        for name in (".gitignore", "pyproject.toml", "uv.lock"):
            shutil.copy(REPO / name, root / name)
        self.write(".guardrails.local.txt", f"# test list\n{BANNED}\n")

    def git(self, *args, env=None) -> subprocess.CompletedProcess:
        return run(["git", *args], cwd=self.root, env=env)

    def write(self, rel: str, text: str) -> Path:
        p = self.root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")
        return p

    def check(self, *flags, stdin=None, env=None) -> subprocess.CompletedProcess:
        return run([sys.executable, "scripts/check_docs.py", *flags], cwd=self.root, stdin=stdin, env=env)

    def hook(self, path: Path, tool: str = "Write") -> subprocess.CompletedProcess:
        return self.check("--hook", stdin=hook_json(tool, file_path=str(path)))

    def commit(self, message: str = "x", env=None) -> subprocess.CompletedProcess:
        self.git("add", "-A")
        return self.git("commit", "-q", "-m", message, env=env)
