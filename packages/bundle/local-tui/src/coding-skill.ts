/**
 * Bundled `swe-coding` skill instructions for Mice. The skill expands the
 * compact always-present coding playbook into a repository-safe workflow for
 * feature, bug-fix, refactor, and test tasks on small local models.
 * @module @mice-ai/mice-local-tui/coding-skill
 */

/** Exact bundled skill name registered by the Mice coding kit. */
export const CODING_SKILL_NAME = 'swe-coding'

/** Short catalog description kept within the local-tui skill catalog cap. */
export const CODING_SKILL_DESCRIPTION = 'Repo bug fixes, features, tests, and refactors'

/**
 * Build the instruction body for the bundled `swe-coding` skill.
 * @returns concise Markdown instructions covering spec reading, orientation, edits, and verification.
 */
export function codingSkillContent(): string {
  return [
    '# SWE coding workflow',
    '',
    'Use for feature, bug-fix, refactor, and test tasks. Match existing style, public APIs, and tests.',
    '',
    '## 1. Spec and scope',
    '- List required names, flags, defaults, I/O, errors, and edge cases; preserve unrelated behavior.',
    '- Track multi-part work with todos and check each part off only after code and tests exist.',
    '',
    '## 2. Orient',
    '- Call `repo_map` with task keywords. It ranks files/symbols and lists a `Project profile` with languages and check commands from manifests or Python tests.',
    '- Read top files, importers, and area tests; use `grep` to find call sites before changing a signature.',
    '- If no check is detected, inspect the manifest, Makefile, or CI config and choose a focused target.',
    '',
    '## 3. Edit',
    '- Read first; use relative paths and focused `edit` calls. Omit line-number prefixes in `old_string`; if an edit misses, re-read and use a small unique substring or `write`.',
    '- Add focused tests unless forbidden. Never weaken existing tests to pass.',
    '- Fix `edit feedback` diagnostics immediately.',
    '',
    '## 4. Verify',
    '- Run focused tests, then the `Project profile` check. Long jobs may use background `bash` + `job_output`; failed `job_output` reads attach feedback.',
    '- Examples: JS/TS `pnpm/npm run test -- <file>` then `typecheck`/`build`; Python profile runner (`python3 -m unittest path.test` or `python3 -m pytest -q path::test`); Go `go test ./pkg -run TestName` then `go test ./...`; Rust `cargo test name` then `cargo test`/`cargo check`.',
    '- Fix the first failure and rerun; never repeat an unchanged failing command. If the test runner is missing or installs are blocked, do not retry it: switch to `python3 -m unittest` or a direct check.',
    '- Before finishing, review `git status`/`git diff --stat` and diffs, check every requirement, remove debug output, and report changed files, checks, and limits.',
  ].join('\n')
}
