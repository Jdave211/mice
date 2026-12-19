---
kind: upgrade-guide
description: "Creator mode replaces its four skills with one `mice-doc` skill, and the repository documentation skill becomes `mice-doc-writing`."
---

# `mice-doc` replaces the Creator mode skills

English | [中文](guide.zh.md)

## Change

Creator mode offered four skills from `@mice-ai/mice-agent-preset`: `cordis-plugin-development`, `editing-cordis-compositions`, `cordis-composition-reference`, and `agent-experience`. It now offers one skill, `mice-doc`. Its former content is in files that `mice-doc` reads on demand, under `skills/mice-doc/references/` and `skills/mice-doc/templates/` of that package. The old skill names no longer appear in the skill catalog, and loading one by name fails.

In a MICE source checkout, the documentation-writing skill `.agents/skills/mice-doc` is now `.agents/skills/mice-doc-writing`, named `mice-doc-writing`.

This affects Creator mode users whose prompts, saved instructions, or own skills name an old skill, and compositions or scripts that read files at the old paths.

## Migration

1. Replace each old skill name in prompts, instructions, and skills with `mice-doc`; for the source checkout documentation skill, use `mice-doc-writing`.
2. Replace file paths under `@mice-ai/mice-agent-preset/skills/` as follows:

   | Old path | New path |
   |---|---|
   | `cordis-plugin-development/SKILL.md` | `mice-doc/references/plugin-development.md` |
   | `cordis-plugin-development/references/<file>` | `mice-doc/references/<file>` |
   | `cordis-plugin-development/templates/<name>/` | `mice-doc/templates/<name>/` |
   | `editing-cordis-compositions/SKILL.md` | `mice-doc/references/compositions.md` |
   | `cordis-composition-reference/SKILL.md` | `mice-doc/references/composition-reference.md` |
   | `cordis-composition-reference/references/packages.md` | `mice-doc/references/packages.md` |
   | `agent-experience/SKILL.md` | `mice-doc/references/tool-design.md` |

3. A composition that sets `customSkillDirs` to the package's `skills` directory needs no change.
4. Rename or remove a skill named `mice-doc` in a project's `.mice/skills/` or `.agents/skills/`: project skills take precedence and would hide the packaged one. In a MICE source checkout, update the checkout to a revision that contains this change, which renames the repository skill.
5. Start a new Creator mode session with an installation or revision that contains this change, and confirm that the skill catalog lists `mice-doc` and none of the four skills this package shipped before.
