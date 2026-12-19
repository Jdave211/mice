---
kind: upgrade-guide
description: "The `agent-instructions` row no longer accepts `miceHome`; instruction loading always resolves the harness home from `$MICE_HOME` or `~/.mice`."
---

# Instruction loading resolves one harness home

English | [中文](guide.zh.md)

## Change

`@mice-ai/mice-agent-instructions` removed its `miceHome` config field. The plugin resolves the harness home through `resolveMiceHome()` from `@mice-ai/mice-home-paths`, like every other harness consumer: the home is `$MICE_HOME` when it is set and non-blank, otherwise `~/.mice`, with tilde expansion.

A `cordis.yml`, profile patch, or `--patch` overlay that still sets `miceHome` on the `agent-instructions` row has no effect: the row keeps the stray key and the plugin ignores it, so instruction loading follows the process home. Other providers, such as `mice-skill-filesystem` and `mice-shell-env`, keep their own home fields; this removal covers the instruction loader only.

## Migration

1. Delete `miceHome` from the `agent-instructions` row in `cordis.yml`, `$MICE_HOME/cordis.patch.yml`, `$MICE_HOME/profiles/<profile>/cordis.patch.yml`, and any `--patch` overlay.
2. Where the override pointed at a non-default home, export `MICE_HOME` for the process instead, so every harness consumer reads that home.
3. Confirm with `mice --profile <profile> --dump-config` that the `agent-instructions` row lists only its remaining fields, and that a new session's first request shows `Instructions from: $MICE_HOME/AGENTS.md` (or `~/.mice/AGENTS.md`) when that file exists.
