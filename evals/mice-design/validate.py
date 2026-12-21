#!/usr/bin/env python3
"""Validate all coding benchmark tasks in this directory using only the stdlib.

For each task: copy the fixture workspace into an isolated temporary directory
under this benchmark directory, require checker.sh to fail, overlay solution/,
and require checker.sh to exit 0 with SCORE 1.0. Also check executable bits,
fixture size, dependency imports, prompt hygiene, and required files.
"""

from __future__ import annotations

import ast
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

BASE = Path(__file__).resolve().parent
TASKS = ("bugfix-sweep", "feature-integration", "refactor-extend", "multi-part-change")
FORBIDDEN_PROMPT = re.compile(
    r"\b(mice|openbench|grader|checker|benchmark|harness)\b|hidden test",
    re.IGNORECASE,
)
SCORE_LINE = re.compile(r"^SCORE:\s*([0-9]+(?:\.[0-9]+)?)\s*$")


def python_files(root: Path) -> list[Path]:
    return sorted(
        path
        for path in root.rglob("*.py")
        if "__pycache__" not in path.parts and ".validation-" not in path.parts
    )


def fixture_files(workspace: Path) -> list[Path]:
    return sorted(
        path
        for path in workspace.rglob("*")
        if path.is_file() and "__pycache__" not in path.parts
    )


def local_roots(workspace: Path, solution: Path) -> set[str]:
    roots: set[str] = set()
    for root in (workspace, solution):
        if not root.exists():
            continue
        for path in root.iterdir():
            if path.is_dir() and any(path.rglob("*.py")):
                roots.add(path.name)
            elif path.is_file() and path.suffix == ".py":
                roots.add(path.stem)
        for path in root.rglob("*.py"):
            if "__pycache__" in path.parts:
                continue
            for parent in path.parents:
                if parent == root:
                    break
                if (parent / "__init__.py").is_file():
                    roots.add(parent.name)
    return roots


def check_imports(workspace: Path, solution: Path) -> list[str]:
    allowed = set(sys.stdlib_module_names) | local_roots(workspace, solution)
    problems: list[str] = []
    for base_name, root in (("workspace", workspace), ("solution", solution)):
        if not root.exists():
            continue
        for path in python_files(root):
            try:
                tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
            except SyntaxError as exc:
                problems.append(f"{base_name}/{path.relative_to(root)}: syntax error {exc}")
                continue
            for node in ast.walk(tree):
                names: list[str] = []
                if isinstance(node, ast.Import):
                    names = [alias.name.split(".")[0] for alias in node.names]
                elif isinstance(node, ast.ImportFrom) and (node.level or 0) == 0 and node.module:
                    names = [node.module.split(".")[0]]
                for name in names:
                    if name not in allowed:
                        problems.append(f"{base_name}/{path.relative_to(root)} imports third-party module {name!r}")
    return problems


def parse_score(output: str) -> float:
    for line in reversed(output.splitlines()):
        match = SCORE_LINE.match(line.strip())
        if match:
            return float(match.group(1))
    return 0.0


def tail(output: str, lines: int = 12) -> str:
    return "\n".join(output.strip().splitlines()[-lines:])


def run_checker(task_dir: Path, workspace: Path) -> tuple[int, float, str]:
    env = os.environ.copy()
    env["TASK_DIR"] = str(task_dir)
    result = subprocess.run(
        [str(task_dir / "checker.sh")],
        cwd=workspace,
        env=env,
        capture_output=True,
        text=True,
        timeout=180,
    )
    output = result.stdout + ("\n" + result.stderr if result.stderr else "")
    return result.returncode, parse_score(output), output


