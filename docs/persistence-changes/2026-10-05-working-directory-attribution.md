---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-10-05-working-directory-attribution

English | [中文](2026-10-05-working-directory-attribution.zh.md)

## Summary

Adds producer-owned working-directory notice attribution.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-10-05-working-directory-attribution
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-09-21-user-question-reply"
    after: "3f49e900397a16522e47fd002bb64fbf344a2fa0d31f2d5b2da536f816f3ca82"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-09-21-user-question-reply"
    after: "527f4d174814bea3fba4ed1062495c69c96c7051e07dd34b878e72738c6d275a"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-09-21-user-question-reply"
    after: "b0c96577b283ed447fe4a749df433be6499cbe55b79018cc99041bb28778de69"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-09-21-user-question-reply"
    after: "a2913f1e697c4cb2137ff0ae2571383b98fd4a3c621ba3d027bbd0d9100e64d5"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing records remain valid. The additive working-directory source kind is attribution only; the declared source policy preserves unknown attribution without interpreting it. The Session format remains unchanged.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/session/working-directory/tests packages/shell/tool-bash/tests/tools.spec.ts packages/shell/tool-pwsh/tests/tools.spec.ts packages/subagent/subagent/tests/schedule-tools.spec.ts: 5 files and 207 tests passed.

<a id="dev-note"></a>
## Dev Note

None.
