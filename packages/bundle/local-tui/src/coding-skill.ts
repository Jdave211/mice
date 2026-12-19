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
    'Use for feature, bug-fix, refactor, and test tasks. Match existing style, public APIs, and tests; adapt existing mechanisms.',
    '',
    '## 1. Treat the spec like tests',
    '- List every required name, signature, flag, default, input/output shape, error behavior, and edge case.',
    '- Preserve public APIs and unrelated behavior. Track multi-part specs with todos and check each part off only after code and tests exist.',
    '',
    '## 2. Orient',
    '- Call `repo_map` with task keywords. It ranks files/symbols and lists a `Project profile` with detected languages and check commands from package.json, go.mod, Cargo.toml, pyproject.toml, or Makefile.',
    '- Read top source files, neighbors/importers, and existing area tests. Use `grep` to find every definition and call site before changing a signature.',
    '- If no check is detected, read the root manifest, Makefile, or CI config and use a focused target.',
    '',
    '## 3. Edit',
    '- Read before editing; use workspace-relative paths and focused `edit` calls.',
    '- Add or update focused tests for new behavior and edge cases unless forbidden. Never weaken existing tests to pass.',
    '- Fix `edit feedback` syntax/lint diagnostics immediately after each edit.',
    '',
    '## 4. Verify',
    '- Run the nearest focused test first, then the `Project profile` check. Long suites may use background `bash` plus `job_output`; failed `job_output` reads attach structured feedback.',
    '- Examples: JS/TS `pnpm/npm run test -- <file>` then `typecheck`/`build`; Python `python3 -m pytest -q path::test`; Go `go test ./pkg -run TestName` then `go test ./...`; Rust `cargo test name` then `cargo test`/`cargo check`.',
    '- Fix the first real failure and rerun the same check; never repeat an unchanged failing command.',
    '- Before finishing, inspect `git status`/`git diff --stat` and changed diffs, check each requirement and edge case, remove debug output, and report changed files, exact checks, and limitations.',
  ].join('\n')
}
