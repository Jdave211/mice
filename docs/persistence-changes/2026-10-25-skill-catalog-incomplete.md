---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-10-25-skill-catalog-incomplete

English | [中文](2026-10-25-skill-catalog-incomplete.zh.md)

## Summary

Adds optional incomplete: true metadata to skill-catalog message sources when discovery returns only the currently readable skills.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-10-25-skill-catalog-incomplete
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-10-22-action-card-status"
    after: "e2a94e725d4083025fed55273a7afdfb79f95730cd9c66ede1893fb50869d54c"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-10-22-action-card-status"
    after: "11a61b6be97530bd551493867e884898eb4c694680e5c89fb5a057a58da7ee82"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-10-22-action-card-status"
    after: "7ec87ddae176e83828853b943bc9a874657ecd142802ce9fe1285a8eb6762f7f"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-10-22-action-card-status"
    after: "eba9454725c19aa3e74c908f715b6d8152b4e7bd2d6f91ccccf3d18e89c9475f"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing catalogs omit the flag and remain complete. New readers compare both entries and completeness. Older readers accept the unchanged source discriminator and entry fields, preserve the already-rendered discovery warning in message content, and ignore the optional flag. No event discriminator, required field, or Session format version changes.

<a id="verification"></a>
## Verification

Focused skill-filesystem and tool-skill tests: 71 passed with 100% coverage for both changed source files. Keyless headless skill-root-isolation and skill-load snapshots: 2 passed; the isolation fixture logs the partial catalog and loads a readable skill despite a failing root.

<a id="dev-note"></a>
## Dev Note

None.
