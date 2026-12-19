---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-10-21-system-section-admissions

English | [中文](2026-10-21-system-section-admissions.zh.md)

## Summary

System messages attribute canonical text and optional notices to source IDs. Active records carry order and contentIndex, including empty text; retirement records omit both. After compaction, the next model attempt clears later system messages and resets the initial system message through ordinary single-node replacements.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-10-21-system-section-admissions
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-09-sdk-prompt-time-zone"
    after: "d594e08c4928628e727d9721907432cb851a2f795e520b9d1fb78b9293ff2f88"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-09-sdk-prompt-time-zone"
    after: "3720fcfa489648e913263b0fb1ac9ca9c37a67ff682a62998cc655d91cb3a3ee"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-09-sdk-prompt-time-zone"
    after: "81510fbe4a893c000d45b9646c7b763b985fd4e60e77d00a70720fdc936de1f2"
    decision: same-version
  - root: "event:system/message"
    previous: "2026-09-16-session-format-v4"
    after: "b0af433a6d8117c3c86240d6c59b98bff0c305deecea334233d081215a97e70f"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-09-sdk-prompt-time-zone"
    after: "649c4ea1d2510094894fc1e7feee6791a7ed5c19bf22b20cee3c91f18eaa2bcb"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing unattributed messages remain readable. Section metadata preserves model-visible text for readers that do not interpret attribution. Deferred rebuilding uses existing system/message events inside an open step and existing single-node replacement operations. No additional event, message projection, or relationship-validation exception is required; the released V4 reader accepts the writes. Session format version remains V4. The system admission projection state version advances to recover pending compaction and the current head from the log. Retirement removes the named source without reading order; older retirement records containing order remain readable.

<a id="verification"></a>
## Verification

[Canonical-envelope tests](../../packages/core/session-store/tests/canonical-envelopes.spec.ts) cover source metadata validation. [JSONL admission tests](../../packages/session/session-persistence-jsonl/tests/system-rebuild-admission.spec.ts) verify plain and compressed native read/write, released V4 relationship checks, interrupted cleanup prefixes, and rejection of system replacements outside an open step. These focused suites pass locally.

<a id="dev-note"></a>
## Dev Note

None.
