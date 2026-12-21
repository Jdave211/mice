# Mice Design Coding Task Suite

English | [中文](README.zh.md)

Four self-contained Python 3 coding tasks, each in the OpenBench task layout:
`instruction.md`, `workspace/`, `checker.sh`, `checker_data/`, `solution/`, and
`SOURCE_NOTES.md`. All fixtures and checkers use only the standard library and no
network.

| Task | What it exercises |
| --- | --- |
| `bugfix-sweep` | Diagnose and fix five independent logic/edge-case bugs across timestamp parsing, filtering, metrics, CSV rendering, and CLI exit handling while keeping other behavior intact. |
| `feature-integration` | Implement checkout tracking end to end across frozen models, version 1 catalog persistence, library filters, overdue logic, table/JSON formatters, and CLI commands. |
| `refactor-extend` | Replace full-scan search with an incremental inverted index while adding postings/stats/upsert/prefix search and migrating persistence from version 1 to a validated version 2 format. |
| `multi-part-change` | Deliver four independent production changes together: BOM-tolerant CSV parsing, an inclusive policy threshold boundary, normalized duplicate-claim rejection, and schema-exact JSON CLI output. |

Each task starts with a realistic multi-module fixture repository and a visible
`unittest` suite. The hidden checker runs per-requirement behavioral checks,
regression checks, and the unchanged visible suite; it prints `SCORE: <0..1>`
for partial credit and exits 0 only for a full pass. The golden `solution/`
contains only production source overlays.

Validate all tasks (baseline must fail, golden solution must score 1.0):

```sh
python3 evals/mice-design/validate.py
```

The recorded run is in `VALIDATION.md`.