def main() -> int:
    problems: list[str] = []
    rows: list[tuple[str, int, int, float, int, float, int]] = []

    all_sh = sorted(
        path
        for path in BASE.rglob("*.sh")
        if ".validation-" not in str(path) and "workspace" not in path.parts and "solution" not in path.parts
    )
    if not all_sh:
        problems.append("no checker.sh files found")
    for path in all_sh:
        if not os.access(path, os.X_OK):
            problems.append(f"shell file is not executable: {path.relative_to(BASE)}")

    actual_tasks = sorted(path.name for path in (BASE / "tasks").iterdir() if path.is_dir())
    if actual_tasks != sorted(TASKS):
        problems.append(f"unexpected task directories: {actual_tasks!r}; expected {sorted(TASKS)!r}")

    for task in TASKS:
        task_dir = BASE / "tasks" / task
        workspace = task_dir / "workspace"
        solution = task_dir / "solution"
        checker = task_dir / "checker.sh"
        instruction = task_dir / "instruction.md"
        source_notes = task_dir / "SOURCE_NOTES.md"

        for required in (instruction, checker, source_notes, workspace, solution):
            if not required.exists():
                problems.append(f"{task}: missing required path {required.relative_to(BASE)}")
        if not all(path.exists() for path in (instruction, checker, workspace, solution)):
            continue
        if not os.access(checker, os.X_OK):
            problems.append(f"{task}: checker.sh is not executable")

        text = instruction.read_text(encoding="utf-8")
        hit = FORBIDDEN_PROMPT.search(text)
        if hit:
            problems.append(f"{task}: prompt contains forbidden term {hit.group(0)!r}")
        prov_lines = [line for line in source_notes.read_text(encoding="utf-8").splitlines() if line.strip()]
        if not 2 <= len(prov_lines) <= 5:
            problems.append(f"{task}: SOURCE_NOTES.md has {len(prov_lines)} non-empty lines (expected 2-5)")
        if not any(solution.rglob("*.py")):
            problems.append(f"{task}: solution/ does not contain a Python source overlay")

        files = fixture_files(workspace)
        if not 8 <= len(files) <= 15:
            problems.append(f"{task}: fixture has {len(files)} files (expected 8-15)")
        py_loc = sum(
            len(path.read_text(encoding="utf-8").splitlines())
            for path in python_files(workspace)
        )
        problems.extend(f"{task}: {issue}" for issue in check_imports(workspace, solution))

        with tempfile.TemporaryDirectory(dir=BASE, prefix=f".validation-{task}-") as tmp:
            trial = Path(tmp) / "workspace"
            shutil.copytree(workspace, trial)
            baseline_rc, baseline_score, baseline_output = run_checker(task_dir, trial)
            if baseline_rc == 0:
                problems.append(f"{task}: baseline checker exited 0; expected nonzero failure\n{tail(baseline_output)}")
            if not 0.0 <= baseline_score <= 1.0:
                problems.append(f"{task}: baseline score out of range: {baseline_score}")

            shutil.copytree(solution, trial, dirs_exist_ok=True)
            solution_rc, solution_score, solution_output = run_checker(task_dir, trial)
            if solution_rc != 0:
                problems.append(
                    f"{task}: golden checker exited {solution_rc}; expected 0\n{tail(solution_output)}"
                )
            if abs(solution_score - 1.0) > 1e-9:
                problems.append(
                    f"{task}: golden score was {solution_score}; expected 1.0\n{tail(solution_output)}"
                )
            rows.append(
                (
                    task,
                    len(files),
                    py_loc,
                    baseline_score,
                    baseline_rc,
                    solution_score,
                    solution_rc,
                )
            )

    print("Command: `python3 evals/mice-design/validate.py` (run from the repository root)")
    print()
    print("| Task | Fixture files | Python LOC | Baseline score | Baseline exit | Solution score | Solution exit |")
    print("| --- | ---: | ---: | ---: | ---: | ---: | ---: |")
    for task, file_count, loc, base_score, base_rc, sol_score, sol_rc in rows:
        print(
            f"| `{task}` | {file_count} | {loc} | {base_score:.4f} | {base_rc} | "
            f"{sol_score:.4f} | {sol_rc} |"
        )
    print()
    if problems:
        print(f"FAILED: {len(problems)} validation problem(s):")
        for problem in problems:
            print(f"- {problem}")
        return 1
    print(
        "PASS: all four tasks have executable checkers, 8-15 fixture files, stdlib-only "
        "workspace and solution imports, clean prompts, nonzero baseline scores, and "
        "golden solutions with exit 0 and SCORE 1.0."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
