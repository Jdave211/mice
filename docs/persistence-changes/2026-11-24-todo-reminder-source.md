---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-11-24-todo-reminder-source

English | [中文](2026-11-24-todo-reminder-source.zh.md)

## Summary

Adds the todo-reminder message producer kind using snapshot form and bounded reminder text.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-11-24-todo-reminder-source
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-10-19-plugin-reference-source"
    after: "e3bd110a61778e1d6ff52848017d5ed8314d8ec7dbe61440de3121549b22c285"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-10-19-plugin-reference-source"
    after: "ebab75940e6a89b079c0d44b814dee8c0acf2bf56a694d44775baeea8561e661"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-10-19-plugin-reference-source"
    after: "9a3464742d35109d31c2d32cece4633459e3f4a089f8d930997902b4c1a34744"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-10-19-plugin-reference-source"
    after: "f57421b4393075cc6a5597322a8855e07b043c7ca34fae719f13386d31366d66"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

This remains Session format V4. Current readers retain every existing source kind and event field. Released V4 readers accept nonempty unknown producer kinds in user and developer messages, preserve their snapshot metadata and text, and derive model history normally. The same source objects may occur in queued inbox or title-request messages without altering event discriminators, headers, or existing source meanings.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/session/session-format-v3-to-v4/tests/attribution.spec.ts packages/session/session-format-v3-to-v4/tests/message-sources.spec.ts (12 tests passed); pnpm exec vitest run packages/todo/tool-todo/tests/ (5 files, 48 tests passed, 100% coverage); pnpm exec vitest run --config vitest.snapshot.config.ts -t todo-update-reminder (1 passed).

<a id="dev-note"></a>
## Dev Note

None.
