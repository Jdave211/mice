Command: `python3 evals/mice-design/validate.py` (run from the repository root)

| Task | Fixture files | Python LOC | Baseline score | Baseline exit | Solution score | Solution exit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `bugfix-sweep` | 14 | 570 | 0.0000 | 1 | 1.0000 | 0 |
| `feature-integration` | 13 | 501 | 0.0000 | 1 | 1.0000 | 0 |
| `refactor-extend` | 13 | 430 | 0.0000 | 1 | 1.0000 | 0 |
| `multi-part-change` | 15 | 623 | 0.0000 | 1 | 1.0000 | 0 |

PASS: all four tasks have executable checkers, 8-15 fixture files, stdlib-only workspace and solution imports, clean prompts, nonzero baseline scores, and golden solutions with exit 0 and SCORE 1.0.
