---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-11-27-workspace-root-change-environment

English | [中文](2026-11-27-workspace-root-change-environment.zh.md)

## Summary

Adds the optional `environment` object `{ id, cwd }` to `workspace-root/change`, naming the non-local tool environment that the Agent's following tool calls target and the directory in it.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-11-27-workspace-root-change-environment
baseline: false
changes:
  - root: "event:workspace-root/change"
    previous: "2026-11-13-workspace-root-change"
    after: "470a47b07c66c2c15e7fdef324940688547ed97408beccd78a5be3f4958757a5"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing records carry no `environment` and keep their meaning: an event without it selects the local environment. `cwd` stays the Session's local working directory in every event, so readers that know only `cwd` (the working-directory projection, workspace-changes, sandbox-policy-git, and the change-request panel) keep reading a local path. Older readers ignore the extra property, and the experimental mice-tool-environment plugin, the only writer of `environment`, writes the current local directory into `cwd`. A reader that predates the field treats a selection event as a move to the unchanged local directory.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/experimental/tool-environment packages/session/working-directory: all tests passed, including selection replay from the log, from a checkpoint plus its suffix, and in a fork, and a working-directory test that an event with `environment` keeps the local directory.

<a id="dev-note"></a>
## Dev Note

None.
