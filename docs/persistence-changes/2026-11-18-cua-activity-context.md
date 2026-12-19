---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-11-18-cua-activity-context

English | [中文](2026-11-18-cua-activity-context.zh.md)

## Summary

Records a macOS window activity notice in the next model request.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-11-18-cua-activity-context
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-10-21-system-section-admissions"
    after: "79db0ccd968794e6b8aa67d5f2d76e662009443512e635461954e06d4867eeea"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-10-21-system-section-admissions"
    after: "1a6d59219f493871de720a6a06b8910b0df169e9a411a71ef9635199a11cc7da"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-10-21-system-section-admissions"
    after: "18fb0969e37fec1b13d67e94aa5573538bacc847cfac11833bfd02b9694cd1d2"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-10-21-system-section-admissions"
    after: "68cdd144a5c968d3f1d86d1d6108acbab63fc2a2257f281d3d4bc842468e614f"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

The cua-activity source adds a discriminator variant without changing existing message payloads. Released V4 readers preserve unknown producer source metadata and message content; current readers continue to accept existing sources. Activity notices are advisory user-role context, not new control events, so the Session format version remains unchanged.

<a id="verification"></a>
## Verification

Released V4 attribution tests cover user and developer messages. The cua-native and cua-ptc replays cover window activity notices recorded before model requests.

<a id="dev-note"></a>
## Dev Note

None.
